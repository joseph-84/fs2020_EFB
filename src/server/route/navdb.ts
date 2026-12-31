// FS2020 항법 데이터 (Little Navmap DB) 읽기 + 항로 계산
// 활주로·SID·STAR·접근·항로가 모두 심 내부 데이터 기준이므로 MCDU/FMC와 일치한다.
// 원본: 비행 준비 도우미(~/data_backup/dev/fs/navdb.mjs)를 EFB용으로 옮긴 것
import type { DatabaseSync } from 'node:sqlite';
import type { MapNavItem, RouteFix } from '../../shared/protocol.js';
import type { TaxiRows } from './taxi.js';

export interface LatLon { lat: number; lon: number }

const R_NM = 3440.065;
const rad = (d: number) => (d * Math.PI) / 180;

export function distNm(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_NM * Math.asin(Math.min(1, Math.sqrt(h)));
}

// 접근 방식 우선순위 (낮을수록 우선)
const APPR_RANK: Record<string, number> = { ILS: 0, GLS: 1, RNAV: 2, GPS: 3, LOC: 4, LOCB: 5, VORDME: 6, VOR: 7, NDBDME: 8, NDB: 9 };
const APPR_NAME: Record<string, string> = { ILS: 'ILS', GLS: 'GLS', RNAV: 'RNAV', GPS: 'RNAV', LOC: 'LOC', LOCB: 'LOC-BC', VORDME: 'VOR/DME', VOR: 'VOR', NDBDME: 'NDB/DME', NDB: 'NDB' };

// 고도 제한 표기: 5000A = 이상, 5000B = 이하
function altText(desc: string | null, a1: number | null, a2: number | null): string {
  if (!a1) return '';
  switch (desc) {
    case '+': return `${a1}A`;
    case '-': return `${a1}B`;
    case 'B': return `${Math.min(a1, a2 ?? a1)}A${Math.max(a1, a2 ?? a1)}B`;
    default: return `${a1}`;
  }
}

