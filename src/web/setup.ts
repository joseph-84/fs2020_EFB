import type { AircraftKind, RoutePlan } from '../shared/protocol';

// 기체별 입력 순서. 값은 ROUTE 탭의 FS2020 경로와 SimBrief OFP에서 채운다 (없으면 null → '—')
export interface SetupItem { label: string; hint: string; value: string | null }
export interface SetupStep { short: string; title: string; where: string; items: SetupItem[]; arrival?: boolean }

const I = (label: string, value: string | number | null | undefined, hint = ''): SetupItem =>
  ({ label, hint, value: value === null || value === undefined || value === '' ? null : String(value) });
const join = (...a: Array<string | number | null | undefined>) => (a.some((x) => x === null || x === undefined) ? null : a.join('/'));
const fl = (ft: number | null) => (ft === null ? null : ft >= 18000 ? `FL${String(Math.round(ft / 100)).padStart(3, '0')}` : String(ft));
const orNone = (v: string | null) => v || 'NONE';

// "SOT Z50 BULTI Y711 DOTOL" → Z50 → BULTI, Y711 → DOTOL (MCDU AIRWAYS 페이지)
function airwayPairs(route: string): Array<{ via: string; to: string }> {
  const t = route.trim().split(/\s+/).filter(Boolean);
  const out: Array<{ via: string; to: string }> = [];
  for (let i = 1; i + 1 < t.length; i += 2) out.push({ via: t[i], to: t[i + 1] });
  return out;
}

// MCDU 무게 입력 형식: 톤(또는 1000lb) 소수 1자리
export const tons = (v: number | null | undefined) => (v === null || v === undefined ? null : (v / 1000).toFixed(1));

function common(p: RoutePlan, simbriefUser: string) {
  const w = p.prep.weights, f = p.prep.fuel, u = p.prep.units;
  const mismatch = p.warnings.some((x) => x.includes('SimBrief 경로와'));
  const apprText = p.appr ? p.appr.label : p.arr.rwy ? `ILS ${p.arr.rwy}` : null;
  const ils = p.appr?.ils ? `${p.appr.ils}${p.appr.ilsFreq ? ` ${p.appr.ilsFreq}` : ''}` : null;
  const gal = (v: number | null | undefined, kgPerGal: number) =>
    v === null || v === undefined ? null : `${Math.round(v)} ${u} (약 ${Math.round((u === 'LB' ? v * 0.4536 : v) / kgPerGal)} gal)`;
  const weightBalance = (kgPerGal: number): SetupStep => ({
    short: '무게', title: 'MSFS 무게·연료', where: '월드맵 → 기체 → 무게 및 균형 (비행 중에는 상단 툴바)',
    items: [
      I('연료 (블록)', gal(f?.block, kgPerGal), '탱크를 나눠야 하면 날개 탱크부터'),
      I('승객', w?.pax),
      I('화물', w?.cargo === null || w?.cargo === undefined ? null : `${Math.round(w.cargo)} ${u}`),
      I('확인: 이륙중량', w?.tow === null || w?.tow === undefined ? null : `${Math.round(w.tow)} ${u}`, '최대 이륙중량 이하인지')
    ]
  });
  const loadPln: SetupStep = {
    short: 'PLN', title: '비행 계획 불러오기', where: '월드맵 → 위쪽 불러오기/저장 → 아래 파일',
    items: [
      I('.PLN 파일', p.plnPath, 'ROUTE에서 경로를 불러오면 게임 PC에 자동 저장'),
      I('출발 활주로 / SID', join(p.dep.rwy, p.sid ?? 'SID 없음')),
      I('STAR / 접근', join(p.star ?? 'STAR 없음', apprText ?? '—')),
      I('순항 고도', fl(p.crzAlt))
    ]
  };
  return { w, f, u, mismatch, apprText, ils, weightBalance, loadPln, simbriefUser };
}

