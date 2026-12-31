import { classifyAircraft } from '../aircraft.js';
import type { AircraftAdapter } from '../adapters/adapter.js';
import type { SwitchValues } from '../../shared/protocol.js';
import type { RouteFlight } from './mock-route.js';
import { SimSource, type RadioState } from './source.js';

export type MockAircraft = 'a320' | 'fbw' | 'cessna' | 'c152';

const TITLES: Record<MockAircraft, string> = {
  a320: 'Airbus A320 Neo Asobo',
  fbw: 'FlyByWire A320neo (LEAP)',
  cessna: 'Cessna Skyhawk G1000 Asobo',
  c152: 'Cessna 152 Asobo'
};

// 값 설정 이벤트 → SimVar
const SET_EVENTS: Record<string, string> = {
  AP_SPD_VAR_SET: 'AUTOPILOT AIRSPEED HOLD VAR',
  HEADING_BUG_SET: 'AUTOPILOT HEADING LOCK DIR',
  AP_ALT_VAR_SET_ENGLISH: 'AUTOPILOT ALTITUDE LOCK VAR',
  AP_VS_VAR_SET_ENGLISH: 'AUTOPILOT VERTICAL HOLD VAR',
  SPEED_SLOT_INDEX_SET: 'AUTOPILOT SPEED SLOT INDEX',
  HEADING_SLOT_INDEX_SET: 'AUTOPILOT HEADING SLOT INDEX',
  ALTITUDE_SLOT_INDEX_SET: 'AUTOPILOT ALTITUDE SLOT INDEX',
  VS_SLOT_INDEX_SET: 'AUTOPILOT VS SLOT INDEX'
};

// 토글 이벤트 → SimVar
const TOGGLE_EVENTS: Record<string, string> = {
  AP_MASTER: 'AUTOPILOT MASTER',
  AUTO_THROTTLE_ARM: 'AUTOPILOT THROTTLE ARM',
  AP_LOC_HOLD: 'AUTOPILOT NAV1 LOCK',
  AP_NAV1_HOLD: 'AUTOPILOT NAV1 LOCK',
  AP_APR_HOLD: 'AUTOPILOT APPROACH HOLD',
  AP_HDG_HOLD: 'AUTOPILOT HEADING LOCK',
  AP_BC_HOLD: 'AUTOPILOT BACKCOURSE HOLD',
  AP_ALT_HOLD: 'AUTOPILOT ALTITUDE LOCK'
};

// FBW A32NX: FCU 노브 이벤트 → [값 L:Var, 한 칸 변화량]
const FBW_KNOBS: Record<string, [string, number]> = {
  'A32NX.FCU_SPD': ['L:A32NX_AUTOPILOT_SPEED_SELECTED', 1],
  'A32NX.FCU_HDG': ['L:A32NX_AUTOPILOT_HEADING_SELECTED', 1],
  'A32NX.FCU_ALT': ['AUTOPILOT ALTITUDE LOCK VAR:3', 100],
  'A32NX.FCU_VS': ['L:A32NX_AUTOPILOT_VS_SELECTED', 100]
};

// FBW A32NX: FCU 버튼 이벤트 → 토글할 L:Var
const FBW_BUTTONS: Record<string, string> = {
  'A32NX.FCU_LOC_PUSH': 'L:A32NX_FCU_LOC_MODE_ACTIVE',
  'A32NX.FCU_AP_1_PUSH': 'L:A32NX_AUTOPILOT_1_ACTIVE',
  'A32NX.FCU_AP_2_PUSH': 'L:A32NX_AUTOPILOT_2_ACTIVE',
  'A32NX.FCU_EXPED_PUSH': 'L:A32NX_FMA_EXPEDITE_MODE',
  'A32NX.FCU_APPR_PUSH': 'L:A32NX_FCU_APPR_MODE_ACTIVE',
  'A32NX.FCU_ALT_INCREMENT_TOGGLE': 'L:A32NX_FCU_ALT_INCREMENT_1000'
};