class MinHeap {
  private a: Array<[number, string]> = [];
  push(k: number, v: string): void {
    const a = this.a; a.push([k, v]);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop(): [number, string] {
    const a = this.a, top = a[0], last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
  get size(): number { return this.a.length; }
}

export interface ComRow { type: string; freq: number; name: string }

// 경계 다각형: 점 개수(uint32) 뒤에 경도·위도(float32)가 빅엔디언으로 이어진다
function inPolygon(p: LatLon, geometry: Uint8Array | null): boolean {
  if (!geometry || geometry.byteLength < 28) return false;
  const v = new DataView(geometry.buffer, geometry.byteOffset, geometry.byteLength);
  const n = Math.min(v.getUint32(0), Math.floor((geometry.byteLength - 4) / 8));
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = v.getFloat32(4 + i * 8), yi = v.getFloat32(8 + i * 8), xj = v.getFloat32(4 + j * 8), yj = v.getFloat32(8 + j * 8);
    if (yi > p.lat !== yj > p.lat && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export interface RunwayEnd { id: string; hdg: number; ils: string | null; ilsFreq: string | null; takeoff: boolean; landing: boolean; length: number }

export interface Airport {
  icao: string; name: string; lat: number; lon: number; elev: number; magVar: number;
  ends: RunwayEnd[];
}

interface Leg { ident: string; region: string | null; fixType: string | null; lat: number | null; lon: number | null; alt: string; spd: number | null; missed: boolean }
interface Procedure { name: string; legs: Leg[]; trans: Array<{ name: string; legs: Leg[] }> }
interface Approach extends Procedure { arinc: string; type: string; suffix: string | null; label: string; rank: number }
interface Node { ident: string; region: string; fixType: string; lat: number; lon: number }
interface Edge { to: string; airway: string; type: string; minAlt: number; dist: number }
type FixPt = Leg & { lat: number; lon: number };
interface DepCand { sid: string; trans: string | null; legs: Leg[]; exit: FixPt; cost: number }
interface ArrCand { star: string; trans: string | null; legs: Leg[]; entry: FixPt; cost: number }
interface PathSeg { to: string; airway: string }

// level: high = 저고도 항로(V) 제외, low = 모든 항로 (한국 항로는 대부분 J로 분류돼 GA도 써야 한다). 둘 다 최저 고도 ≤ 순항 고도
// direct: 항로망을 쓰지 않고 직선 (너무 돌아가는 경로 대신)
export interface RouteOptions { dep: string; arr: string; depRwy?: string; arrRwy?: string; crz?: number; level?: 'high' | 'low'; direct?: boolean }

export interface NavRoute {
  dep: { icao: string; name: string; rwy: string | null; elev: number };
  arr: { icao: string; name: string; rwy: string | null; elev: number };
  sid: string | null; sidTrans: string | null;
  star: string | null; starTrans: string | null;
  appr: { label: string; ils: string | null; ilsFreq: string | null; type: string; suffix: string | null } | null;
  via: string | null;
  route: string;       // SID 끝 ~ STAR 시작 (MCDU AIRWAYS 입력용)
  fixes: RouteFix[];
  distance: number;
  warnings: string[];
}

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export class NavDb {
  private readonly db: DatabaseSync;
  readonly meta: Row;
  readonly graphMs: number;
  private nodes = new Map<string, Node>();
  private adj = new Map<string, Edge[]>();
  private grid = new Map<string, string[]>();
  private coordCache = new Map<string, LatLon | null>();

  constructor(db: DatabaseSync) {
    this.db = db;
    this.meta = this.get('select * from metadata') ?? {};
    const t0 = Date.now();
    this.buildGraph();
    this.graphMs = Date.now() - t0;
  }

  private q(sql: string, ...a: Array<string | number | null>): Row[] { return this.db.prepare(sql).all(...a) as Row[]; }
  private get(sql: string, ...a: Array<string | number | null>): Row | undefined { return this.db.prepare(sql).get(...a) as Row | undefined; }

  // ---------- 공항 / 활주로 ----------
  airport(icao: string): Airport | null {
    const ap = this.get('select airport_id, ident, name, altitude, lonx, laty, mag_var from airport where ident = ?', icao);
    if (!ap) return null;
    const ends = this.q(`select e.name, e.heading, e.is_takeoff, e.is_landing, e.ils_ident, r.length,
        (select frequency from ils where ident = e.ils_ident and loc_airport_ident = ? limit 1) ils_freq
      from runway r join runway_end e on e.runway_end_id in (r.primary_end_id, r.secondary_end_id)
      where r.airport_id = ?`, icao, ap.airport_id);
    return {
      icao: ap.ident, name: ap.name, lat: ap.laty, lon: ap.lonx, elev: ap.altitude, magVar: ap.mag_var,
      ends: ends
        .filter((e) => /^\d/.test(e.name))
        .map((e) => ({
          id: e.name, hdg: e.heading, ils: e.ils_ident, ilsFreq: e.ils_freq ? (e.ils_freq / 1000).toFixed(2) : null,
          takeoff: !!e.is_takeoff, landing: !!e.is_landing, length: e.length
        }))
    };
  }

  // ---------- 지도 ----------
  // 지도 화면 범위 안의 공항(활주로 3000ft 이상, 긴 순서)과 VOR/NDB
  // 공항 관제 주파수 (Hz). type: C 허가 · G 지상 · T 타워 · D 출발 · A 접근 …
  coms(icao: string): ComRow[] {
    return this.q(`select c.type, c.frequency, c.name from com c join airport a on a.airport_id = c.airport_id where a.ident = ? order by c.com_id`, icao)
      .map((r) => ({ type: r.type, freq: r.frequency, name: r.name ?? '' }));
  }

  // 유도로 연결, 활주로, 주기장 (택시 경로 계산용)
  taxi(icao: string): TaxiRows {
    const id = this.get('select airport_id from airport where ident = ?', icao)?.airport_id ?? -1;
    return {
      paths: this.q('select name, width, start_type, start_lonx, start_laty, end_type, end_lonx, end_laty from taxi_path where airport_id = ?', id)
        .map((r) => ({ name: r.name ?? '', width: r.width, a: { lat: r.start_laty, lon: r.start_lonx }, b: { lat: r.end_laty, lon: r.end_lonx }, hold: [/H/.test(r.start_type), /H/.test(r.end_type)] })),
      runways: this.q(`select r.width, p.name a, s.name b, p.lonx ax, p.laty ay, s.lonx bx, s.laty by from runway r
          join runway_end p on p.runway_end_id = r.primary_end_id join runway_end s on s.runway_end_id = r.secondary_end_id where r.airport_id = ?`, id)
        .map((r) => ({ ids: [r.a, r.b], a: { lat: r.ay, lon: r.ax }, b: { lat: r.by, lon: r.bx }, width: r.width })),
      parking: this.q('select type, name, number, radius, lonx, laty from parking where airport_id = ?', id)
        .map((r) => ({ type: r.type ?? '', name: r.name ?? '', number: r.number, radius: r.radius, lat: r.laty, lon: r.lonx }))
    };
  }

  // 이 위치를 맡는 항로 관제소 (경계 다각형 기준)
  centerAt(p: LatLon): { name: string; freq: number } | null {
    const rows = this.q(`select com_name, com_frequency, geometry from boundary where type = 'C' and com_frequency > 0
        and min_lonx <= ? and max_lonx >= ? and min_laty <= ? and max_laty >= ?`, p.lon, p.lon, p.lat, p.lat);
    const r = rows.find((x) => inPolygon(p, x.geometry));
    return r ? { name: r.com_name ?? 'Radar', freq: r.com_frequency * 1000 } : null;
  }

  // 회항 후보: ILS가 있고 활주로가 충분히 긴 가까운 공항
  diversions(p: LatLon, minRwyFt: number, limit = 5): Array<{ icao: string; name: string; dist: number }> {
    const dLat = 3, dLon = 3 / Math.max(0.2, Math.cos(rad(p.lat)));
    return this.q(`select ident, name, lonx, laty from airport where longest_runway_length >= ? and num_runway_end_ils > 0 and is_closed = 0 and is_military = 0
        and lonx between ? and ? and laty between ? and ?`, minRwyFt, p.lon - dLon, p.lon + dLon, p.lat - dLat, p.lat + dLat)
      .map((r) => ({ icao: r.ident as string, name: r.name as string, dist: distNm(p, { lat: r.laty, lon: r.lonx }) }))
      .sort((a, b) => a.dist - b.dist).slice(0, limit);
  }

  mapItems(s: number, w: number, n: number, e: number, limit = 300): MapNavItem[] {
    const box = [s, n, w, e] as const;
    const apts = this.q(`select ident, laty, lonx from airport where laty between ? and ? and lonx between ? and ?
      and longest_runway_length >= 3000 order by longest_runway_length desc limit ?`, ...box, limit);
    const vors = this.q('select ident, laty, lonx from vor where laty between ? and ? and lonx between ? and ? limit ?', ...box, limit);
    const ndbs = this.q('select ident, laty, lonx from ndb where laty between ? and ? and lonx between ? and ? limit ?', ...box, limit);
    const item = (kind: MapNavItem['kind']) => (r: Row): MapNavItem => ({ ident: r.ident, kind, lat: r.laty, lon: r.lonx });
    return [...apts.map(item('apt')), ...vors.map(item('vor')), ...ndbs.map(item('ndb'))];
  }

  // ---------- 절차 ----------
  // 고정점 좌표 (LNM DB의 leg 테이블에는 좌표가 비어 있는 경우가 많다)
  private fixCoord(ident: string, region: string, type: string, airport: string): LatLon | null {
    if (!ident) return null;
    const ck = `${ident}|${region}|${type}|${airport}`;
    if (this.coordCache.has(ck)) return this.coordCache.get(ck)!;
    let r: Row | undefined;
    if (type === 'R' || /^RW\d/.test(ident)) {
      r = this.get(`select e.laty lat, e.lonx lon from runway_end e join runway r on e.runway_end_id in (r.primary_end_id, r.secondary_end_id)
        join airport a on a.airport_id = r.airport_id where a.ident = ? and e.name = ?`, airport, ident.replace(/^RW/, ''));
    } else if (type === 'V') {
      r = this.get('select laty lat, lonx lon from vor where ident = ? and region = ?', ident, region);
    } else if (type === 'N' || type === 'TN') {
      r = this.get('select laty lat, lonx lon from ndb where ident = ? and region = ? order by (airport_ident = ?) desc', ident, region, airport);
    }
    r ??= this.get('select laty lat, lonx lon from waypoint where ident = ? and region = ? order by (airport_ident = ?) desc', ident, region, airport)
      ?? this.get('select laty lat, lonx lon from vor where ident = ? and region = ?', ident, region)
      ?? this.get('select laty lat, lonx lon from ndb where ident = ? and region = ?', ident, region);
    const out = r ? { lat: r.lat as number, lon: r.lon as number } : null;
    this.coordCache.set(ck, out);
    return out;
  }

  private legs(table: 'approach_leg' | 'transition_leg', idCol: string, id: number): Leg[] {
    return this.q(`select type, fix_ident, fix_region, fix_type, fix_airport_ident, fix_lonx lon, fix_laty lat, alt_descriptor, altitude1, altitude2, speed_limit
      ${table === 'approach_leg' ? ', is_missed' : ''} from ${table} where ${idCol} = ? order by ${table}_id`, id)
      .map((l) => {
        const c = l.lat != null ? (l as LatLon) : this.fixCoord(l.fix_ident, l.fix_region, l.fix_type, l.fix_airport_ident);
        return {
          ident: l.fix_ident, region: l.fix_region, fixType: l.fix_type, lat: c?.lat ?? null, lon: c?.lon ?? null,
          alt: altText(l.alt_descriptor, l.altitude1, l.altitude2), spd: l.speed_limit || null, missed: !!l.is_missed
        };
      });
  }

  // SID(D) / STAR(A): 해당 활주로용, 없으면 활주로 공통 절차
  private procedures(icao: string, kind: 'D' | 'A', rwy: string): Procedure[] {
    return this.q('select approach_id, fix_ident name from approach where airport_ident = ? and suffix = ? and (runway_name = ? or runway_name is null)', icao, kind, rwy)
      .map((r) => ({
        name: r.name,
        legs: this.legs('approach_leg', 'approach_id', r.approach_id).filter((l) => !l.missed),
        trans: this.q('select transition_id, fix_ident from transition where approach_id = ?', r.approach_id)
          .map((t) => ({ name: t.fix_ident, legs: this.legs('transition_leg', 'transition_id', t.transition_id) }))
      }));
  }

  private approaches(icao: string, rwy: string): Approach[] {
    return this.q(`select approach_id, arinc_name, type, suffix, runway_name from approach
        where airport_ident = ? and (suffix is null or suffix not in ('D', 'A')) and runway_name = ?`, icao, rwy)
      .map((r) => ({
        name: r.arinc_name, arinc: r.arinc_name, type: r.type, suffix: r.suffix,
        label: `${APPR_NAME[r.type] || r.type}${r.suffix ? '-' + r.suffix : ''} ${r.runway_name}`,
        rank: (APPR_RANK[r.type] ?? 20) * 100 + (r.suffix ? r.suffix.charCodeAt(0) - 64 : 0),
        legs: this.legs('approach_leg', 'approach_id', r.approach_id).filter((l) => !l.missed),
        trans: this.q('select transition_id, fix_ident from transition where approach_id = ?', r.approach_id)
          .map((t) => ({ name: t.fix_ident, legs: this.legs('transition_leg', 'transition_id', t.transition_id) }))
      }))
      .sort((a, b) => a.rank - b.rank);
  }

  // ---------- 항로망 ----------
  private buildGraph(): void {
    const key = (ident: string, region: string) => `${ident}|${region}`;
    const wp = new Map<number, string>();
    for (const w of this.q('select waypoint_id, ident, region, type, lonx, laty from waypoint where num_jet_airway > 0 or num_victor_airway > 0')) {
      const k = key(w.ident, w.region);
      wp.set(w.waypoint_id, k);
      if (!this.nodes.has(k)) this.nodes.set(k, { ident: w.ident, region: w.region, fixType: w.type, lat: w.laty, lon: w.lonx });
    }
    const add = (a: string, e: Edge) => { if (!this.adj.has(a)) this.adj.set(a, []); this.adj.get(a)!.push(e); };
    for (const s of this.q('select airway_name, airway_type, direction, minimum_altitude, from_waypoint_id f, to_waypoint_id t, from_lonx, from_laty, to_lonx, to_laty from airway')) {
      const a = wp.get(s.f), b = wp.get(s.t);
      if (!a || !b) continue;
      const e = { airway: s.airway_name, type: s.airway_type, minAlt: s.minimum_altitude || 0,
        dist: distNm({ lat: s.from_laty, lon: s.from_lonx }, { lat: s.to_laty, lon: s.to_lonx }) };
      if (s.direction !== 'B') add(a, { to: b, ...e });
      if (s.direction !== 'F') add(b, { to: a, ...e });
    }
    // 근처 노드 탐색용 1도 격자
    for (const [k, n] of this.nodes) {
      const g = `${Math.floor(n.lat)},${Math.floor(n.lon)}`;
      if (!this.grid.has(g)) this.grid.set(g, []);
      this.grid.get(g)!.push(k);
    }
  }

  private near(p: LatLon, radiusNm: number): Array<[string, number]> {
    const out: Array<[string, number]> = [];
    const dLat = Math.ceil(radiusNm / 60), dLon = Math.ceil(radiusNm / (60 * Math.max(0.2, Math.cos(rad(p.lat)))));
    for (let la = Math.floor(p.lat) - dLat; la <= Math.floor(p.lat) + dLat; la++)
      for (let lo = Math.floor(p.lon) - dLon; lo <= Math.floor(p.lon) + dLon; lo++)
        for (const k of this.grid.get(`${la},${((lo + 180 + 360) % 360) - 180}`) || []) {
          const d = distNm(p, this.nodes.get(k)!);
          if (d <= radiusNm && this.adj.has(k)) out.push([k, d]);
        }
    return out;
  }

  // ---------- 경로 계산 ----------
  route(opts: RouteOptions): NavRoute {
    const dep = this.airport(opts.dep), arr = this.airport(opts.arr);
    if (!dep) throw new Error(`FS2020 데이터에 ${opts.dep} 공항이 없습니다`);
    if (!arr) throw new Error(`FS2020 데이터에 ${opts.arr} 공항이 없습니다`);
    const depPt = { lat: dep.lat, lon: dep.lon }, arrPt = { lat: arr.lat, lon: arr.lon };
    const gcd = distNm(depPt, arrPt);
    const legLen = (legs: Leg[], start?: LatLon) => {
      let d = 0, prev: LatLon | undefined = start;
      for (const l of legs) if (l.lat != null && l.ident) { if (prev) d += distNm(prev, l as FixPt); prev = l as FixPt; }
      return d;
    };
    const lastFix = (legs: Leg[]) => [...legs].reverse().find((l) => l.ident && l.lat != null) as FixPt | undefined;
    const firstFix = (legs: Leg[]) => legs.find((l) => l.ident && l.lat != null) as FixPt | undefined;

    // 출발 후보: SID(+전이) 끝점
    const sids = opts.depRwy ? this.procedures(dep.icao, 'D', opts.depRwy) : [];
    const depCands: DepCand[] = [];
    for (const s of sids) {
      const variants = [{ trans: null, legs: s.legs }, ...s.trans.map((t) => ({ trans: t.name, legs: [...s.legs, ...t.legs] }))];
      for (const v of variants) {
        const exit = lastFix(v.legs);
        if (exit) depCands.push({ sid: s.name, trans: v.trans, legs: v.legs, exit, cost: legLen(v.legs, depPt) });
      }
    }
    // 도착 후보: (전이+)STAR 시작점
    const stars = opts.arrRwy ? this.procedures(arr.icao, 'A', opts.arrRwy) : [];
    const arrCands: ArrCand[] = [];
    for (const s of stars) {
      const variants = [{ trans: null, legs: s.legs }, ...s.trans.map((t) => ({ trans: t.name, legs: [...t.legs, ...s.legs] }))];
      for (const v of variants) {
        const entry = firstFix(v.legs), last = lastFix(v.legs);
        if (entry && last) arrCands.push({ star: s.name, trans: v.trans, legs: v.legs, entry, cost: legLen(v.legs) + distNm(last, arrPt) });
      }
    }

    // 짧은 비행(또는 항로망에 붙지 않는 경우)은 직선
    let best = gcd > 40 && !opts.direct ? this.search(depPt, arrPt, depCands, arrCands, opts.level ?? 'high', opts.crz) : null;
    const isDct = !best;
    best ??= {
      path: [],
      dc: depCands.sort((a, b) => a.cost - b.cost)[0] ?? null,
      ac: arrCands.sort((a, b) => a.cost - b.cost)[0] ?? null
    };

    // 결과 조립
    const { dc, ac } = best;
    const crzText = opts.crz ? `FL${Math.round(opts.crz / 100)}` : '';
    const fixes: RouteFix[] = [];
    const push = (f: { ident: string; lat: number | null; lon: number | null; alt?: string; region?: string | null; fixType?: string | null }, via: string, kind: RouteFix['kind']) => {
      if (!f.ident || f.lat == null || f.lon == null) return;
      const prev = fixes.at(-1);
      if (prev && prev.ident === f.ident) { if (f.alt && !prev.alt) prev.alt = f.alt; return; }
      fixes.push({ ident: f.ident, lat: f.lat, lon: f.lon, alt: f.alt || '', via, kind, dist: 0, region: f.region ?? null, fixType: f.fixType ?? null });
    };
    fixes.push({ ident: dep.icao, lat: dep.lat, lon: dep.lon, alt: '', via: '', kind: 'apt', dist: 0 });
    if (dc) for (const l of dc.legs) push(l, dc.sid, 'sid');
    for (const seg of best.path) push({ ...this.nodes.get(seg.to)!, alt: crzText }, seg.airway || 'DCT', 'enr');
    if (ac) for (const l of ac.legs) push(l, ac.star, 'star');

    // 접근 절차 + VIA (STAR 끝점과 이어지는 접근 전이)
    const apprs = opts.arrRwy ? this.approaches(arr.icao, opts.arrRwy) : [];
    const appr = apprs[0] ?? null;
    let via: string | null = null;
    if (appr) {
      const starFixes = new Set(ac ? ac.legs.map((l) => l.ident) : []);
      const t = appr.trans.find((t) => starFixes.has(t.legs[0]?.ident) || starFixes.has(t.name));
      via = t?.name ?? null;
      const apprLegs = [...(t ? t.legs : []), ...appr.legs];
      // STAR와 겹치는 앞부분은 건너뛴다
      const lastStar = fixes.at(-1)?.ident;
      const k = apprLegs.findIndex((l) => l.ident === lastStar);
      for (const l of apprLegs.slice(k + 1)) push(l, appr.arinc, 'appr');
    }
    if (fixes.at(-1)!.ident !== arr.icao && !/^RW/.test(fixes.at(-1)!.ident)) {
      fixes.push({ ident: arr.icao, lat: arr.lat, lon: arr.lon, alt: '', via: 'DCT', kind: 'apt', dist: 0 });
    }

    let total = 0;
    for (let i = 1; i < fixes.length; i++) { fixes[i].dist = distNm(fixes[i - 1], fixes[i]); total += fixes[i].dist; }
    if (!isDct && total > gcd * 1.5 + 30) {
      const r = this.route({ ...opts, direct: true });
      return { ...r, warnings: [...r.warnings, `항로망 경로(${Math.round(total)} NM)가 직선의 1.5배를 넘어 직선(DCT)으로 바꿨습니다`] };
    }

    // 항로 문자열 (MCDU AIRWAYS 입력용): SID 끝점 ~ STAR 시작점, 같은 항로 연속 구간은 묶는다
    const segs = [...best.path];
    const tokens: string[] = [];
    if (dc) tokens.push(dc.exit.ident);
    else if (segs[0]?.airway === 'DCT') tokens.push(this.nodes.get(segs.shift()!.to)!.ident);
    for (let i = 0; i < segs.length; i++) {
      const name = segs[i].airway || 'DCT';
      while (i + 1 < segs.length && segs[i + 1].airway === name && name !== 'DCT') i++;
      tokens.push(name, this.nodes.get(segs[i].to)!.ident);
    }
    if (ac && tokens.at(-1) !== ac.entry.ident) tokens.push('DCT', ac.entry.ident);
    if (!tokens.length && !dc && !ac) tokens.push('DCT');

    const arrEnd = arr.ends.find((e) => e.id === opts.arrRwy);
    return {
      dep: { icao: dep.icao, name: dep.name, rwy: opts.depRwy ?? null, elev: dep.elev },
      arr: { icao: arr.icao, name: arr.name, rwy: opts.arrRwy ?? null, elev: arr.elev },
      sid: dc?.sid ?? null, sidTrans: dc?.trans ?? null,
      star: ac?.star ?? null, starTrans: ac?.trans ?? null,
      appr: appr ? { label: appr.label, ils: arrEnd?.ils ?? null, ilsFreq: arrEnd?.ilsFreq ?? null, type: appr.type, suffix: appr.suffix } : null,
      via,
      route: tokens.join(' ').replace(/^(\S+) DCT /, '$1 '),
      fixes,
      distance: Math.round(total),
      warnings: [
        ...(opts.depRwy && !sids.length ? [`${dep.icao} ${opts.depRwy}에는 FS2020 데이터상 SID가 없습니다 (직접 비행)`] : []),
        ...(opts.arrRwy && !stars.length ? [`${arr.icao} ${opts.arrRwy}에는 FS2020 데이터상 STAR가 없습니다`] : []),
        ...(isDct && gcd > 40 ? ['항로망으로 연결하지 못해 직선(DCT) 경로입니다'] : [])
      ]
    };
  }

  // 다중 출발/도착 Dijkstra. 가상 노드 S → (SID 끝점 또는 공항 근처) → 항로망 → (STAR 시작점) → T
  private search(depPt: LatLon, arrPt: LatLon, depCands: DepCand[], arrCands: ArrCand[], level: 'high' | 'low', crz?: number):
    { path: PathSeg[]; dc: DepCand | null; ac: ArrCand | null } | null {
    const allowed = (e: Edge) => (level === 'low' || e.type !== 'V') && (!crz || !e.minAlt || e.minAlt <= crz);
    const DCT_PENALTY = 1.25;
    const dist = new Map<string, number>(), heap = new MinHeap();
    const prev = new Map<string, { from?: string; airway?: string; dct?: boolean } | null>();
    const srcInfo = new Map<string, DepCand | null>();
    const relax = (k: string, d: number, p: { from?: string; airway?: string; dct?: boolean } | null, dc?: DepCand | null) => {
      if (d < (dist.get(k) ?? Infinity)) { dist.set(k, d); prev.set(k, p); if (dc !== undefined) srcInfo.set(k, dc); heap.push(d, k); }
    };
    const keyAt = (p: { ident?: string; region?: string | null }) => (p.ident ? `${p.ident}|${p.region}` : '');
    const seed = (pt: LatLon & { ident?: string; region?: string | null }, cost: number, dc: DepCand | null) => {
      const k0 = this.nodes.has(keyAt(pt)) ? keyAt(pt) : null;
      if (k0 && this.adj.has(k0)) relax(k0, cost, null, dc);
      for (const [k, d] of this.near(pt, k0 ? 0 : 60)) relax(k, cost + d * DCT_PENALTY, { dct: true }, dc);
    };
    if (depCands.length) for (const c of depCands) seed(c.exit, c.cost, c);
    else seed(depPt, 0, null);

    // 도착: 노드 -> [후보, 추가비용]
    const targets = new Map<string, [ArrCand | null, number]>();
    const addTarget = (k: string, extra: number, ac: ArrCand | null) => { const cur = targets.get(k); if (!cur || cur[1] > extra) targets.set(k, [ac, extra]); };
    const sinkFor = (pt: LatLon & { ident?: string; region?: string | null }, cost: number, ac: ArrCand | null) => {
      const k0 = keyAt(pt);
      if (this.adj.has(k0)) addTarget(k0, cost, ac);
      else for (const [k, d] of this.near(pt, 60)) addTarget(k, cost + d * DCT_PENALTY, ac);
    };
    if (arrCands.length) for (const c of arrCands) sinkFor(c.entry, c.cost, c);
    else sinkFor(arrPt, 0, null);
    if (!targets.size || !heap.size) return null;

    let bestT: string | null = null, bestCost = Infinity;
    while (heap.size) {
      const [d, k] = heap.pop();
      if (d > (dist.get(k) ?? Infinity)) continue;
      if (d >= bestCost) break;
      const t = targets.get(k);
      if (t && d + t[1] < bestCost) { bestCost = d + t[1]; bestT = k; }
      for (const e of this.adj.get(k) || []) if (allowed(e)) relax(e.to, d + e.dist, { from: k, airway: e.airway });
    }
    if (!bestT) return null;
    // 경로 복원
    const path: PathSeg[] = [];
    let k = bestT;
    while (prev.get(k)?.from) { const p = prev.get(k)!; path.unshift({ to: k, airway: p.airway! }); k = p.from!; }
    if (prev.get(k)?.dct) path.unshift({ to: k, airway: 'DCT' });
    return { path, dc: srcInfo.get(k) ?? null, ac: targets.get(bestT)![0] };
  }
}
