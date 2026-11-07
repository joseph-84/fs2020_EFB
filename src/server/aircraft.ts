import type { AircraftInfo, AircraftKind } from '../shared/protocol.js';

// SimVar TITLE 문자열로 기체 종류를 판별한다.
// 기체별 변수 차이(FBW L:Var 등)는 이 kind를 기준으로 어댑터에서 처리한다.
export function classifyAircraft(title: string): AircraftInfo {
  const t = title.toLowerCase();
  let kind: AircraftKind = 'unknown';
  if (t.includes('a32nx') || t.includes('flybywire') || /\bfbw\b/.test(t)) kind = 'fbw-a32nx';
  else if (t.includes('a320')) kind = 'asobo-a320';
  else if (t.includes('cessna') || t.includes('152') || t.includes('172')) kind = 'cessna';
  return { title, kind };
}
