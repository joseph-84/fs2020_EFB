import type { AircraftKind, FlightPhase, McduStepState, SwitchKey, SwitchValues } from '../shared/protocol';

// 자동 체크에 쓰는 값: 서버가 보내는 스위치 + 비행 데이터 + EFB 안의 상태
export type LiveValues = SwitchValues & {
  mcdu?: Partial<Record<string, McduStepState>>; // MCDU 탭 자동 입력 단계별 상태
  ias?: number;
  onGround?: number;    // 1 = 지상
  fuelOk?: number;      // 탑재 연료가 계획 BLOCK ±100kg 안 (1/0)
  towOk?: number;       // TOW가 최대 이하 (1/0)
  v1?: number;
  vr?: number;
};

// 줄의 값(want)에 넣는 계획 값. "{block}"처럼 쓰면 바꿔 넣는다 (없으면 —)
export type PlanText = Partial<Record<'block' | 'load' | 'v1' | 'vr' | 'v2' | 'toFlaps' | 'flex' | 'thrRed' | 'depQnh' | 'arrQnh' | 'mda' | 'initb' | 'transAlt' | 'pln' | 'fcuAlt' | 'appr' | 'ils' | 'ldgAbrk', string>>;

export interface AutoCheck {
  // 지금 맞는지. 값이 없으면 null
  test: (v: LiveValues) => boolean | null;
  // 맞지 않을 때 보여 줄 현재 상태 (예: "OFF", "FLAPS 0")
  now: (v: LiveValues) => string;
}

export type Ac = 'fbw' | 'asobo';

export interface CheckItem {
  name: string;
  want: string;
  where?: string;
  // 기체별 자동 체크 (없는 기체는 직접 체크)
  auto?: Partial<Record<Ac, AutoCheck>>;
  // 이 기체에서만 보이는 줄
  only?: Ac;
  // 기본 A320에서는 동작이 없을 수 있어 흐리게 '생략 가능' (진행 숫자에서 빠짐)
  asoboSkip?: boolean;
}

export interface ChecklistGroup {
  name: string;   // 콕핏 위치 (OVERHEAD, PEDESTAL ...)
  ko: string;
  items: CheckItem[];
}

export type CardKind = 'fuel' | 'mcdu' | 'speeds';

export interface ChecklistDef {
  id: string;
  name: string;
  ko: string;
  // 이 단계가 감지되면 자동으로 고른다 (없으면 수동 선택만)
  phase?: FlightPhase;
  // 왼쪽 목록의 묶음 제목 (지상 준비, 시동 · 택시 …)
  section?: string;
  // 항목 위에 보여 줄 카드 (연료 계획, MCDU 상태, V속도)
  card?: CardKind;
  groups: ChecklistGroup[];
}

export interface ChecklistSet {
  id: string;
  title: string;
  lists: ChecklistDef[];
}

export function listItems(l: ChecklistDef): CheckItem[] {
  return l.groups.flatMap((g) => g.items);
}

// --- 자동 체크 조건 ---
type Key = SwitchKey | 'ias' | 'onGround' | 'fuelOk' | 'towOk';
const num = (v: LiveValues, k: Key): number | undefined => v[k as keyof LiveValues] as number | undefined;
const missing = (v: LiveValues, keys: Key[]) => keys.some((k) => num(v, k) === undefined);

// 모든 키가 켜짐(want=true) 또는 꺼짐
function sw(keys: Key[], want: boolean): AutoCheck {
  return {
    test: (v) => (missing(v, keys) ? null : keys.every((k) => (num(v, k)! > 0.5) === want)),
    now: (v) => {
      const n = keys.filter((k) => (num(v, k) ?? 0) > 0.5).length;
      return n === keys.length ? 'ON' : n === 0 ? 'OFF' : keys.length > 2 ? `${keys.length - n}개 OFF` : '1개 OFF';
    }
  };
}
const on = (...keys: Key[]) => sw(keys, true);
const off = (...keys: Key[]) => sw(keys, false);

// 여러 위치 스위치: 모든 키가 ok(값)이면 맞음. labels[값] = 화면 글자
function pos(keys: Key[], ok: (n: number) => boolean, labels: string[]): AutoCheck {
  return {
    test: (v) => (missing(v, keys) ? null : keys.every((k) => ok(Math.round(num(v, k)!)))),
    now: (v) => {
      const vals = [...new Set(keys.map((k) => labels[Math.round(num(v, k) ?? 0)] ?? String(num(v, k))))];
      return vals.join(' · ');
    }
  };
}
const STROBE = ['ON', 'AUTO', 'OFF'];
const LAND = ['ON', 'OFF', 'RETRACT'];
const NOSE = ['T.O', 'TAXI', 'OFF'];
const IR = ['OFF', 'NAV', 'ATT'];
const ENGMODE = ['CRANK', 'NORM', 'IGN'];
const ABRK = ['DISARM', 'LO', 'MED', 'MAX'];
const TCAS = ['STBY', 'TA', 'TA/RA'];