const SIM_RATES = [0.25, 0.5, 1, 2, 4, 8, 16];

// 시뮬레이터 없이 UI를 개발·확인하기 위한 모의 데이터.
// 이벤트를 받으면 실제 시뮬레이터처럼 SimVar 값을 바꿔서 어댑터 로직까지 함께 확인할 수 있다.
export class MockSource extends SimSource {
  readonly name = 'mock';
  private timer: NodeJS.Timeout | null = null;
  private t = 0;
  private ticks = 0;
  private rateIdx = 2;
  private vars: Record<string, number>;

  // --mock-flight=route: ROUTE 경로와 관제 허가를 따라가는 비행 (없으면 3분 반복 비행)
  routeFlight: RouteFlight | null = null;
  private readonly radio: RadioState = { com1Hz: 122_800_000, squawk: '2000', baroMb: 1013, seaLevelMb: 1021, magVar: -8 };

  constructor(private readonly aircraft: MockAircraft = 'a320') {
    super();
    const ga = aircraft === 'cessna' || aircraft === 'c152';
    this.vars = aircraft === 'fbw'
      ? {
          'L:A32NX_AUTOPILOT_SPEED_SELECTED': -1,
          'L:A32NX_FCU_SPD_MANAGED_DASHES': 1,
          'L:A32NX_FCU_SPD_MANAGED_DOT': 1,
          'L:A32NX_AUTOPILOT_HEADING_SELECTED': 275,
          'AUTOPILOT ALTITUDE LOCK VAR:3': 35000,
          'L:A32NX_FCU_ALT_MANAGED': 1,
          'L:A32NX_FCU_VS_MANAGED': 1,
          'L:A32NX_AUTOPILOT_1_ACTIVE': 1,
          'L:A32NX_AUTOTHRUST_STATUS': 2
        }
      : ga
      ? {
          'AUTOPILOT HEADING LOCK DIR': 90,
          'AUTOPILOT ALTITUDE LOCK VAR': 5500,
          'AUTOPILOT VERTICAL HOLD VAR': 500,
          'AUTOPILOT MASTER': 1,
          'AUTOPILOT HEADING LOCK': 1
        }
      : {
          'AUTOPILOT AIRSPEED HOLD VAR': 250,
          'AUTOPILOT HEADING LOCK DIR': 275,
          'AUTOPILOT ALTITUDE LOCK VAR': 35000,
          'AUTOPILOT VERTICAL HOLD VAR': 0,
          'AUTOPILOT SPEED SLOT INDEX': 2,
          'AUTOPILOT HEADING SLOT INDEX': 2,
          'AUTOPILOT ALTITUDE SLOT INDEX': 2,
          'AUTOPILOT VS SLOT INDEX': 2,
          'AUTOPILOT MASTER': 1,
          'AUTOPILOT THROTTLE ARM': 1
        };
  }

  // 모의 MCDU가 H 이벤트(키 누름)를 받는다
  onHEvent: ((name: string) => void) | null = null;

  execCalculator(code: string): boolean {
    const h = /^\(>H:([A-Za-z0-9_]+)\)$/.exec(code.trim());
    if (h) this.onHEvent?.(h[1]);
    else console.log(`[mock] 계산기 코드 ${code}`);
    return true;
  }

  start(): void {
    console.log(`[mock] 기체: ${TITLES[this.aircraft]}`);
    this.emit('connection', true);
    this.wasm = 'ok';
    this.emit('wasm', 'ok');
    this.setAircraft(classifyAircraft(TITLES[this.aircraft]));
    this.timer = setInterval(() => this.tick(), 100);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.resetAircraft();
    this.emit('connection', false);
  }

  protected subscribeAutopilot(_adapter: AircraftAdapter | null): void {
    // 모의 데이터는 tick()에서 어댑터가 원하는 변수를 그대로 넘긴다
  }

