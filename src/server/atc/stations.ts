import type { AtcRole, RoutePlan } from '../../shared/protocol.js';
import type { ComRow, NavDb } from '../route/navdb.js';
import type { LatLon } from '../route/navdb.js';
import { stationName } from './phrases.js';

export interface Station { role: AtcRole; label: string; name: string; freq: number | null }

const LABEL: Record<AtcRole, string> = {
  del: 'DELIVERY', gnd: 'GROUND', twr: 'TOWER', dep: 'DEPARTURE', ctr: 'CONTROL', app: 'APPROACH', arrTwr: 'TOWER', arrGnd: 'GROUND'
};

const CIVIL = (r: ComRow) => r.freq >= 118e6 && r.freq < 137e6 && r.freq !== 121.5e6;

// 한 공항에 같은 종류 주파수가 여러 개면 하나를 고른다. 타워·지상은 대표 대역(118~119, 121.6~121.9)을 먼저, 끝자리가 .X00이면 더 먼저
function pick(rows: ComRow[], types: string[]): ComRow | null {
  for (const t of types) {
    const c = rows.filter((r) => r.type === t && CIVIL(r));
    if (!c.length) continue;
    const score = (r: ComRow) => {
      const band = t === 'T' ? r.freq < 120e6 : t === 'G' || t === 'C' ? r.freq >= 121.6e6 && r.freq < 122e6 : true;
      return (band ? 0 : 2) + (r.freq % 100_000 === 0 ? 0 : 1);
    };
    return [...c].sort((a, b) => score(a) - score(b))[0];
  }
  return null;
}

// 미국·캐나다는 Clearance / Center, 그 밖은 Delivery / Control
const isNA = (icao: string) => /^[KC]|^P[AH]/.test(icao);

export function centerStation(nav: NavDb, pos: LatLon, icao: string): Station | null {
  const c = nav.centerAt(pos);
  return c ? { role: 'ctr', label: isNA(icao) ? 'CENTER' : LABEL.ctr, name: stationName(c.name, isNA(icao) ? 'Center' : 'Control'), freq: c.freq } : null;
}

// 경로에서 만나는 관제석. 공항에 없는 관제석은 빠지고(소형 공항), 앞 관제석이 맡는다
export function buildStations(nav: NavDb, plan: RoutePlan): Partial<Record<AtcRole, Station>> {
  const dep = nav.coms(plan.dep.icao), arr = nav.coms(plan.arr.icao);
  const mk = (role: AtcRole, icao: string, row: ComRow | null, suffix: string): Station | undefined =>
    row ? { role, label: LABEL[role], name: stationName(row.name || icao, suffix), freq: row.freq } : undefined;
  const mid = plan.fixes[Math.floor(plan.fixes.length / 2)];
  const out: Partial<Record<AtcRole, Station>> = {
    del: mk('del', plan.dep.icao, pick(dep, ['C', 'CPT']), isNA(plan.dep.icao) ? 'Clearance' : 'Delivery'),
    gnd: mk('gnd', plan.dep.icao, pick(dep, ['G']), 'Ground'),
    twr: mk('twr', plan.dep.icao, pick(dep, ['T']), 'Tower'),
    dep: mk('dep', plan.dep.icao, pick(dep, ['D', 'A']), 'Departure'),
    ctr: (mid && centerStation(nav, mid, plan.dep.icao)) || undefined,
    app: mk('app', plan.arr.icao, pick(arr, ['A', 'D']), 'Approach'),
    arrTwr: mk('arrTwr', plan.arr.icao, pick(arr, ['T']), 'Tower'),
    arrGnd: mk('arrGnd', plan.arr.icao, pick(arr, ['G']), 'Ground')
  };
  for (const k of Object.keys(out) as AtcRole[]) if (!out[k]) delete out[k];
  return out;
}