function airbus(p: RoutePlan, fbw: boolean, simbriefUser: string): SetupStep[] {
  const c = common(p, simbriefUser);
  const { w, f, u } = c;
  const to = p.prep.takeoff, ldg = p.prep.landing, dep = p.prep.dep, arr = p.prep.arr;
  const sidExit = p.route.split(/\s+/)[0] || null;
  const steps: SetupStep[] = fbw
    ? [{
        short: 'flyPad', title: 'flyPad: 연료·탑재', where: '조종석 측면 태블릿 flyPad',
        items: [
          I('SimBrief 사용자명', simbriefUser || null, '설정 → 3rd Party에 한 번만'),
          I('Dispatch → OFP 불러오기', p.source === 'simbrief' ? 'IMPORT' : null, 'SimBrief로 불러온 경우'),
          I('Ground → Fuel 목표', f?.block === null || f?.block === undefined ? null : `${Math.round(f.block)} ${u}`, '불러오기 후 급유 시작'),
          I('Ground → Payload', w?.pax !== null && w?.pax !== undefined ? `${w.pax} / ${Math.round(w.cargo ?? 0)} ${u}` : null, '탑승 시작(Board)'),
          I('ZFW / ZFWCG 메모', w?.zfw ? `${tons(w.zfw)} / ${w.zfwcg ?? 'flyPad'}` : null, 'INIT B와 THS에 씀')
        ]
      }]
    : [c.weightBalance(3.04), c.loadPln];
  steps.push(
    {
      short: 'INIT A', title: 'MCDU INIT A', where: 'MCDU → INIT',
      items: [
        I('FROM/TO', join(p.dep.icao, p.arr.icao)),
        I('ALTN', p.altn),
        I('FLT NBR', p.prep.flightNo),
        I('COST INDEX', p.costIndex),
        I('CRZ FL/TEMP', fl(p.crzAlt)),
        ...(fbw ? [I('INIT REQUEST',
          p.source !== 'simbrief' ? '사용 안 함' : c.mismatch ? '누르지 않음' : '눌러도 됨',
          c.mismatch ? 'SimBrief 경로가 FS2020 경로와 달라 MCDU에 없는 지점이 생길 수 있음' : '')] : [])
      ]
    },
    {
      short: '출발', title: 'MCDU F-PLN: 출발', where: `F-PLN → ${p.dep.icao} 옆 왼쪽 LSK → DEPARTURE`,
      items: [I('RWY', p.dep.rwy), I('SID', p.sid ?? 'NO SID'), I('TRANS', orNone(p.sidTrans)), I('TMPY INSERT', 'INSERT', '선택 후 반드시 INSERT')]
    },
    {
      short: '항로', title: 'MCDU F-PLN: 항로', where: `F-PLN → ${sidExit ?? '마지막 SID 지점'} 옆 왼쪽 LSK → AIRWAYS`,
      items: [
        ...airwayPairs(p.route).map((a) => I('VIA / TO', a.via === 'DCT' ? `DIR ${a.to}` : `${a.via} → ${a.to}`)),
        I('DISCONTINUITY', 'CLR', '끊긴 곳은 CLR로 삭제')
      ]
    },
    {
      short: 'INIT B', title: 'MCDU INIT B / FUEL PRED', where: fbw ? 'INIT → 다음 페이지 (엔진 시동 후에는 FUEL PRED)' : 'INIT → 다음 페이지',
      items: [
        I('ZFW/ZFWCG', w?.zfw ? `${tons(w.zfw)}/${w.zfwcg ?? (fbw ? 'flyPad CG' : '25.0')}` : null, '무게/CG (예: 62.3/25.0)'),
        I('BLOCK', tons(f?.block))
      ]
    },
    {
      short: 'PERF', title: 'MCDU PERF TAKE OFF', where: 'MCDU → PERF',
      items: [
        I('V1 / VR / V2', to?.v1 ? `${to.v1}/${to.vr}/${to.v2}` : null, to?.src ?? ''),
        I('TRANS ALT', dep.transAlt),
        I('THR RED/ACC', `${dep.thrRed}/${dep.thrRed}`, fbw ? 'FBW는 보통 자동 입력' : '공항 표고 + 1500ft'),
        I('FLAPS/THS', `${to?.flaps ?? '1'}/${fbw ? 'flyPad 값' : 'UP0.0'}`, fbw ? 'THS는 flyPad 이륙 계산기 결과' : ''),
        I('FLEX TO TEMP', to?.flex ?? null, to?.flex ? '' : fbw ? 'flyPad → Performance → Takeoff' : 'TOGA 이륙이면 비워 둠')
      ]
    },
    {
      short: 'FCU', title: '이륙 전 FCU / 기타', where: '글레어실드 FCU, 페데스탈',
      items: [
        I('FCU 고도', p.prep.sidTopAlt, 'SID 고도 제한 참고, 관제 지시 우선'),
        I('BARO (QNH)', dep.qnh),
        I('AUTO BRK', 'MAX'),
        I('TCAS / XPDR', 'TA/RA 2000')
      ]
    },
    {
      short: '도착', title: '하강 전: 도착 준비', arrival: true,
      where: `F-PLN → ${p.arr.icao} 옆 왼쪽 LSK → ARRIVAL, 그다음 PERF → APPR`,
      items: [
        I('APPR / VIA', c.apprText ? `${c.apprText} / ${orNone(p.via)}` : null),
        I('STAR / TRANS', `${p.star ?? 'NO STAR'} / ${orNone(p.starTrans)}`),
        I('LS (확인)', c.ils, '보통 자동 입력'),
        I('QNH / TEMP / WIND', join(arr.qnh, arr.temp, arr.wind)),
        I('TRANS FL', arr.transLvl ? fl(arr.transLvl) : null, '차트 확인'),
        I('MINIMUM', `BARO ${arr.minimum}`, '표고 +200ft 근사. 접근 차트 확인'),
        I('LDG CONF / VAPP', `${ldg?.conf ?? 'FULL'} / ${ldg?.vapp ?? '—'}`, ldg?.src ?? ''),
        I('AUTO BRK', arr.rwyLength ? (arr.rwyLength >= 9800 ? 'LO' : 'MED') : null, '긴 활주로 LO, 짧거나 젖은 활주로 MED')
      ]
    }
  );
  return steps;
}

