import { a320Landing, a320Takeoff } from '../../shared/fuel.js';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AircraftKind, PrepInfo, RoutePlan, RouteRequest } from '../../shared/protocol.js';
import { distNm, NavDb, type Airport } from './navdb.js';

const TIMEOUT_MS = 8000;
const UA = { 'User-Agent': 'tablet-efb (personal FS2020 tool)' };

// Little Navmap DB 위치 후보. 게임 PC에서는 Little Navmap 기본 위치를 그대로 읽는다.
export function findNavDbPath(arg?: string): string | null {
  const projectRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
  const candidates = [
    arg,
    process.env.NAVDB,
    process.env.APPDATA && join(process.env.APPDATA, 'ABarthel', 'little_navmap_db', 'little_navmap_msfs.sqlite'),
    join(projectRoot, 'data', 'little_navmap_msfs.sqlite'),
    join(projectRoot, '..', 'data', 'little_navmap_msfs.sqlite')
  ];
  return candidates.find((p): p is string => !!p && existsSync(p)) ?? null;
}

// node:sqlite는 Node 22.13 이상에서만 있으므로 동적으로 불러온다 (없으면 ROUTE만 비활성)
export async function openNavDb(path: string): Promise<NavDb> {
  const { DatabaseSync } = await import('node:sqlite').catch(() => {
    throw new Error(`Node.js 22.13 이상이 필요합니다 (현재 ${process.version}). ROUTE 외 기능은 그대로 동작합니다`);
  });
  return new NavDb(new DatabaseSync(path, { readOnly: true }));
}

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const num = (v: unknown) => (v === undefined || v === null || v === '' || typeof v === 'object' || Number.isNaN(Number(v)) ? null : Number(v));
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().toUpperCase() : null);
// SimBrief JSON은 항목이 하나면 배열 대신 객체로 준다
const list = (v: unknown): Json[] => (Array.isArray(v) ? v : v && typeof v === 'object' ? [v as Json] : []);
const normRwy = (v: unknown) => str(v)?.replace(/^RW/, '') ?? null;

interface Tlr { v1: number | null; vr: number | null; v2: number | null; vref: number | null; vapp: number | null; flaps: string | null; flex: number | null }

// TLR(이륙·착륙 성능) 항목 이름은 기종마다 조금씩 달라 패턴으로 찾는다
function parseTlr(r: Json | undefined): Tlr | null {
  if (!r) return null;
  const pick = (rx: RegExp) => {
    for (const [k, v] of Object.entries(r)) if (rx.test(k) && v !== '' && typeof v !== 'object') return v as string | number;
    return null;
  };
  const thrust = pick(/^thrust_setting$/);
  let flex = num(pick(/flex_temp|assumed_temp/));
  if (flex === null && thrust) {
    const m = String(thrust).match(/(\d{2})/);
    if (m && /FLEX|D-TO|ATM|SEL/i.test(String(thrust))) flex = Number(m[1]);
  }
  const flaps = pick(/flap_setting/);
  return {
    v1: num(pick(/speeds_v1$/)), vr: num(pick(/speeds_vr$/)), v2: num(pick(/speeds_v2$/)),
    vref: num(pick(/vref/)), vapp: num(pick(/vapp/)),
    flaps: flaps === null ? null : String(flaps), flex
  };
}

interface Ofp {
  dep: string; arr: string; depRwy: string | null; arrRwy: string | null; altn: string | null;
  crzAlt: number | null; costIndex: number | null; route: string | null;
  units: 'KG' | 'LB'; flightNo: string | null;
  weights: NonNullable<PrepInfo['weights']>;
  fuel: NonNullable<PrepInfo['fuel']>;
  transAlt: number | null; transLvl: number | null;
  tlrTakeoff: (rwy: string | null) => Tlr | null;
  tlrLanding: (rwy: string | null) => Tlr | null;
}

// SimBrief 오류 문구를 해결 방법으로 바꾼다 (모르는 오류는 원문 그대로)
function simbriefError(status: string): string {
  if (/no flight plan on file/i.test(status)) {
    return 'SimBrief에 생성된 OFP가 없습니다. SimBrief 웹사이트의 계획 입력 화면 맨 아래 Generate Flight를 눌러 OFP를 만든 뒤 다시 불러오세요 (저장만 해서는 안 됩니다).';
  }
  if (/unknown user/i.test(status)) return 'SimBrief 사용자명 또는 Pilot ID를 찾을 수 없습니다. Account Settings의 Pilot ID를 확인하세요.';
  return `SimBrief: ${status}`;
}