const both = (c: AutoCheck): Partial<Record<Ac, AutoCheck>> => ({ fbw: c, asobo: c });
const fa = (fbw: AutoCheck | null, asobo: AutoCheck | null): Partial<Record<Ac, AutoCheck>> => ({ ...(fbw ? { fbw } : {}), ...(asobo ? { asobo } : {}) });

const flapsLabel = (n: number) => (n <= 0 ? '0' : n >= 4 ? 'FULL' : String(Math.round(n)));
const flaps = (ok: (n: number) => boolean, air = false): AutoCheck => ({
  test: (v) => (v.flaps === undefined || (air && v.onGround === undefined) ? null : ok(v.flaps) && (!air || v.onGround! < 0.5)),
  now: (v) => `FLAPS ${flapsLabel(v.flaps ?? 0)}`
});
const gear = (down: boolean): AutoCheck => ({ test: (v) => (v.gearDown === undefined ? null : (v.gearDown > 0.5) === down), now: (v) => ((v.gearDown ?? 0) > 0.5 ? 'DOWN' : 'UP') });
const spoilers = (armed: boolean): AutoCheck => ({ test: (v) => (v.spoilerArm === undefined ? null : (v.spoilerArm > 0.5) === armed), now: (v) => ((v.spoilerArm ?? 0) > 0.5 ? 'ARM' : 'DISARM') });
const speedBrakeRet: AutoCheck = { test: (v) => (v.spoilerHandle === undefined ? null : v.spoilerHandle < 0.05), now: () => '펴짐' };
const engsOff: AutoCheck = { test: (v) => (v.eng1 === undefined || v.eng2 === undefined ? null : v.eng1 < 0.5 && v.eng2 < 0.5), now: () => '엔진 작동 중' };
const engOn = (k: 'eng1' | 'eng2'): AutoCheck => ({ test: (v) => (v[k] === undefined ? null : v[k]! > 0.5), now: () => 'OFF' });
const engMode = (n: number) => pos(['engMode'], (x) => x === n, ENGMODE);
const apuAvailStd: AutoCheck = { test: (v) => (v.apuRpm === undefined ? null : v.apuRpm > 0.95), now: (v) => `N ${Math.round((v.apuRpm ?? 0) * 100)}%` };
const irNav: AutoCheck = {
  test: (v) => (missing(v, ['fIr1', 'fIr2', 'fIr3']) ? null : [v.fIr1, v.fIr2, v.fIr3].every((x) => Math.round(x!) === 1)),
  now: (v) => pos(['fIr1', 'fIr2', 'fIr3'], () => true, IR).now(v)
};
const aligned: AutoCheck = {
  test: (v) => (v.fAlignSec === undefined || v.fIr1 === undefined ? null : Math.round(v.fIr1) === 1 && v.fAlignSec <= 0),
  now: (v) => ((v.fAlignSec ?? 0) > 0 ? `남은 ${Math.ceil((v.fAlignSec ?? 0) / 60)}분` : 'OFF')
};
const fbwAp: AutoCheck = { test: (v) => (v.fAp1 === undefined ? null : (v.fAp1 ?? 0) > 0.5 || (v.fAp2 ?? 0) > 0.5), now: () => 'OFF' };
// MCDU 탭 자동 입력 단계 (끝났거나 건너뛰었으면 맞음)
const mcdu = (...ids: string[]): AutoCheck => ({
  test: (v) => {
    const st = ids.map((id) => v.mcdu?.[id]).filter((x) => x !== undefined);
    return st.length === 0 ? null : st.every((x) => x === 'done' || x === 'skip');
  },
  now: (v) => (ids.some((id) => v.mcdu?.[id] === 'error') ? '오류' : '미완료')
});
const flag = (k: 'fuelOk' | 'towOk', bad: string): AutoCheck => ({ test: (v) => (v[k] === undefined ? null : v[k]! > 0.5), now: () => bad });
// 이륙 활주 속도 (지상에서 이 속도를 넘으면 맞음, 공중이면 지난 것)
const speedAt = (get: (v: LiveValues) => number | undefined): AutoCheck => ({
  test: (v) => { const s = get(v); return s === undefined || v.ias === undefined ? null : v.ias >= s || v.onGround === 0; },
  now: (v) => `${Math.round(v.ias ?? 0)} kt`
});
const airborne = (c: AutoCheck): AutoCheck => ({ test: (v) => { const r = c.test(v); return r === null || v.onGround === undefined ? r : r && v.onGround < 0.5; }, now: c.now });

