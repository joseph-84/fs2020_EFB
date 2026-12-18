import type { AircraftKind, FlightPhase, SwitchKey, SwitchValues } from '../shared/protocol';

// 자동 체크에 쓰는 값: 서버가 보내는 스위치 + EFB 안의 상태 (MCDU 자동 입력 완료)
export type LiveValues = SwitchValues & { mcduDone?: number };

export interface AutoCheck {
  // 지금 맞는지. 값이 없으면 null
  test: (v: LiveValues) => boolean | null;
  // 맞지 않을 때 보여 줄 현재 상태 (예: "OFF", "FLAPS 0")
  now: (v: LiveValues) => string;
  // FBW A32NX에서도 표준 변수로 맞게 읽히는지 (아니면 FBW에서는 직접 체크)
  fbw?: boolean;
}

export interface CheckItem {
  name: string;
  want: string;
  where?: string;
  auto?: AutoCheck;
}

export interface ChecklistGroup {
  name: string;   // 콕핏 위치 (OVERHEAD, PEDESTAL ...)
  ko: string;
  items: CheckItem[];
}

export interface ChecklistDef {
  id: string;
  name: string;
  ko: string;
  // 이 단계가 감지되면 자동으로 고른다 (없으면 수동 선택만)
  phase?: FlightPhase;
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
const val = (v: LiveValues, k: SwitchKey | 'mcduDone'): number | undefined => v[k];
function all(keys: Array<SwitchKey | 'mcduDone'>, want: boolean, fbw = false): AutoCheck {
  return {
    test: (v) => {
      const xs = keys.map((k) => val(v, k));
      if (xs.some((x) => x === undefined)) return null;
      return xs.every((x) => (x! > 0.5) === want);
    },
    now: (v) => (keys.every((k) => (val(v, k) ?? 0) > 0.5) ? 'ON' : keys.some((k) => (val(v, k) ?? 0) > 0.5) ? '일부 ON' : 'OFF'),
    fbw
  };
}
const on = (...keys: SwitchKey[]) => all(keys, true);
const off = (...keys: SwitchKey[]) => all(keys, false);
const engOn = (k: 'eng1' | 'eng2'): AutoCheck => ({ ...all([k], true, true), now: (v) => ((v[k] ?? 0) > 0.5 ? 'ON' : 'OFF') });
const engsOff: AutoCheck = { ...all(['eng1', 'eng2'], false, true), now: (v) => ((v.eng1 ?? 0) > 0.5 || (v.eng2 ?? 0) > 0.5 ? '엔진 작동 중' : 'OFF') };
const gear = (down: boolean): AutoCheck => ({ test: (v) => (v.gearDown === undefined ? null : (v.gearDown > 0.5) === down), now: (v) => ((v.gearDown ?? 0) > 0.5 ? 'DOWN' : 'UP'), fbw: true });
const spoilers = (armed: boolean): AutoCheck => ({ test: (v) => (v.spoilerArm === undefined ? null : (v.spoilerArm > 0.5) === armed), now: (v) => ((v.spoilerArm ?? 0) > 0.5 ? 'ARMED' : 'DISARM'), fbw: true });
const flapsLabel = (n: number) => (n <= 0 ? 'UP' : n >= 4 ? 'FULL' : String(Math.round(n)));
const flaps = (ok: (n: number) => boolean): AutoCheck => ({ test: (v) => (v.flaps === undefined ? null : ok(v.flaps)), now: (v) => `FLAPS ${flapsLabel(v.flaps ?? 0)}`, fbw: true });
const apuAvail: AutoCheck = { test: (v) => (v.apuRpm === undefined ? null : v.apuRpm > 0.95), now: (v) => `N ${Math.round((v.apuRpm ?? 0) * 100)}%` };
const mcdu: AutoCheck = { test: (v) => (v.mcduDone === undefined ? null : v.mcduDone > 0.5), now: () => '미완료', fbw: true };

const OVH = 'OVERHEAD', PED = 'PEDESTAL', GLR = 'GLARESHIELD', MAIN = 'MAIN PANEL', MCDU = 'MCDU', ETC = 'ETC';
const KO: Record<string, string> = { [OVH]: '오버헤드', [PED]: '페데스탈', [GLR]: 'FCU · EFIS', [MAIN]: '메인 패널', [MCDU]: 'MCDU 탭에서 자동 입력', [ETC]: '기타' };
const g = (name: string, items: CheckItem[]): ChecklistGroup => ({ name, ko: KO[name] ?? '', items });
const i = (name: string, want: string, where?: string, auto?: AutoCheck): CheckItem => ({ name, want, where, auto });

// 기본 A320neo(Asobo) 기준 콜드앤다크 → 정리. 실제 FCOM을 시뮬레이션용으로 줄이고 스위치 하나를 한 줄로 나눴다.
// FBW A32NX도 같은 목록을 쓰되 fbw 표시가 없는 자동 체크는 직접 체크로 바뀐다.
const A320: ChecklistSet = {
  id: 'a320-flows',
  title: 'A320 FLOWS',
  lists: [
    { id: 'cold-dark', name: 'COLD & DARK', ko: '시작 전 확인', phase: 'preflight', groups: [
      g(PED, [
        i('ENG 1 · 2 MASTER', 'OFF', 'ENG', engsOff),
        i('ENG MODE SEL', 'NORM', 'ENG'),
        i('PARKING BRAKE', 'ON', '스로틀 아래', on('parkBrake'))
      ]),
      g(MAIN, [
        i('LDG GEAR LEVER', 'DOWN', '', gear(true)),
        i('WIPERS', 'OFF', '양쪽')
      ])
    ] },
    { id: 'cockpit-prep', name: 'COCKPIT PREP', ko: '전원 · APU · 준비', phase: 'preflight', groups: [
      g(OVH, [
        i('BAT 1 + 2', 'ON', 'ELEC', on('bat1', 'bat2')),
        i('EXT PWR', 'ON', 'ELEC · 지상 전원이 있으면', on('extPwr')),
        i('APU MASTER SW', 'ON', 'APU', on('apuMaster')),
        i('APU START', 'AVAIL', 'APU · AVAIL 뜰 때까지', apuAvail),
        i('APU BLEED', 'ON', 'AIR COND', on('apuBleed')),
        i('ADIRS 1 · 2 · 3', 'NAV', 'ADIRS · 정렬 약 7분'),
        i('NAV & LOGO LT', 'ON', 'EXT LT', on('nav', 'logo')),
        i('SEAT BELTS', 'ON', 'SIGNS', on('seatbelt')),
        i('NO SMOKING', 'AUTO', 'SIGNS')
      ]),
      g(PED, [
        i('PARKING BRAKE', 'ON', '스로틀 아래', on('parkBrake')),
        i('TRANSPONDER', 'STBY', 'ATC · 코드는 ATC 지시')
      ]),
      g(GLR, [
        i('BARO REF', 'SET', 'EFIS · 출발 공항 QNH'),
        i('FD', 'ON', 'EFIS 양쪽')
      ]),
      g(MCDU, [i('INIT · F-PLN · PERF', '입력', '[MCDU 탭] 끝나면 자동 체크', mcdu)])
    ] },
    { id: 'before-start', name: 'BEFORE START', ko: '시동 전', phase: 'preflight', groups: [
      g(ETC, [
        i('WINDOWS / DOORS', 'CLOSED', '월드맵 도어 또는 EFB'),
        i('ATC CLEARANCE', 'RECEIVED', '출발 허가 · 스쿽 코드')
      ]),
      g(OVH, [
        i('BEACON', 'ON', 'EXT LT', on('beacon')),
        i('APU BLEED', 'ON', 'AIR COND · 시동용 공기', on('apuBleed'))
      ]),
      g(PED, [
        i('PARKING BRAKE', 'ON', '', on('parkBrake')),
        i('THRUST LEVERS', 'IDLE', '')
      ]),
      g(GLR, [i('FCU ALT', 'SET', '첫 허가 고도')]),
      g(MCDU, [i('T.O DATA', 'SET', 'PERF V1 · VR · V2 · FLEX', mcdu)])
    ] },
    { id: 'engine-start', name: 'ENGINE START', ko: '엔진 시동', phase: 'preflight', groups: [
      g(PED, [
        i('ENG MODE SEL', 'IGN / START', 'ENG'),
        i('ENG 2 MASTER', 'ON', 'ENG · 2번 먼저, AVAIL 확인', engOn('eng2')),
        i('ENG 1 MASTER', 'ON', 'ENG', engOn('eng1')),
        i('ENG MODE SEL', 'NORM', 'ENG · 두 엔진 시동 후')
      ]),
      g(MAIN, [i('ECAM', 'CHECK', 'E/WD · N1 · EGT 안정')])
    ] },
    { id: 'after-start', name: 'AFTER START', ko: '시동 후', phase: 'preflight', groups: [
      g(OVH, [
        i('APU BLEED', 'OFF', 'AIR COND', off('apuBleed')),
        i('APU MASTER SW', 'OFF', 'APU', off('apuMaster')),
        i('ENG ANTI ICE', 'AS RQRD', 'ANTI ICE')
      ]),
      g(PED, [
        i('GND SPOILERS', 'ARM', '', spoilers(true)),
        i('FLAPS', 'T.O', 'PERF 값 (1 · 2 · 3)', flaps((n) => n >= 1 && n <= 3)),
        i('PITCH TRIM', 'SET', ''),
        i('RUDDER TRIM', 'ZERO', '')
      ]),
      g(MAIN, [
        i('AUTO BRK', 'MAX', '이륙'),
        i('ECAM STATUS', 'CHECK', '')
      ])
    ] },
    { id: 'taxi', name: 'TAXI', ko: '택시', phase: 'taxi', groups: [
      g(ETC, [i('TAXI CLEARANCE', 'RECEIVED', '')]),
      g(OVH, [
        i('NOSE LT', 'TAXI', 'EXT LT', on('taxi')),
        i('RWY TURN OFF LT', 'ON', 'EXT LT')
      ]),
      g(PED, [i('PARKING BRAKE', 'OFF', '', off('parkBrake'))]),
      g(MAIN, [
        i('BRAKES', 'CHECK', '출발 직후 살짝'),
        i('FLIGHT CONTROLS', 'CHECK', 'ECAM F/CTL')
      ])
    ] },
    { id: 'before-takeoff', name: 'BEFORE TAKEOFF', ko: '이륙 전', phase: 'taxi', groups: [
      g(ETC, [
        i('CABIN CREW', 'ADVISED', ''),
        i('TAKEOFF CLEARANCE', 'RECEIVED', '')
      ]),
      g(OVH, [
        i('STROBE', 'ON', 'EXT LT', on('strobe')),
        i('LAND LT', 'ON', 'EXT LT', on('landing')),
        i('NOSE LT', 'T.O', 'EXT LT'),
        i('PACKS', 'AS RQRD', 'AIR COND')
      ]),
      g(PED, [i('TCAS', 'TA / RA', 'ATC')]),
      g(MAIN, [i('ECAM MEMO', 'T.O NO BLUE', '')])
    ] },
    { id: 'after-takeoff', name: 'AFTER TAKEOFF', ko: '이륙 후 · 상승', phase: 'climb', groups: [
      g(MAIN, [i('LDG GEAR', 'UP', '양의 상승률', gear(false))]),
      g(PED, [
        i('FLAPS', 'RETRACTED', 'S · F 속도에서', flaps((n) => n === 0)),
        i('GND SPOILERS', 'DISARM', '', spoilers(false))
      ]),
      g(OVH, [
        i('NOSE LT', 'OFF', 'EXT LT', off('taxi')),
        i('RWY TURN OFF LT', 'OFF', 'EXT LT'),
        i('LAND LT', 'OFF', 'FL100 통과 후', off('landing')),
        i('SEAT BELTS', 'AS RQRD', 'SIGNS')
      ]),
      g(GLR, [i('BARO REF', 'STD', '전이고도에서')])
    ] },
    { id: 'approach', name: 'APPROACH', ko: '하강 · 접근 준비', phase: 'descent', groups: [
      g(ETC, [i('APPROACH BRIEFING', 'CONFIRMED', '')]),
      g(MCDU, [i('PERF APPR · F-PLN', 'CHECK', 'QNH · 온도 · 바람 · 접근 절차')]),
      g(GLR, [
        i('BARO REF', 'SET', '전이레벨에서 QNH'),
        i('MINIMUM', 'SET', 'BARO / RADIO')
      ]),
      g(OVH, [
        i('SEAT BELTS', 'ON', 'SIGNS', on('seatbelt')),
        i('LAND LT', 'ON', 'FL100 이하', on('landing'))
      ]),
      g(MAIN, [
        i('AUTO BRK', 'AS RQRD', 'LO · MED'),
        i('ECAM STATUS', 'CHECK', '')
      ])
    ] },
    { id: 'landing', name: 'LANDING', ko: '착륙', phase: 'approach', groups: [
      g(ETC, [
        i('CABIN CREW', 'ADVISED', ''),
        i('LANDING CLEARANCE', 'RECEIVED', '')
      ]),
      g(MAIN, [
        i('LDG GEAR', 'DOWN', '', gear(true)),
        i('ECAM MEMO', 'LDG NO BLUE', '')
      ]),
      g(PED, [
        i('GND SPOILERS', 'ARM', '', spoilers(true)),
        i('FLAPS', 'FULL', '또는 CONF 3', flaps((n) => n >= 3))
      ]),
      g(GLR, [i('A/THR', 'SPEED / OFF', 'FMA 확인')])
    ] },
    { id: 'after-landing', name: 'AFTER LANDING', ko: '착륙 후', phase: 'landed', groups: [
      g(PED, [
        i('GND SPOILERS', 'DISARM', '', spoilers(false)),
        i('FLAPS', 'RETRACTED', '', flaps((n) => n === 0)),
        i('TCAS / XPDR', 'STBY', 'ATC')
      ]),
      g(OVH, [
        i('STROBE', 'OFF', 'EXT LT', off('strobe')),
        i('LAND LT', 'OFF', 'EXT LT', off('landing')),
        i('NOSE LT', 'TAXI', 'EXT LT', on('taxi')),
        i('RWY TURN OFF LT', 'AS RQRD', 'EXT LT'),
        i('APU MASTER SW', 'ON → START', 'APU', on('apuMaster'))
      ]),
      g(MAIN, [i('WX RADAR', 'OFF', '')])
    ] },
    { id: 'parking', name: 'PARKING', ko: '주기', phase: 'landed', groups: [
      g(PED, [
        i('PARKING BRAKE', 'ON', '', on('parkBrake')),
        i('ENG 1 · 2 MASTER', 'OFF', 'ENG', engsOff)
      ]),
      g(OVH, [
        i('APU BLEED', 'ON', 'AIR COND', on('apuBleed')),
        i('BEACON', 'OFF', 'EXT LT · 엔진 정지 후', off('beacon')),
        i('SEAT BELTS', 'OFF', 'SIGNS', off('seatbelt')),
        i('NOSE LT', 'OFF', 'EXT LT', off('taxi')),
        i('FUEL PUMPS', 'OFF', 'FUEL'),
        i('EXT PWR', 'AS RQRD', 'ELEC')
      ])
    ] },
    { id: 'securing', name: 'SECURING', ko: '정리 · 전원 끄기', phase: 'landed', groups: [
      g(OVH, [
        i('ADIRS 1 · 2 · 3', 'OFF', 'ADIRS'),
        i('APU BLEED', 'OFF', 'AIR COND', off('apuBleed')),
        i('APU MASTER SW', 'OFF', 'APU', off('apuMaster')),
        i('EMER EXIT LT', 'OFF', 'SIGNS'),
        i('NO SMOKING', 'OFF', 'SIGNS'),
        i('NAV & LOGO LT', 'OFF', 'EXT LT', off('nav', 'logo')),
        i('EXT PWR', 'OFF', 'ELEC', off('extPwr')),
        i('BAT 1 + 2', 'OFF', 'ELEC · 마지막에', off('bat1', 'bat2'))
      ])
    ] }
  ]
};

// 시뮬레이션용으로 줄인 Cessna 172 체크리스트 (152도 같이 쓴다)
const C172: ChecklistSet = {
  id: 'c172-v2',
  title: 'CESSNA 172',
  lists: [
    { id: 'before-start', name: 'BEFORE START', phase: 'preflight', ko: '', groups: [g('', [
      i('PREFLIGHT INSPECTION', 'COMPLETE'),
      i('SEATS / BELTS', 'ADJUSTED, LOCKED'),
      i('FUEL SELECTOR', 'BOTH'),
      i('CIRCUIT BREAKERS', 'CHECK IN'),
      i('AVIONICS', 'OFF'),
      i('BRAKES', 'TEST & SET')
    ]) ] },
    { id: 'engine-start', name: 'ENGINE START', phase: 'preflight', ko: '', groups: [g('', [
      i('MIXTURE', 'RICH'),
      i('THROTTLE', 'OPEN 1/4 INCH'),
      i('MASTER', 'ON'),
      i('BEACON', 'ON'),
      i('PROPELLER AREA', 'CLEAR'),
      i('IGNITION', 'START'),
      i('OIL PRESSURE', 'CHECK'),
      i('AVIONICS', 'ON')
    ]) ] },
    { id: 'before-takeoff', name: 'BEFORE TAKEOFF', phase: 'taxi', ko: '', groups: [g('', [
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
    { id: 'climb', name: 'TAKEOFF / CLIMB', phase: 'climb', ko: '', groups: [g('', [
      i('FLAPS', 'UP'),
      i('AIRSPEED', '75–85 KIAS'),
      i('MIXTURE', 'AS RQRD'),
      i('LIGHTS', 'AS RQRD')
    ]) ] },
    { id: 'cruise', name: 'CRUISE', phase: 'cruise', ko: '', groups: [g('', [
      i('POWER', '2100–2700 RPM'),
      i('ELEVATOR TRIM', 'ADJUST'),
      i('MIXTURE', 'LEAN')
    ]) ] },
    { id: 'descent', name: 'DESCENT', phase: 'descent', ko: '', groups: [g('', [
      i('ATIS / ALTIMETER', 'SET'),
      i('MIXTURE', 'ENRICHEN'),
      i('CARB HEAT', 'AS RQRD')
    ]) ] },
    { id: 'before-landing', name: 'BEFORE LANDING', phase: 'approach', ko: '', groups: [g('', [
      i('SEATS / BELTS', 'SECURE'),
      i('FUEL SELECTOR', 'BOTH'),
      i('MIXTURE', 'RICH'),
      i('CARB HEAT', 'ON'),
      i('LANDING LIGHT', 'ON'),
      i('FLAPS', 'AS RQRD'),
      i('AIRSPEED', '60–70 KIAS')
    ]) ] },
    { id: 'after-landing', name: 'AFTER LANDING', phase: 'landed', ko: '', groups: [g('', [
      i('FLAPS', 'UP'),
      i('CARB HEAT', 'COLD'),
      i('TRANSPONDER', 'STBY'),
      i('LIGHTS', 'AS RQRD')
    ]) ] },
    { id: 'securing', name: 'SECURING', phase: 'landed', ko: '', groups: [g('', [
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