async function fetchSimbrief(user: string): Promise<Ofp> {
  const key = /^\d+$/.test(user) ? 'userid' : 'username';
  const res = await fetch(`https://www.simbrief.com/api/xml.fetcher.php?${key}=${encodeURIComponent(user)}&json=1`,
    { headers: UA, signal: AbortSignal.timeout(TIMEOUT_MS) });
  // SimBrief는 실패해도 JSON에 fetch.status로 이유를 담아 준다
  const j = (await res.json().catch(() => null)) as Json | null;
  if (!j) throw new Error(`SimBrief 응답을 읽지 못했습니다 (HTTP ${res.status})`);
  if (j.fetch?.status && j.fetch.status !== 'Success') throw new Error(simbriefError(String(j.fetch.status)));
  const w = j.weights ?? {}, f = j.fuel ?? {}, g = j.general ?? {};
  const tlrTo = list(j.tlr?.takeoff?.runway), tlrLdg = list(j.tlr?.landing?.runway);
  const findRwy = (rows: Json[], rwy: string | null) => parseTlr(rows.find((r) => normRwy(r.identifier) === rwy));
  return {
    dep: str(j.origin?.icao_code) ?? '',
    arr: str(j.destination?.icao_code) ?? '',
    depRwy: normRwy(j.origin?.plan_rwy),
    arrRwy: normRwy(j.destination?.plan_rwy),
    altn: str(j.alternate?.icao_code) ?? str(list(j.alternate)[0]?.icao_code),
    crzAlt: num(g.initial_altitude),
    costIndex: num(g.costindex),
    route: typeof g.route === 'string' ? g.route : null,
    units: /lb/i.test(String(j.params?.units ?? '')) ? 'LB' : 'KG',
    flightNo: `${g.icao_airline ?? ''}${g.flight_number ?? ''}`.trim() || null,
    weights: {
      zfw: num(w.est_zfw), maxZfw: num(w.max_zfw), tow: num(w.est_tow), maxTow: num(w.max_tow),
      ldw: num(w.est_ldw), maxLdw: num(w.max_ldw), pax: num(w.pax_count_actual) ?? num(w.pax_count),
      cargo: num(w.cargo), zfwcg: num(w.zfw_cg) ?? num(w.est_zfw_cg)
    },
    fuel: {
      block: num(f.plan_ramp), trip: num(f.enroute_burn), altn: num(f.alternate_burn),
      reserve: num(f.reserve), taxi: num(f.taxi), landing: num(f.plan_landing)
    },
    transAlt: num(j.origin?.trans_alt), transLvl: num(j.destination?.trans_level),
    tlrTakeoff: (rwy) => findRwy(tlrTo, rwy),
    tlrLanding: (rwy) => findRwy(tlrLdg, rwy)
  };
}

interface Metar { wdir: number | null; wspd: number; altim: number | null; temp: number | null }