  protected sendEvent(event: string, value: number): void {
    console.log(`[mock] 이벤트 ${event}${value ? ` = ${value | 0}` : ''}`);
    if (event === 'COM_RADIO_SET_HZ') { this.radio.com1Hz = value; return; }
    if (event === 'XPNDR_SET') { this.radio.squawk = value.toString(16).padStart(4, '0'); return; }
    if (this.aircraft === 'fbw' && this.fbwEvent(event)) return;
    if (event in SET_EVENTS) this.vars[SET_EVENTS[event]] = value | 0; // DWORD → int32
    else if (event in TOGGLE_EVENTS) this.vars[TOGGLE_EVENTS[event]] = this.vars[TOGGLE_EVENTS[event]] ? 0 : 1;
    else if (event === 'SIM_RATE_INCR') this.rateIdx = Math.min(SIM_RATES.length - 1, this.rateIdx + 1);
    else if (event === 'SIM_RATE_DECR') this.rateIdx = Math.max(0, this.rateIdx - 1);
  }

  // FBW 커스텀 이벤트를 실제 FCU처럼 흉내 낸다. 처리했으면 true
  private fbwEvent(event: string): boolean {
    const v = this.vars;
    const m = /^(A32NX\.FCU_(?:SPD|HDG|ALT|VS))_(INC|DEC|PUSH|PULL)$/.exec(event);
    if (m && m[1] in FBW_KNOBS) {
      const [name, detent] = FBW_KNOBS[m[1]];
      const target = m[1].slice('A32NX.FCU_'.length);
      const managedVars = target === 'ALT' ? ['L:A32NX_FCU_ALT_MANAGED']
        : target === 'VS' ? ['L:A32NX_FCU_VS_MANAGED']
        : [`L:A32NX_FCU_${target}_MANAGED_DASHES`, `L:A32NX_FCU_${target}_MANAGED_DOT`];
      if (m[2] === 'PUSH' || m[2] === 'PULL') {
        for (const mv of managedVars) v[mv] = m[2] === 'PUSH' ? 1 : 0;
        if (target === 'VS' && m[2] === 'PUSH') v[name] = 0;
        if (target === 'SPD' && m[2] === 'PULL' && v[name] < 0) v[name] = 250;
        return true;
      }
      const step = target === 'ALT' && v['L:A32NX_FCU_ALT_INCREMENT_1000'] ? 1000 : detent;
      let x = (v[name] ?? 0) + (m[2] === 'INC' ? step : -step);
      if (target === 'HDG') x = ((x % 360) + 360) % 360;
      if (target === 'SPD' && v[name] < 0) x = 250; // dashes 상태에서 돌리면 현재 속도부터
      v[name] = x;
      return true;
    }
    if (event in FBW_BUTTONS) {
      v[FBW_BUTTONS[event]] = v[FBW_BUTTONS[event]] ? 0 : 1;
      return true;
    }
    if (event === 'A32NX.FCU_ATHR_PUSH') {
      v['L:A32NX_AUTOTHRUST_STATUS'] = v['L:A32NX_AUTOTHRUST_STATUS'] ? 0 : 1;
      return true;
    }
    return false;
  }