const OVH = 'OVERHEAD', PED = 'PEDESTAL', GLR = 'GLARESHIELD', MAIN = 'MAIN PANEL', MCDU = 'MCDU', ETC = 'ETC';
const g = (name: string, ko: string, items: CheckItem[]): ChecklistGroup => ({ name, ko, items });
const i = (name: string, want: string, where = '', auto?: Partial<Record<Ac, AutoCheck>>, extra: Partial<CheckItem> = {}): CheckItem => ({ name, want, where, auto, ...extra });
const FBW_ONLY = { only: 'fbw' as const };
const ASOBO_ONLY = { only: 'asobo' as const };
const SKIP = { asoboSkip: true };

const S_GROUND = '지상 준비', S_START = '시동 · 택시', S_FLY = '이륙 · 비행', S_LAND = '접근 · 착륙', S_ARR = '도착';

// 에어버스 노멀 절차(FCOM · FBW 초보 가이드 흐름)를 시뮬레이터용으로 정리했다. 스위치 하나를 한 줄로.
// FBW A32NX와 기본 A320neo가 같은 흐름을 쓰고, 기체마다 다른 줄은 only / asoboSkip으로 나눈다.
// 시안 승인 2026-12-19: https://claude.ai/artifact/RyGHQScJt7wryDPkDNdPVF
const A320: ChecklistSet = {
  id: 'a320-v3',
  title: 'A320 FLOWS',
  lists: [
    { id: 'power', name: 'POWER UP', ko: '전원 넣기', phase: 'preflight', section: S_GROUND, groups: [
      g(ETC, '지상 장비', [
        i('GPU · 쵸크', '연결', 'flyPad → Ground → Services → Ground Power Unit · Wheel Chocks', undefined, FBW_ONLY),
        i('지상 전원', '연결', 'ATC 창 → 지상 서비스 (없으면 APU만)', undefined, ASOBO_ONLY),
        i('비행 계획 (.PLN)', '월드맵에서 불러옴', '비행 시작 전 · {pln}', undefined, ASOBO_ONLY)
      ]),
      g(OVH, 'ELEC', [
        i('BAT 1 · BAT 2', '전압 확인 → AUTO', 'ELEC 화면 25.5 V 이상', fa(on('fBat1', 'fBat2'), on('bat1', 'bat2'))),
        i('EXT PWR', 'ON', 'AVAIL 초록 불이 켜지면', fa(on('fExtPwr'), on('extPwr')))
      ]),
      g(OVH, 'APU', [
        i('APU MASTER SW', 'ON', '', fa(on('fApuMaster'), on('apuMaster'))),
        i('APU START', 'ON → AVAIL', '약 1분 · ECAM APU 화면', fa({ ...on('fApuAvail'), now: () => '아직' }, apuAvailStd))
      ]),
      g(OVH, '조명', [i('DOME · INTEG LT', '필요하면 ON')])
    ] },
    { id: 'ovhd', name: 'OVERHEAD SCAN', ko: '오버헤드 · 왼쪽 위 → 오른쪽 아래', phase: 'preflight', section: S_GROUND, groups: [
      g(OVH, 'ADIRS', [
        i('IR 1 · 2 · 3', 'NAV', '정렬 시작 · 길면 flyPad Quick Controls → Align ADIRS', fa(irNav, null)),
        i('ADIRS 정렬', '끝남', '오래 걸리면 다음 단계를 먼저 해도 돼요', fa(aligned, null), FBW_ONLY),
        i('ON BAT 불', '꺼짐 확인', '', undefined, SKIP)
      ]),
      g(OVH, 'OXYGEN', [i('CREW SUPPLY', 'ON', '', undefined, SKIP)]),
      g(OVH, 'EXT LT', [
        i('STROBE', 'AUTO', '', fa(pos(['fStrobe'], (x) => x === 1, STROBE), null)),
        i('BEACON', 'OFF', '', both(off('beacon'))),
        i('WING', 'OFF', ''),
        i('NAV & LOGO', 'ON', '', both(on('nav', 'logo'))),
        i('RWY TURN OFF', 'OFF', '', fa(off('fRwyTurn'), null)),
        i('LAND L · R', 'RETRACT', '', fa(pos(['fLandL', 'fLandR'], (x) => x === 2, LAND), off('landing'))),
        i('NOSE', 'OFF', '', fa(pos(['fNose'], (x) => x === 2, NOSE), off('taxi')))
      ]),
      g(OVH, 'SIGNS', [
        i('SEAT BELTS', 'ON', '', both(on('seatbelt'))),
        i('NO SMOKING', 'AUTO', ''),
        i('EMER EXIT LT', 'ARM', '', undefined, SKIP)
      ]),
      g(OVH, 'ANTI ICE', [
        i('WING · ENG 1 · ENG 2', 'OFF', ''),
        i('PROBE / WINDOW HEAT', 'AUTO', '', undefined, SKIP)
      ]),
      g(OVH, 'CABIN PRESS', [i('MODE SEL · LDG ELEV', 'AUTO', '', undefined, SKIP)]),
      g(OVH, 'AIR COND', [
        i('PACK 1 · PACK 2', 'ON', '', fa(on('fPack1', 'fPack2'), null)),
        i('HOT AIR', 'ON', '', undefined, SKIP),
        i('ENG BLEED 1 · 2', 'ON', '', fa(on('fEngBleed1', 'fEngBleed2'), null)),
        i('X BLEED', 'AUTO', '', undefined, SKIP),
        i('APU BLEED', 'ON', 'APU AVAIL 후', fa(on('fApuBleed'), on('apuBleed')))
      ]),
      g(OVH, 'ELEC', [i('GEN 1 · 2 · GALY & CAB', 'ON · AUTO', 'FAULT 불 없음', undefined, SKIP)]),
      g(OVH, 'FUEL', [
        i('L TK PUMP 1 · 2', 'ON', '', fa(on('fPumpL1', 'fPumpL2'), null)),
        i('CTR TK PUMP 1 · 2', 'ON', '', fa(on('fPumpC1', 'fPumpC2'), null)),
        i('R TK PUMP 1 · 2', 'ON', '', fa(on('fPumpR1', 'fPumpR2'), null)),
        i('MODE SEL', 'AUTO', '', undefined, SKIP),
        i('X FEED', 'OFF', '')
      ]),
      g(OVH, 'HYD', [
        i('ENG 1 · ENG 2 PUMP', 'ON', 'FAULT 불은 시동 전 정상', fa(on('fHydEng1', 'fHydEng2'), null), SKIP),
        i('ELEC PUMP · PTU', 'AUTO', '', fa(on('fHydElec', 'fPtu'), null), SKIP)
      ]),
      g(OVH, 'ENG', [i('MAN START 1 · 2', 'OFF', '', undefined, SKIP)])
    ] },
    { id: 'fuel', name: 'FUEL & LOAD', ko: '연료 · 무게', phase: 'preflight', section: S_GROUND, card: 'fuel', groups: [
      g(ETC, 'flyPad', [
        i('SimBrief OFP', 'IMPORT', 'flyPad → Dashboard → Import SimBrief Data · SimBrief를 쓰면', undefined, FBW_ONLY),
        i('연료 넣기', 'BLOCK {block}', 'flyPad → Ground → Fuel → 목표량 → ▶', undefined, FBW_ONLY),
        i('승객 · 화물', '{load}', 'flyPad → Ground → Payload → 승객 · 화물 → 탑승 버튼', undefined, FBW_ONLY)
      ]),
      g(ETC, '툴바', [
        i('연료 넣기', 'BLOCK {block}', '툴바 → 무게 및 균형', undefined, ASOBO_ONLY),
        i('승객 · 화물', '{load}', '툴바 → 무게 및 균형', undefined, ASOBO_ONLY)
      ]),
      g(ETC, '확인', [
        i('탑재 연료', '계획과 맞음', '위 IN SIM · ±100 kg', both(flag('fuelOk', '안 맞음'))),
        i('TOW', '최대 이하', '', both(flag('towOk', '초과')))
      ])
    ] },
    { id: 'fms', name: 'FMS PREP', ko: 'MCDU 입력', phase: 'preflight', section: S_GROUND, card: 'mcdu', groups: [
      g(MCDU, 'MCDU 탭에서 자동 입력 또는 직접', [
        i('INIT A', 'FROM/TO · CI · CRZ FL', '', both(mcdu('init'))),
        i('F-PLN', 'SID · 항로 · 불연속 없음', 'STAR는 하강 전에 넣어도 돼요', both(mcdu('dep', 'route'))),
        i('RAD NAV', '출발 ILS · VOR', ''),
        i('INIT B', '{initb}', '엔진 시동 전에만 입력됨', both(mcdu('initb')), FBW_ONLY),
        i('PERF TAKE OFF', 'V1 {v1} · VR {vr} · V2 {v2}', 'FLAPS {toFlaps} · FLEX {flex}', both(mcdu('perf'))),
        i('PERF CLB · CRZ', '확인', '')
      ])
    ] },
    { id: 'cockpit', name: 'COCKPIT PREP', ko: '계기 · 페데스탈', phase: 'preflight', section: S_GROUND, groups: [
      g(GLR, 'FCU · EFIS', [
        i('BARO', 'QNH {depQnh}', '출발 공항 QNH'),
        i('FD', 'ON', '양쪽'),
        i('ND', 'ARC · 10 NM', ''),
        i('FCU ALT', '첫 허가 고도', 'SID 제한 {fcuAlt} · 관제 지시 우선')
      ]),
      g(MAIN, '메인 패널', [
        i('AUTO BRK', 'MAX', '', fa(pos(['fAutoBrk'], (x) => x === 3, ABRK), null)),
        i('A/SKID & N/W STRG', 'ON', '', undefined, SKIP),
        i('ECAM', '경고 없음', 'STATUS 확인')
      ]),
      g(PED, '페데스탈', [
        i('ENG MASTER 1 · 2', 'OFF', '', both(engsOff)),
        i('ENG MODE SEL', 'NORM', '', both(engMode(1))),
        i('PARKING BRAKE', 'ON', '', fa(on('fParkBrake'), on('parkBrake'))),
        i('SPEED BRAKE', 'RET', '', both(speedBrakeRet)),
        i('FLAPS', '0', '', both(flaps((n) => n === 0))),
        i('RUDDER TRIM', '0', ''),
        i('XPDR · TCAS', 'STBY', '코드는 허가 받은 뒤', fa(pos(['fTcas'], (x) => x === 0, TCAS), null)),
        i('WX RADAR', 'OFF', '', undefined, SKIP)
      ])
    ] },
    { id: 'before-start', name: 'BEFORE START', ko: '시동 전 · 푸시백', phase: 'preflight', section: S_GROUND, groups: [
      g(ETC, '허가 · 지상', [
        i('출발 허가', 'RECEIVED', 'SID · 고도 · 스쿽 코드'),
        i('문 · GPU · 쵸크', '닫기 · 분리 · 제거', 'flyPad → Ground → Services', undefined, FBW_ONLY),
        i('문 · 지상 전원', '닫기 · 분리', 'ATC 창 → 지상 서비스', undefined, ASOBO_ONLY)
      ]),
      g(OVH, '오버헤드', [
        i('APU BLEED', 'ON', '', fa(on('fApuBleed'), on('apuBleed'))),
        i('EXT PWR', 'OFF', 'APU 전원으로', fa(off('fExtPwr'), off('extPwr'))),
        i('BEACON', 'ON', '', both(on('beacon')))
      ]),
      g(PED, '페데스탈', [
        i('THRUST LEVERS', 'IDLE', ''),
        i('XPDR CODE', 'SET', ''),
        i('PARKING BRAKE', 'ON · 푸시백이면 OFF', '')
      ]),
      g(ETC, '푸시백', [i('푸시백', '필요하면 시작', 'FBW: flyPad → Ground → Pushback · 기본: ATC 창')])
    ] },
    { id: 'eng-start', name: 'ENGINE START', ko: '엔진 시동', phase: 'preflight', section: S_START, groups: [
      g(PED, '페데스탈', [
        i('ENG MODE SEL', 'IGN / START', 'ECAM에 ENG 화면', both(engMode(2))),
        i('ENG 2 MASTER', 'ON', 'N2 → 연료 → EGT · AVAIL까지 약 1분', both(engOn('eng2'))),
        i('ENG 1 MASTER', 'ON', 'ENG 2 AVAIL 후', both(engOn('eng1'))),
        i('ENG MODE SEL', 'NORM', '두 엔진 AVAIL 후', both({ ...engMode(1), test: (v) => (v.eng1 === undefined || v.engMode === undefined ? null : v.eng1 > 0.5 && v.eng2! > 0.5 && Math.round(v.engMode) === 1) }))
      ]),
      g(MAIN, 'ECAM', [i('N1 · EGT', '안정 · 경고 없음', 'N1 약 19%')])
    ] },
    { id: 'after-start', name: 'AFTER START', ko: '시동 후', phase: 'preflight', section: S_START, groups: [
      g(OVH, '오버헤드', [
        i('APU BLEED', 'OFF', '', fa(off('fApuBleed'), off('apuBleed'))),
        i('APU MASTER SW', 'OFF', '', fa(off('fApuMaster'), off('apuMaster'))),
        i('ENG ANTI ICE', '필요하면 ON', '외기 10°C 이하 · 습기')
      ]),
      g(PED, '페데스탈', [
        i('GND SPOILERS', 'ARM', '', both(spoilers(true))),
        i('FLAPS', '{toFlaps}', 'PERF 값', both(flaps((n) => n >= 1 && n <= 3))),
        i('PITCH TRIM', 'THS 값', 'FBW: 트림 휠 · 기본 기체는 자동'),
        i('RUDDER TRIM', '0', '')
      ]),
      g(MAIN, 'ECAM', [
        i('FLIGHT CONTROLS', 'CHECK', '사이드스틱 4방향 끝까지 · 러더 · F/CTL 화면'),
        i('DOOR 화면', '모두 닫힘', ''),
        i('STATUS', '확인', '')
      ])
    ] },
    { id: 'taxi', name: 'TAXI', ko: '택시', phase: 'taxi', section: S_START, groups: [
      g(ETC, '허가', [i('택시 허가', 'RECEIVED', '')]),
      g(OVH, 'EXT LT', [
        i('NOSE', 'TAXI', '', fa(pos(['fNose'], (x) => x === 1, NOSE), on('taxi'))),
        i('RWY TURN OFF', 'ON', '', fa(on('fRwyTurn'), null))
      ]),
      g(PED, '페데스탈', [i('PARKING BRAKE', 'OFF', '', fa(off('fParkBrake'), off('parkBrake')))]),
      g(MAIN, '메인 패널', [
        i('BRAKES', 'CHECK', '출발 직후 살짝'),
        i('AUTO BRK', 'MAX', '', fa(pos(['fAutoBrk'], (x) => x === 3, ABRK), null)),
        i('T.O CONFIG 버튼', 'NORMAL', 'ECAM 패널 · 경고 나오면 그 항목 고치기'),
        i('ECAM MEMO', 'T.O NO BLUE', '')
      ])
    ] },
    { id: 'before-to', name: 'BEFORE TAKEOFF', ko: '활주로 진입', phase: 'taxi', section: S_START, groups: [
      g(ETC, '허가', [
        i('이륙 허가', 'RECEIVED', ''),
        i('활주로', '확인', 'PFD · ND 활주로 번호')
      ]),
      g(OVH, 'EXT LT', [
        i('STROBE', 'ON', '', fa(pos(['fStrobe'], (x) => x === 0, STROBE), on('strobe'))),
        i('LAND L · R', 'ON', '', fa(pos(['fLandL', 'fLandR'], (x) => x === 0, LAND), on('landing'))),
        i('NOSE', 'T.O', '', fa(pos(['fNose'], (x) => x === 0, NOSE), null)),
        i('PACKS', '보통 ON', '')
      ]),
      g(PED, '페데스탈', [
        i('XPDR · TCAS', 'ON · TA/RA', '', fa(pos(['fTcas'], (x) => x === 2, TCAS), null)),
        i('WX RADAR', 'ON', '', undefined, SKIP)
      ])
    ] },
    { id: 'takeoff', name: 'TAKEOFF', ko: '이륙 조작 · 순서대로', phase: 'takeoff', section: S_FLY, card: 'speeds', groups: [
      g(PED, '이륙 활주', [
        i('THRUST LEVERS', '50% N1 → 안정', '두 엔진이 같은지'),
        i('THRUST LEVERS', 'FLX/MCT', 'FLEX 없으면 TOGA'),
        i('FMA', 'MAN FLX · SRS · RWY', 'A/THR 파란 글씨'),
        i('100 kt', 'CHECK', '속도계 · 엔진 계기', both(speedAt(() => 100))),
        i('V1', '{v1}', '여기부터는 이륙 계속', both(speedAt((v) => v.v1))),
        i('VR → 회전', '{vr} · 피치 약 15°', '사이드스틱 천천히 (초당 3°)', both(speedAt((v) => v.vr)))
      ]),
      g(ETC, '이륙 직후', [
        i('양의 상승률 → GEAR', 'UP', '', both(gear(false))),
        i('AP 1', 'ON', '100 ft 이상', fa(fbwAp, on('apMaster'))),
        i('LVR CLB 깜빡임', '레버 CL', 'THR RED {thrRed}'),
        i('F 속도 → FLAPS', '1', 'PFD 속도띠의 F'),
        i('S 속도 → FLAPS', '0', 'PFD 속도띠의 S', both(flaps((n) => n === 0, true))),
        i('GND SPOILERS', 'DISARM', '', both(airborne(spoilers(false))))
      ])
    ] },
    { id: 'climb', name: 'AFTER TAKEOFF', ko: '상승', phase: 'climb', section: S_FLY, groups: [
      g(OVH, '오버헤드', [
        i('NOSE · RWY TURN OFF', 'OFF', '', fa({ test: (v) => (v.fNose === undefined || v.fRwyTurn === undefined ? null : Math.round(v.fNose) === 2 && v.fRwyTurn < 0.5), now: () => 'ON' }, off('taxi'))),
        i('LAND L · R', 'OFF', 'FL100 통과', fa(pos(['fLandL', 'fLandR'], (x) => x !== 0, LAND), off('landing'))),
        i('SEAT BELTS', '필요하면 OFF', '')
      ]),
      g(GLR, 'EFIS', [i('BARO', 'STD', '전이고도 {transAlt}')]),
      g(MAIN, 'ECAM', [i('ECAM MEMO · STATUS', '확인', '')])
    ] },
    { id: 'cruise', name: 'CRUISE · DESCENT PREP', ko: '순항 · 하강 준비', phase: 'cruise', section: S_FLY, groups: [
      g(MCDU, 'MCDU', [
        i('FUEL PRED', '계획과 비교', ''),
        i('도착 입력', 'STAR · {appr}', 'MCDU 탭 · PERF APPR QNH {arrQnh} · MDA {mda}', both(mcdu('arr')))
      ]),
      g(ETC, '준비', [
        i('도착 ATIS', '듣기', ''),
        i('접근 브리핑', '확인', '')
      ]),
      g(GLR, 'FCU', [i('T/D에서 FCU ALT', '내리고 누르기', 'MANAGED DES')])
    ] },
    { id: 'approach', name: 'APPROACH', ko: '접근', phase: 'descent', section: S_LAND, groups: [
      g(GLR, 'FCU · EFIS', [
        i('BARO', 'QNH {arrQnh}', '전이레벨에서'),
        i('MINIMUM', '{mda}', 'MCDU PERF APPR의 MDA(BARO) · DH(RADIO)'),
        i('LS', 'ON', 'ILS 접근이면 · {ils}'),
        i('APPR', '누르기', 'LOC · G/S 파랑 → 초록')
      ]),
      g(OVH, '오버헤드', [
        i('SEAT BELTS', 'ON', '', both(on('seatbelt'))),
        i('LAND L · R', 'ON', 'FL100 이하', fa(pos(['fLandL', 'fLandR'], (x) => x === 0, LAND), on('landing')))
      ]),
      g(MAIN, '메인 패널', [
        i('AUTO BRK', '{ldgAbrk}', '긴 활주로 LO · 짧거나 젖으면 MED', fa(pos(['fAutoBrk'], (x) => x === 1 || x === 2, ABRK), null)),
        i('APPR 단계', 'ACTIVATE', 'MCDU PERF · 감속점 전이면 직접')
      ])
    ] },
    { id: 'landing', name: 'LANDING', ko: '착륙 구성 · 순서대로', phase: 'approach', section: S_LAND, groups: [
      g(PED, '감속하며', [
        i('녹색 점 → FLAPS', '1', '', both(flaps((n) => n >= 1, true))),
        i('S 속도 → FLAPS', '2', '', both(flaps((n) => n >= 2, true))),
        i('LDG GEAR', 'DOWN', '', both(gear(true))),
        i('FLAPS', '3', '', both(flaps((n) => n >= 3, true))),
        i('F 속도 → FLAPS', 'FULL', 'CONF 3 착륙이면 3', both(flaps((n) => n >= 4, true))),
        i('GND SPOILERS', 'ARM', '', both(spoilers(true)))
      ]),
      g(ETC, '확인', [
        i('ECAM MEMO', 'LDG NO BLUE', ''),
        i('착륙 허가', 'RECEIVED', ''),
        i('AP', 'OFF', 'MDA · DH 전 · 수동 착륙이면')
      ])
    ] },
    { id: 'after-landing', name: 'AFTER LANDING', ko: '착륙 후', phase: 'landed', section: S_ARR, groups: [
      g(PED, '페데스탈', [
        i('GND SPOILERS', 'DISARM', '', both(spoilers(false))),
        i('FLAPS', '0', '', both(flaps((n) => n === 0))),
        i('XPDR · TCAS', 'STBY', '', fa(pos(['fTcas'], (x) => x === 0, TCAS), null)),
        i('WX RADAR', 'OFF', '', undefined, SKIP)
      ]),
      g(OVH, '오버헤드', [
        i('STROBE', 'AUTO', '', fa(pos(['fStrobe'], (x) => x !== 0, STROBE), off('strobe'))),
        i('LAND L · R', 'RETRACT', '', fa(pos(['fLandL', 'fLandR'], (x) => x === 2, LAND), off('landing'))),
        i('NOSE', 'TAXI', '', fa(pos(['fNose'], (x) => x === 1, NOSE), on('taxi'))),
        i('APU', 'START', '', fa(on('fApuMaster'), on('apuMaster')))
      ])
    ] },
    { id: 'parking', name: 'PARKING', ko: '주기', phase: 'landed', section: S_ARR, groups: [
      g(PED, '페데스탈', [
        i('PARKING BRAKE', 'ON', '', fa(on('fParkBrake'), on('parkBrake'))),
        i('ENG MASTER 1 · 2', 'OFF', 'APU 전원 확인 후', both(engsOff))
      ]),
      g(OVH, '오버헤드', [
        i('APU BLEED', 'ON', '', fa(on('fApuBleed'), on('apuBleed'))),
        i('BEACON', 'OFF', '', both(off('beacon'))),
        i('SEAT BELTS', 'OFF', '', both(off('seatbelt'))),
        i('NOSE', 'OFF', '', fa(pos(['fNose'], (x) => x === 2, NOSE), off('taxi'))),
        i('FUEL PUMPS', 'OFF', '6개', fa(off('fPumpL1', 'fPumpL2', 'fPumpC1', 'fPumpC2', 'fPumpR1', 'fPumpR2'), null))
      ]),
      g(ETC, '지상', [i('GPU · 쵸크 · 문', '연결 · 열기', 'flyPad → Ground → Services', undefined, FBW_ONLY)])
    ] },
    { id: 'securing', name: 'SECURING', ko: '정리 · 전원 끄기', phase: 'landed', section: S_ARR, groups: [
      g(OVH, '오버헤드', [
        i('IR 1 · 2 · 3', 'OFF', '', fa(pos(['fIr1', 'fIr2', 'fIr3'], (x) => x === 0, IR), null)),
        i('CREW SUPPLY', 'OFF', '', undefined, SKIP),
        i('APU BLEED · APU MASTER', 'OFF', '', fa(off('fApuBleed', 'fApuMaster'), off('apuBleed', 'apuMaster'))),
        i('EMER EXIT LT · NO SMOKING', 'OFF', ''),
        i('NAV & LOGO', 'OFF', '', both(off('nav', 'logo'))),
        i('EXT PWR', 'OFF', '', fa(off('fExtPwr'), off('extPwr'))),
        i('BAT 1 · BAT 2', 'OFF', '마지막에', fa(off('fBat1', 'fBat2'), off('bat1', 'bat2')))
      ])
    ] }
  ]
};