function cessna(p: RoutePlan, simbriefUser: string): SetupStep[] {
  const c = common(p, simbriefUser);
  const dep = p.prep.dep, arr = p.prep.arr;
  return [
    c.weightBalance(2.72),
    c.loadPln,
    {
      short: 'FPL', title: 'G1000: 비행 계획 확인', where: 'MFD → FPL 키',
      items: [
        I('출발 → 도착', join(p.dep.icao, p.arr.icao)),
        I('출발 절차', p.sid ? `RW${p.dep.rwy} ${p.sid}${p.sidTrans ? '.' + p.sidTrans : ''}` : '없음', 'PROC → Departure'),
        I('항로', p.route, '.PLN을 불러왔다면 확인만'),
        I('도착 절차', p.star ? `${p.star}${p.starTrans ? ' (' + p.starTrans + ')' : ''}` : '없음', 'PROC → Arrival'),
        I('순항 고도', fl(p.crzAlt))
      ]
    },
    {
      short: '이륙', title: '이륙 준비', where: 'PFD / 오토파일럿 패널',
      items: [
        I('BARO (QNH)', dep.qnh),
        I('출발 활주로', p.dep.rwy),
        I('VR', p.prep.takeoff?.vr ? `${p.prep.takeoff.vr} kt` : null, 'POH 참고값. 무게에 따라 다름'),
        I('초기 고도 (ALT SEL)', p.prep.sidTopAlt ?? fl(p.crzAlt), 'SID 차트 또는 관제 지시값')
      ]
    },
    {
      short: '접근', title: '하강 전: 접근 준비', where: 'PROC → Approach 선택 → Activate', arrival: true,
      items: [
        I('APPROACH / TRANS', c.apprText ? `${c.apprText} / ${orNone(p.via)}` : null),
        I('ILS 주파수 (확인)', c.ils),
        I('QNH / TEMP / WIND', join(arr.qnh, arr.temp, arr.wind)),
        I('MINIMUM', `BARO ${arr.minimum}`, '표고 +200ft 근사. 접근 차트 확인'),
        I('접근 속도', p.prep.landing?.vapp ? `${p.prep.landing.vapp} kt` : null, '플랩 FULL')
      ]
    }
  ];
}

export function setupSteps(p: RoutePlan, kind: AircraftKind | undefined, simbriefUser: string): { title: string; steps: SetupStep[] } {
  if (kind === 'cessna') return { title: 'Cessna 172 (G1000)', steps: cessna(p, simbriefUser) };
  if (kind === 'asobo-a320') return { title: '기본 A320neo', steps: airbus(p, false, simbriefUser) };
  return { title: 'FBW A32NX', steps: airbus(p, true, simbriefUser) };
}