  private tick(): void {
    const rate = SIM_RATES[this.rateIdx];
    this.t = (this.t + 0.1 * rate) % PROFILE[PROFILE.length - 1][0];
    const ga = this.aircraft === 'cessna' || this.aircraft === 'c152';
    const k = profileAt(this.t);
    // GA는 같은 비행을 낮고 느리게
    const gs = ga ? k.gs * 0.3 : k.gs;
    const agl = ga ? k.agl * (5500 / 35000) : k.agl;
    const vs = ga ? k.vs * 0.3 : k.vs;
    const alt = agl + 60;
    const lat = MOCK_DEP[0] + (MOCK_ARR[0] - MOCK_DEP[0]) * k.prog;
    const lon = MOCK_DEP[1] + (MOCK_ARR[1] - MOCK_DEP[1]) * k.prog;
    const now = new Date();
    this.setFlight({
      ias: gs * (1 - 0.4 * alt / 35000),
      mach: gs / 660,
      gs,
      alt,
      vs: Math.round(vs),
      hdg: (191 + 3 * Math.sin(this.t / 9)) % 360,
      trk: 189,
      trkTrue: MOCK_TRUE_TRK,
      windDir: 290,
      windSpd: ga ? 12 : 45,
      fuelKg: (ga ? 120 : 6420) - this.t * (ga ? 0.2 : 15),
      apAltTarget: this.vars['AUTOPILOT ALTITUDE LOCK VAR'] ?? 0,
      simRate: rate,
      onGround: k.ground,
      zuluSec: now.getUTCHours() * 3600 + now.getUTCMinutes() * 60 + now.getUTCSeconds(),
      agl,
      lat,
      lon,
      spoilers: this.t > 139 && this.t < 165 ? 1 : 0,
      ...(this.routeFlight?.tick(this.adapter?.targetAltitude() ?? this.vars['AUTOPILOT ALTITUDE LOCK VAR'] ?? 0) ?? {})
    });
    if (this.ticks % 10 === 0) this.emit('radio', { ...this.radio });
    // 스위치는 1초마다 (실제 SimConnect도 1초 주기)
    if (this.ticks++ % 10 === 0) this.emit('switches', mockSwitches(this.t, this.aircraft === 'fbw'));
    if (this.adapter) {
      const v: Record<string, number> = {};
      for (const [name] of this.adapter.vars) v[name] = this.vars[name] ?? 0;
      this.setAutopilotValues(v);
    }
  }
}

// 모의 비행: 김포(RKSS) → 제주(RKPC). 약 3분 동안 주기·지상 이동·이륙·상승·순항·강하·접근·착륙을 반복한다.
// 비행 단계 감지, 체크리스트 자동 선택, 경로 진행 표시를 시뮬레이터 없이 확인하기 위한 값이다 (물리적으로 정확하지 않다).
const MOCK_DEP = [37.5583, 126.7906];
const MOCK_ARR = [33.5113, 126.4930];
const MOCK_TRUE_TRK = (Math.atan2((MOCK_ARR[1] - MOCK_DEP[1]) * Math.cos(35.5 * Math.PI / 180), MOCK_ARR[0] - MOCK_DEP[0]) * 180 / Math.PI + 360) % 360;

// [시각(s), GS(kt), AGL(ft), V/S(fpm), 지상 여부, 경로 진행률]
type Key = [number, number, number, number, boolean, number];
const PROFILE: Key[] = [
  [0, 0, 0, 0, true, 0],
  [10, 0, 0, 0, true, 0],
  [12, 15, 0, 0, true, 0],
  [30, 15, 0, 0, true, 0],
  [32, 40, 0, 0, true, 0],
  [40, 150, 0, 0, true, 0],
  [41, 155, 0, 2000, false, 0],
  [50, 180, 1500, 2500, false, 0.03],
  [70, 420, 35000, 2500, false, 0.25],
  [72, 450, 35000, 0, false, 0.27],
  [100, 450, 35000, 0, false, 0.55],
  [102, 420, 34500, -2000, false, 0.57],
  [120, 250, 3500, -2000, false, 0.85],
  [122, 180, 2900, -800, false, 0.87],
  [138, 140, 50, -700, false, 1],
  [140, 135, 0, 0, true, 1],
  [148, 20, 0, 0, true, 1],
  [165, 15, 0, 0, true, 1],
  [170, 0, 0, 0, true, 1],
  [185, 0, 0, 0, true, 1]
];