// 시뮬레이션용으로 줄인 Cessna 172 체크리스트 (152도 같이 쓴다)
const C172: ChecklistSet = {
  id: 'c172-v2',
  title: 'CESSNA 172',
  lists: [
    { id: 'before-start', name: 'BEFORE START', phase: 'preflight', ko: '', groups: [g('', '', [
      i('FLIGHT PLAN (.PLN)', '월드맵에서 불러옴', '비행 시작 전'),
      i('PREFLIGHT INSPECTION', 'COMPLETE'),
      i('SEATS / BELTS', 'ADJUSTED, LOCKED'),
      i('FUEL SELECTOR', 'BOTH'),
      i('CIRCUIT BREAKERS', 'CHECK IN'),
      i('AVIONICS', 'OFF'),
      i('BRAKES', 'TEST & SET')
    ]) ] },
    { id: 'engine-start', name: 'ENGINE START', phase: 'preflight', ko: '', groups: [g('', '', [
      i('MIXTURE', 'RICH'),
      i('THROTTLE', 'OPEN 1/4 INCH'),
      i('MASTER', 'ON'),
      i('BEACON', 'ON'),
      i('PROPELLER AREA', 'CLEAR'),
      i('IGNITION', 'START'),
      i('OIL PRESSURE', 'CHECK'),
      i('AVIONICS', 'ON')
    ]) ] },
    { id: 'before-takeoff', name: 'BEFORE TAKEOFF', phase: 'taxi', ko: '', groups: [g('', '', [
      i('PARKING BRAKE', 'SET'),
      i('FLIGHT CONTROLS', 'FREE & CORRECT'),
      i('FLIGHT INSTRUMENTS', 'SET'),
      i('FUEL QUANTITY', 'CHECK'),
      i('ELEVATOR TRIM', 'TAKEOFF'),
      i('RUN-UP 1800 RPM', 'MAGS, CARB HEAT CHECK'),
      i('FLAPS', '0–10°'),
      i('TRANSPONDER', 'ALT'),
      i('LIGHTS', 'ON')
    ]) ] },
    { id: 'climb', name: 'TAKEOFF / CLIMB', phase: 'climb', ko: '', groups: [g('', '', [
      i('FLAPS', 'UP'),
      i('AIRSPEED', '75–85 KIAS'),
      i('MIXTURE', 'AS RQRD'),
      i('LIGHTS', 'AS RQRD')
    ]) ] },
    { id: 'cruise', name: 'CRUISE', phase: 'cruise', ko: '', groups: [g('', '', [
      i('POWER', '2100–2700 RPM'),
      i('ELEVATOR TRIM', 'ADJUST'),
      i('MIXTURE', 'LEAN')
    ]) ] },
    { id: 'descent', name: 'DESCENT', phase: 'descent', ko: '', groups: [g('', '', [
      i('ATIS / ALTIMETER', 'SET'),
      i('MIXTURE', 'ENRICHEN'),
      i('CARB HEAT', 'AS RQRD')
    ]) ] },
    { id: 'before-landing', name: 'BEFORE LANDING', phase: 'approach', ko: '', groups: [g('', '', [
      i('SEATS / BELTS', 'SECURE'),
      i('FUEL SELECTOR', 'BOTH'),
      i('MIXTURE', 'RICH'),
      i('CARB HEAT', 'ON'),
      i('LANDING LIGHT', 'ON'),
      i('FLAPS', 'AS RQRD'),
      i('AIRSPEED', '60–70 KIAS')
    ]) ] },
    { id: 'after-landing', name: 'AFTER LANDING', phase: 'landed', ko: '', groups: [g('', '', [
      i('FLAPS', 'UP'),
      i('CARB HEAT', 'COLD'),
      i('TRANSPONDER', 'STBY'),
      i('LIGHTS', 'AS RQRD')
    ]) ] },
    { id: 'securing', name: 'SECURING', phase: 'landed', ko: '', groups: [g('', '', [
      i('PARKING BRAKE', 'SET'),
      i('AVIONICS', 'OFF'),
      i('MIXTURE', 'IDLE CUTOFF'),
      i('IGNITION', 'OFF'),
      i('MASTER', 'OFF')
    ]) ] }
  ]
};

export function checklistFor(kind: AircraftKind | undefined): ChecklistSet {
  return kind === 'cessna' ? C172 : A320;
}
