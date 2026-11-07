import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { RoutePlan } from '../../shared/protocol.js';

// MSFS 월드맵 → 불러오기에서 여는 폴더. 브리지는 게임 PC에서 돌기 때문에 바로 저장한다
export const PLN_DIR = join(homedir(), 'Documents', 'Tablet EFB');

function dms(v: number, pos: string, neg: string): string {
  const h = v >= 0 ? pos : neg;
  v = Math.abs(v);
  const d = Math.floor(v), mf = (v - d) * 60, m = Math.floor(mf), s = (mf - m) * 60;
  return `${h}${d}° ${m}' ${s.toFixed(2)}"`;
}
const lla = (lat: number, lon: number, altFt = 0) =>
  `${dms(lat, 'N', 'S')},${dms(lon, 'E', 'W')},${altFt >= 0 ? '+' : '-'}${Math.abs(altFt).toFixed(2).padStart(9, '0')}`;
const xml = (s: unknown) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);

function rwyTags(rwy: string | null): string {
  const m = String(rwy ?? '').match(/^(\d{1,2})([LRC]?)$/);
  if (!m) return '';
  const des = ({ L: 'LEFT', R: 'RIGHT', C: 'CENTER' } as Record<string, string>)[m[2]];
  return `<RunwayNumberFP>${Number(m[1])}</RunwayNumberFP>${des ? `<RunwayDesignatorFP>${des}</RunwayDesignatorFP>` : ''}`;
}
const wpType = (t: string | null | undefined) => (t === 'V' ? 'VOR' : t === 'N' || t === 'TN' ? 'NDB' : 'Intersection');

// FS2020 항법 데이터로 만든 경로라 SID/STAR/항로 이름이 심과 그대로 맞는다
export function buildPln(p: RoutePlan, level: 'high' | 'low'): string {
  const first = p.fixes[0], last = p.fixes.at(-1)!;
  const dep = { icao: p.dep.icao, name: p.dep.name, lat: first.lat, lon: first.lon, elev: p.prep.dep.elev };
  const arrFix = [...p.fixes].reverse().find((f) => f.ident === p.arr.icao) ?? last;
  const arr = { icao: p.arr.icao, name: p.arr.name, lat: arrFix.lat, lon: arrFix.lon, elev: p.prep.arr.elev };
  const apt = (a: typeof dep) => `    <ATCWaypoint id="${xml(a.icao)}">
      <ATCWaypointType>Airport</ATCWaypointType>
      <WorldPosition>${lla(a.lat, a.lon, a.elev)}</WorldPosition>
      <ICAO><ICAOIdent>${xml(a.icao)}</ICAOIdent></ICAO>
    </ATCWaypoint>`;
  const wps = [apt(dep)];
  for (const f of p.fixes) {
    if (f.kind === 'apt' || /^RW\d/.test(f.ident)) continue;
    let tags = '';
    if (f.kind === 'sid') tags = `<DepartureFP>${xml(p.sid)}</DepartureFP>${rwyTags(p.dep.rwy)}`;
    else if (f.kind === 'enr' && f.via && f.via !== 'DCT') tags = `<ATCAirway>${xml(f.via)}</ATCAirway>`;
    else if (f.kind === 'star') tags = `<ArrivalFP>${xml(p.star)}</ArrivalFP>${rwyTags(p.arr.rwy)}`;
    else if (f.kind === 'appr' && p.appr) {
      tags = `<ApproachTypeFP>${xml(p.appr.type === 'GPS' ? 'RNAV' : p.appr.type)}</ApproachTypeFP>${rwyTags(p.arr.rwy)}${p.appr.suffix ? `<SuffixFP>${xml(p.appr.suffix)}</SuffixFP>` : ''}`;
    }
    wps.push(`    <ATCWaypoint id="${xml(f.ident)}">
      <ATCWaypointType>${wpType(f.fixType)}</ATCWaypointType>
      <WorldPosition>${lla(f.lat, f.lon, 0)}</WorldPosition>
      ${tags}
      <ICAO>${f.region ? `<ICAORegion>${xml(f.region)}</ICAORegion>` : ''}<ICAOIdent>${xml(f.ident)}</ICAOIdent></ICAO>
    </ATCWaypoint>`);
  }
  wps.push(apt(arr));
  return `<?xml version="1.0" encoding="UTF-8"?>
<SimBase.Document Type="AceXML" version="1,0">
  <Descr>AceXML Document</Descr>
  <FlightPlan.FlightPlan>
    <Title>${xml(dep.icao)} to ${xml(arr.icao)}</Title>
    <FPType>IFR</FPType>
    <RouteType>${level === 'low' ? 'LowAlt' : 'HighAlt'}</RouteType>
    <CruisingAlt>${Math.round(p.crzAlt ?? 10000)}</CruisingAlt>
    <DepartureID>${xml(dep.icao)}</DepartureID>
    <DepartureLLA>${lla(dep.lat, dep.lon, dep.elev)}</DepartureLLA>
    <DestinationID>${xml(arr.icao)}</DestinationID>
    <DestinationLLA>${lla(arr.lat, arr.lon, arr.elev)}</DestinationLLA>
    <Descr>${xml(dep.icao)}, ${xml(arr.icao)}</Descr>
    <DepartureName>${xml(dep.name)}</DepartureName>
    <DestinationName>${xml(arr.name)}</DestinationName>
    <AppVersion>
      <AppVersionMajor>11</AppVersionMajor>
      <AppVersionBuild>282174</AppVersionBuild>
    </AppVersion>
${wps.join('\n')}
  </FlightPlan.FlightPlan>
</SimBase.Document>
`;
}

export async function savePln(p: RoutePlan, level: 'high' | 'low'): Promise<string> {
  await mkdir(PLN_DIR, { recursive: true });
  const file = join(PLN_DIR, `${p.dep.icao}${p.arr.icao}.pln`);
  await writeFile(file, buildPln(p, level), 'utf8');
  return file;
}