// 모의 비행에 맞춘 스위치 상태 (체크리스트 자동 체크 확인용). 일부는 일부러 맞지 않게 둔다 (예: 주기 중 APU BLEED OFF)
function mockSwitches(t: number, fbw: boolean): SwitchValues {
  const b = (x: boolean) => (x ? 1 : 0);
  const air = t >= 41 && t < 140;
  const engines = t >= 6 && t < 172;
  return {
    bat1: 1, bat2: 1,
    extPwr: b(t < 6),
    apuMaster: b(t < 9 || t >= 150), apuRpm: t < 9 || t >= 152 ? 1 : 0, apuBleed: b(t >= 172),
    beacon: b(t >= 4 && t < 175), nav: 1, logo: b(t >= 2),
    strobe: b(t >= 30 && t < 142), landing: b((t >= 30 && t < 60) || (t >= 110 && t < 142)), taxi: b((t >= 10 && t < 45) || (t >= 142 && t < 170)),
    seatbelt: b(t >= 3 && t < 172),
    parkBrake: b(t < 10 || t >= 170),
    flaps: t >= 8 && t < 52 ? 1 : t >= 118 && t < 143 ? 4 : 0,
    gearDown: b(!(air && t > 44 && t < 125)),
    spoilerArm: b((t >= 8 && t < 45) || (t >= 115 && t < 141)),
    eng1: b(engines), eng2: b(engines),
    spoilerHandle: t > 139 && t < 165 ? 1 : 0,
    apMaster: b(t >= 46 && t < 135),
    engMode: t >= 5 && t < 8 ? 2 : 1,
    ...(fbw ? mockFbw(t) : {}),
    // 월드맵에서 연료 3,960kg, ZFW 58.4t를 넣었다고 보고 시동 후부터 줄인다
    ...(() => { const fuel = 3960 - Math.max(0, Math.min(t, 172) - 6) * 12; return { fuelLb: fuel / 0.45359237, totalLb: (58400 + fuel) / 0.45359237 }; })()
  };
}

// FBW L:Var 모의 값. 연료 펌프 R TK 2는 일부러 꺼 둔다 (자동 체크 '지금 OFF' 확인용)
function mockFbw(t: number): SwitchValues {
  const b = (x: boolean) => (x ? 1 : 0);
  const air = t >= 41 && t < 140;
  const parked = t < 10 || t >= 170;
  return {
    fBat1: 1, fBat2: 1, fExtPwr: b(t < 6),
    fApuMaster: b(t < 9 || t >= 150), fApuAvail: b(t < 9 || t >= 152), fApuBleed: b(t < 7 || t >= 172),
    fIr1: 1, fIr2: 1, fIr3: 1, fAlignSec: 0,
    fStrobe: t >= 30 && t < 142 ? 0 : 1,
    fLandL: (t >= 30 && t < 60) || (t >= 110 && t < 142) ? 0 : 2, fLandR: (t >= 30 && t < 60) || (t >= 110 && t < 142) ? 0 : 2,
    fNose: t >= 30 && t < 45 ? 0 : (t >= 10 && t < 30) || (t >= 142 && t < 170) ? 1 : 2,
    fRwyTurn: b((t >= 10 && t < 45) || (t >= 142 && t < 160)),
    fPack1: 1, fPack2: 1, fEngBleed1: 1, fEngBleed2: 1,
    fPumpL1: 1, fPumpL2: 1, fPumpR1: 1, fPumpR2: b(t >= 20 && t < 172), fPumpC1: 1, fPumpC2: 1,
    fHydEng1: 1, fHydEng2: 1, fHydElec: 1, fPtu: 1,
    fParkBrake: b(parked),
    fAutoBrk: t < 41 ? 3 : t >= 115 && t < 145 ? 2 : 0,
    fAp1: b(air && t >= 46 && t < 135), fAp2: 0,
    fTcas: t >= 30 && t < 142 ? 2 : 0, fXpdr: t >= 30 && t < 142 ? 1 : 0
  };
}

function profileAt(t: number) {
  let i = 1;
  while (i < PROFILE.length - 1 && PROFILE[i][0] < t) i++;
  const a = PROFILE[i - 1], b = PROFILE[i];
  const f = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0])));
  const lerp = (j: number) => a[j] as number + ((b[j] as number) - (a[j] as number)) * f;
  return { gs: lerp(1), agl: lerp(2), vs: lerp(3), ground: f < 0.5 ? a[4] : b[4], prog: lerp(5) };
}