// 실제 날씨(METAR). 실패하면 null (활주로는 다른 기준으로 고른다)
async function fetchMetar(icao: string): Promise<Metar | null> {
  try {
    const res = await fetch(`https://aviationweather.gov/api/data/metar?ids=${icao}&format=json`,
      { headers: UA, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const [m] = (await res.json()) as Array<{ wdir?: number | string; wspd?: number; altim?: number; temp?: number }>;
    if (!m) return null;
    return { wdir: typeof m.wdir === 'number' ? m.wdir : null, wspd: m.wspd ?? 0, altim: m.altim ?? null, temp: m.temp ?? null };
  } catch {
    return null;
  }
}

const windText = (m: Metar | null) => (m ? `${m.wdir === null ? 'VRB' : String(m.wdir).padStart(3, '0')}/${m.wspd}` : null);
const headwind = (m: Metar | null, hdg: number | undefined) =>
  m && m.wdir !== null && hdg !== undefined ? Math.round(m.wspd * Math.cos(((m.wdir - hdg) * Math.PI) / 180)) : null;

// SimBrief 활주로가 FS2020 데이터에 있으면 그대로, 아니면 METAR 바람, 그것도 없으면 ILS·긴 활주로
function pickRunway(ap: Airport, use: 'takeoff' | 'landing', preferred: string | null, wx: Metar | null): { rwy: string | null; note: string } {
  const ends = ap.ends.filter((e) => e[use]);
  if (!ends.length) return { rwy: null, note: 'FS2020 데이터에 활주로 없음' };
  if (preferred && ends.some((e) => e.id === preferred)) return { rwy: preferred, note: 'SimBrief' };
  const byQuality = (a: (typeof ends)[0], b: (typeof ends)[0]) => Number(!!b.ils) - Number(!!a.ils) || b.length - a.length;
  const lost = preferred ? `SimBrief ${preferred}는 FS2020에 없음 → ` : '';
  if (wx && wx.wdir !== null && wx.wspd >= 5) {
    const best = Math.max(...ends.map((e) => headwind(wx, e.hdg)!));
    const pick = ends.filter((e) => headwind(wx, e.hdg)! >= best - 2).sort(byQuality)[0];
    return { rwy: pick.id, note: `${lost}METAR 바람 ${windText(wx)}` };
  }
  return { rwy: [...ends].sort(byQuality)[0].id, note: `${lost}바람 약함 → ILS·긴 활주로` };
}

// 전이 고도: SimBrief에 없을 때 지역별 기본값 (MSFS 데이터에는 들어 있지 않다)
const TRANS_ALT: Array<[string, number]> = [
  ['RK', 14000], ['RJ', 14000], ['RO', 14000], ['RC', 11000], ['RP', 11000], ['VH', 9000], ['VM', 9000],
  ['Z', 9800], ['K', 18000], ['P', 18000], ['C', 18000], ['Y', 10000], ['NZ', 13000], ['WS', 11000],
  ['WM', 11000], ['WI', 11000], ['VT', 11000], ['OM', 13000], ['EG', 6000], ['ED', 5000],
  ['LF', 5000], ['EH', 3000], ['LE', 6000], ['LI', 6000], ['LS', 7000]
];
export const defaultTransAlt = (icao: string) => TRANS_ALT.find(([p]) => icao.startsWith(p))?.[1] ?? null;

const LB = 0.45359237;

export async function buildPlan(nav: NavDb, req: RouteRequest, aircraft: AircraftKind | undefined): Promise<RoutePlan> {
  const ga = aircraft === 'cessna';
  let ofp: Ofp | null = null;
  if (req.simbrief) ofp = await fetchSimbrief(req.simbrief);
  const depId = (ofp?.dep || req.dep || '').toUpperCase();
  const arrId = (ofp?.arr || req.arr || '').toUpperCase();
  if (!/^[A-Z0-9]{3,4}$/.test(depId) || !/^[A-Z0-9]{3,4}$/.test(arrId)) throw new Error('출발·도착 공항 ICAO를 확인하세요');
  const dep = nav.airport(depId), arr = nav.airport(arrId);
  if (!dep) throw new Error(`FS2020 데이터에 ${depId} 공항이 없습니다`);
  if (!arr) throw new Error(`FS2020 데이터에 ${arrId} 공항이 없습니다`);

  const [mDep, mArr] = await Promise.all([fetchMetar(depId), fetchMetar(arrId)]);
  const d = pickRunway(dep, 'takeoff', ofp?.depRwy ?? null, mDep);
  const a = pickRunway(arr, 'landing', ofp?.arrRwy ?? null, mArr);
  const crz = ofp?.crzAlt ?? recommendCruise(dep, arr, ga ? 'low' : 'high');
  const r = nav.route({ dep: depId, arr: arrId, depRwy: d.rwy ?? undefined, arrRwy: a.rwy ?? undefined, crz, level: ga ? 'low' : 'high' });

  const simbriefRoute = ofp?.route ?? null;
  const warnings = [...r.warnings];
  if (simbriefRoute && !sameRoute(simbriefRoute, [r.sid, r.route, r.star])) {
    warnings.push('SimBrief 경로와 FS2020 경로가 다릅니다. MCDU에는 이 화면의 경로를 입력하고 INIT REQUEST는 쓰지 마세요.');
  }
  const w = ofp?.weights;
  for (const [k, max, name] of [['zfw', 'maxZfw', 'ZFW'], ['tow', 'maxTow', '이륙중량'], ['ldw', 'maxLdw', '착륙중량']] as const) {
    if (w?.[k] && w[max] && w[k]! > w[max]!) warnings.push(`${name}이(가) 최대치를 넘습니다.`);
  }

  // ---------- 성능 ----------
  const depEnd = dep.ends.find((e) => e.id === d.rwy);
  const arrEnd = arr.ends.find((e) => e.id === a.rwy);
  const arrHead = headwind(mArr, arrEnd?.hdg);
  const toKg = (v: number | null | undefined) => (v === null || v === undefined ? null : ofp?.units === 'LB' ? v * LB : v);
  let takeoff: PrepInfo['takeoff'] = null;
  let landing: PrepInfo['landing'] = null;
  const tlrT = ofp?.tlrTakeoff(d.rwy) ?? null;
  const tlrL = ofp?.tlrLanding(a.rwy) ?? null;
  if (ga) {
    takeoff = { v1: null, vr: 55, v2: null, flaps: '0–10°', flex: null, src: 'POH 참고값' };
    landing = { vls: null, vapp: 65, conf: 'FULL', src: 'POH 참고값' };
  } else {
    if (tlrT?.v1) {
      takeoff = { v1: tlrT.v1, vr: tlrT.vr, v2: tlrT.v2, flaps: tlrT.flaps?.match(/\d+/)?.[0] ?? tlrT.flaps, flex: tlrT.flex, src: 'SimBrief TLR' };
    } else {
      const tow = toKg(w?.tow);
      if (tow) takeoff = { ...a320Takeoff(tow), flaps: '1', flex: null, src: '근사값' };
    }
    if (tlrL?.vapp || tlrL?.vref) {
      landing = { vls: tlrL.vref, vapp: tlrL.vapp ?? tlrL.vref, conf: null, src: 'SimBrief TLR' };
    } else {
      const ldw = toKg(w?.ldw);
      if (ldw) landing = { ...a320Landing(ldw, arrHead ?? 0), conf: 'FULL', src: '근사값' };
    }
  }
  const sidTopAlt = r.fixes
    .filter((f) => f.kind === 'sid' && /^\d+B?$/.test(f.alt))
    .map((f) => parseInt(f.alt, 10))
    .sort((x, y) => y - x)[0] ?? null;

  const prep: PrepInfo = {
    units: ofp?.units ?? 'KG',
    flightNo: ofp?.flightNo ?? null,
    weights: w ?? null,
    fuel: ofp?.fuel ?? null,
    takeoff,
    landing,
    dep: {
      elev: dep.elev, qnh: mDep?.altim ? Math.round(mDep.altim) : null, temp: mDep?.temp ?? null, wind: windText(mDep),
      transAlt: ofp?.transAlt ?? defaultTransAlt(depId), thrRed: Math.round((dep.elev + 1500) / 10) * 10, rwyLength: depEnd?.length ?? null
    },
    arr: {
      elev: arr.elev, qnh: mArr?.altim ? Math.round(mArr.altim) : null, temp: mArr?.temp ?? null, wind: windText(mArr),
      transLvl: ofp?.transLvl ?? null, minimum: Math.round(arr.elev + 200), rwyLength: arrEnd?.length ?? null, headwind: arrHead
    },
    sidTopAlt
  };

  return {
    source: ofp ? 'simbrief' : 'manual',
    loadedAt: new Date().toISOString(),
    dep: { icao: r.dep.icao, name: r.dep.name, rwy: r.dep.rwy },
    arr: { icao: r.arr.icao, name: r.arr.name, rwy: r.arr.rwy },
    rwyNote: d.note === a.note ? d.note : `출발 ${d.note} · 도착 ${a.note}`,
    altn: ofp?.altn ?? null,
    crzAlt: crz,
    crzNote: ofp?.crzAlt ? 'SimBrief' : '권장 (거리·방향 기준)',
    costIndex: ofp?.costIndex ?? null,
    blockFuel: ofp?.fuel.block ? { value: ofp.fuel.block, unit: ofp.units } : null,
    sid: r.sid, sidTrans: r.sidTrans, star: r.star, starTrans: r.starTrans,
    appr: r.appr, via: r.via,
    route: r.route,
    simbriefRoute,
    fixes: r.fixes,
    distance: r.distance,
    warnings,
    prep,
    plnPath: null
  };
}

// 비행 중 도착 활주로 변경 또는 회항. 지금 위치부터 새 도착 절차까지 잇는다 (지상에서는 전체 경로를 다시 계산)
export function replan(nav: NavDb, old: RoutePlan, change: { arr: string; rwy?: string }, now: { lat: number; lon: number; next: number; onGround: boolean }, ga: boolean): RoutePlan {
  const same = change.arr === old.arr.icao;
  const arr = nav.airport(change.arr);
  if (!arr) throw new Error(`FS2020 데이터에 ${change.arr} 공항이 없습니다`);
  const rwy = change.rwy ?? pickRunway(arr, 'landing', null, null).rwy;
  const r = nav.route({ dep: old.dep.icao, arr: change.arr, depRwy: old.dep.rwy ?? undefined, arrRwy: rwy ?? undefined, crz: old.crzAlt ?? undefined, level: ga ? 'low' : 'high' });
  const inStar = same && ['star', 'appr'].includes(old.fixes[now.next]?.kind);
  let fixes = r.fixes;
  if (!now.onGround) {
    // 같은 공항이면 남은 항로는 그대로 두고, STAR에 이미 들어섰으면 새 접근 절차로 바로 간다
    const enr = same ? old.fixes.slice(now.next).filter((f) => f.kind === 'sid' || f.kind === 'enr') : [];
    const tail = r.fixes.filter((f, i) => i > 0 && (f.kind === 'appr' || f.kind === 'apt' || (f.kind === 'star' && !inStar)));
    fixes = [{ ident: 'PPOS', lat: now.lat, lon: now.lon, alt: '', via: '', kind: 'enr', dist: 0 }, ...enr, ...tail.filter((f) => f.ident !== enr.at(-1)?.ident)];
    fixes = fixes.map((f, i) => ({ ...f, via: i === 1 ? 'DCT' : f.via, dist: i ? distNm(fixes[i - 1], f) : 0 }));
  }
  const end = arr.ends.find((e) => e.id === rwy);
  const star = inStar && !now.onGround ? null : r.star;
  return {
    ...old,
    arr: { icao: r.arr.icao, name: r.arr.name, rwy: r.arr.rwy },
    rwyNote: '관제 요청으로 변경',
    star, starTrans: star ? r.starTrans : null, appr: r.appr, via: r.via,
    route: now.onGround ? r.route : same ? old.route : 'DCT',
    fixes,
    distance: Math.round(fixes.reduce((s, f) => s + f.dist, 0)),
    warnings: r.warnings,
    prep: {
      ...old.prep,
      arr: same
        ? { ...old.prep.arr, rwyLength: end?.length ?? null, headwind: null }
        : { elev: arr.elev, qnh: null, temp: null, wind: null, transLvl: null, minimum: Math.round(arr.elev + 200), rwyLength: end?.length ?? null, headwind: null }
    }
  };
}

// 권장 순항 고도: 거리 × 100ft, 기체 상한 이하, 방향별 고도 규칙(자방위 0~179° 홀수, 180~359° 짝수 천 피트)
function recommendCruise(dep: Airport, arr: Airport, level: 'high' | 'low'): number {
  const toRad = Math.PI / 180;
  const y = Math.sin((arr.lon - dep.lon) * toRad) * Math.cos(arr.lat * toRad);
  const x = Math.cos(dep.lat * toRad) * Math.sin(arr.lat * toRad) - Math.sin(dep.lat * toRad) * Math.cos(arr.lat * toRad) * Math.cos((arr.lon - dep.lon) * toRad);
  const trueCourse = (Math.atan2(y, x) / toRad + 360) % 360;
  const magCourse = (trueCourse - (dep.magVar || 0) + 360) % 360; // magVar: 동편차 +
  const east = magCourse < 180;
  const [min, max] = level === 'low' ? [3000, 9000] : [10000, 37000];
  const raw = Math.min(max, Math.max(min, distNm(dep, arr) * 100));
  // 2000ft 간격의 홀수/짝수 고도 중 raw 이하에서 가장 높은 것 (RVSM 구간도 같은 규칙)
  let alt = Math.floor(raw / 1000) * 1000;
  if ((alt / 1000) % 2 !== (east ? 1 : 0)) alt -= 1000;
  return Math.max(alt, east ? min + 1000 * ((min / 1000 + 1) % 2) : min + 1000 * ((min / 1000) % 2));
}

// 공항·DCT·고도 표기를 빼고 지점과 항로 이름만 비교한다
function sameRoute(simbrief: string, parts: Array<string | null>): boolean {
  const norm = (s: string) => s.toUpperCase().split(/\s+/).filter((t) => t && t !== 'DCT' && !/^[NS]\d|\/|^[A-Z]{4}$/.test(t)).join(' ');
  return norm(simbrief) === norm(parts.filter(Boolean).join(' '));
}
