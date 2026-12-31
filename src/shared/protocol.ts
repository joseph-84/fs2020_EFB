// 브리지 서버 ⇄ 웹 UI 사이의 WebSocket 메시지 정의 (JSON)

export type AircraftKind = 'fbw-a32nx' | 'asobo-a320' | 'cessna' | 'unknown';

export interface AircraftInfo {
  title: string;
  kind: AircraftKind;
}

export interface FlightData {
  ias: number;        // kt
  mach: number;
  gs: number;         // kt
  alt: number;        // ft (indicated)
  vs: number;         // fpm
  hdg: number;        // deg magnetic
  trk: number;        // deg magnetic
  trkTrue: number;    // deg true (지도용)
  windDir: number;    // deg
  windSpd: number;    // kt
  fuelKg: number;
  apAltTarget: number; // ft
  simRate: number;
  onGround: boolean;
  zuluSec: number;    // 자정 이후 초 (UTC)
  agl: number;        // ft, 지면 기준 고도
  lat: number;        // deg
  lon: number;        // deg
  spoilers: number;   // 스포일러 손잡이 0~1
}

// 속도·고도·지면 상태로 추정한 비행 단계 (서버 PhaseDetector)
export type FlightPhase = 'preflight' | 'taxi' | 'takeoff' | 'climb' | 'cruise' | 'descent' | 'approach' | 'landed';
export const FLIGHT_PHASES: FlightPhase[] = ['preflight', 'taxi', 'takeoff', 'climb', 'cruise', 'descent', 'approach', 'landed'];

// --- 오토파일럿 / FCU ---

export type FcuTarget = 'spd' | 'hdg' | 'alt' | 'vs';

// airbus: SPD/HDG/ALT/VS + PUSH/PULL, ga: Cessna 등 HDG/ALT/VS
export type ApLayout = 'airbus' | 'ga';

export type ModeKey =
  // airbus
  | 'loc' | 'ap1' | 'ap2' | 'athr' | 'exped' | 'appr'
  // ga
  | 'ap' | 'hdg' | 'nav' | 'apr' | 'rev' | 'alt';

export interface AutopilotState {
  layout: ApLayout;
  values: Partial<Record<FcuTarget, number>>;
  // true = 관리(managed), false = 선택(selected), null = 판별 불가
  managed: Partial<Record<FcuTarget, boolean | null>>;
  // 화면에 표시할 순서대로. null = 이 기체에서 지원하지 않음
  modes: Array<{ key: ModeKey; label: string; on: boolean | null }>;
}

export type Command =
  | { name: 'fcu.adjust'; target: FcuTarget; delta: number }
  | { name: 'fcu.push'; target: FcuTarget }
  | { name: 'fcu.pull'; target: FcuTarget }
  | { name: 'mode.toggle'; mode: ModeKey }
  | { name: 'hdg.sync' }
  | { name: 'simrate'; dir: 1 | -1 }
  | { name: 'voice.set'; settings: Partial<VoiceSettings> }
  | { name: 'voice.learn'; on: boolean }   // 다음에 누르는 조이스틱 버튼을 체크리스트 버튼으로
  | { name: 'voice.say'; text: string }    // 게임 PC 스피커로 말하기 (미리 듣기, 체크리스트 읽기)
  | { name: 'mcdu.key'; key: string }      // 터치 MCDU 키 하나 (MCDU_KEYS)
  | { name: 'mcdu.run'; action: 'all' | 'step' | 'stop' | 'continue' | 'retry'; step?: number }
  | { name: 'mcdu.select'; step: number }
  | { name: 'mcdu.pauseEach'; on: boolean }
  | { name: 'atc.reply'; id: number }      // 복창 또는 조종사가 먼저 부르기 (id = 화면에 보이던 버튼)
  | { name: 'atc.unable'; id: number }
  | { name: 'atc.repeat' }                 // 다시 듣기
  | { name: 'atc.listen'; on: boolean }    // 누르는 동안 게임 PC 마이크로 듣기
  | { name: 'atc.tune' }                   // COM1·스쿼크 다시 맞추기
  | { name: 'atc.request'; kind: AtcRequestKind; value?: string };

// --- 음성 콜아웃 ---

export type CalloutId = 'kt100' | 'v1' | 'rotate' | 'posClimb' | 'toGo1000' | 'hundredAbove' | 'minimums' | 'spoilers' | 'kt70';
export type VoiceFamily = 'airbus' | 'ga';

export const CALLOUTS: Array<{ id: CalloutId; phrase: string; group: string; when: string }> = [
  { id: 'kt100', phrase: 'One hundred knots', group: '이륙', when: '이륙 활주 100kt' },
  { id: 'v1', phrase: 'V1', group: '이륙', when: 'TAKEOFF 카드의 V1' },
  { id: 'rotate', phrase: 'Rotate', group: '이륙', when: 'TAKEOFF 카드의 VR' },
  { id: 'posClimb', phrase: 'Positive climb', group: '이륙', when: '이륙 후 상승 확인 (기어 올림 신호)' },
  { id: 'toGo1000', phrase: 'One thousand to go', group: '상승·강하', when: 'FCU 목표 고도 1000ft 전' },
  { id: 'hundredAbove', phrase: 'Hundred above', group: '접근', when: 'MINIMUM +100ft' },
  { id: 'minimums', phrase: 'Minimums', group: '접근', when: 'LANDING 카드의 MDA' },
  { id: 'spoilers', phrase: 'Spoilers', group: '착륙 후', when: '접지 후 스포일러 펴짐' },
  { id: 'kt70', phrase: 'Seventy knots', group: '착륙 후', when: '감속 중 70kt' }
];

export interface VoiceSettings {
  enabled: boolean;
  volume: number;                 // 0~100
  callouts: Record<VoiceFamily, Partial<Record<CalloutId, boolean>>>;  // 없으면 켜짐
  joystick: { device: number; button: number } | null;                // 체크리스트 다음 항목
}

// --- 경로 (ROUTE) ---

export interface RouteFix {
  ident: string;
  lat: number;
  lon: number;
  alt: string;      // 고도 제한 (5000A = 이상, 5000B = 이하) 또는 순항 고도 (FL350)
  via: string;      // SID/STAR/접근 이름 또는 항로 이름, DCT
  kind: 'apt' | 'sid' | 'enr' | 'star' | 'appr';
  dist: number;     // 이전 지점부터의 거리 (NM)
  region?: string | null;   // ICAO 지역 코드 (.PLN용)
  fixType?: string | null;  // V = VOR, N = NDB, 그 밖 = 웨이포인트
}

// 무게·연료 단위는 SimBrief 설정(kg/lb)을 따른다
export interface PrepInfo {
  units: 'KG' | 'LB';
  flightNo: string | null;
  weights: {
    zfw: number | null; maxZfw: number | null;
    tow: number | null; maxTow: number | null;
    ldw: number | null; maxLdw: number | null;
    pax: number | null; cargo: number | null; zfwcg: number | null;
  } | null;
  fuel: { block: number | null; trip: number | null; altn: number | null; reserve: number | null; taxi: number | null; landing: number | null } | null;
  takeoff: { v1: number | null; vr: number | null; v2: number | null; flaps: string | null; flex: number | null; src: string } | null;
  landing: { vls: number | null; vapp: number | null; conf: string | null; src: string } | null;
  dep: { elev: number; qnh: number | null; temp: number | null; wind: string | null; transAlt: number | null; thrRed: number; rwyLength: number | null };
  arr: { elev: number; qnh: number | null; temp: number | null; wind: string | null; transLvl: number | null; minimum: number; rwyLength: number | null; headwind: number | null };
  sidTopAlt: number | null;   // SID 고도 제한 중 가장 높은 값 (FCU 초기 고도 참고)
  // 아래는 화면·MCDU에서 effectivePrep()이 채운다 (서버가 보내는 plan에는 없음)
  sim?: { fuel: number; zfw: number; tow: number } | null;   // 시뮬레이터 실제값 (kg)
  weightSrc?: 'simbrief' | 'sim' | 'plan' | null;            // 무게 출처
  estimate?: { trip: number; contingency: number; altn: number; reserve: number; taxi: number; extra: number; block: number };
}

// 활주로·SID/STAR·항로는 FS2020 항법 데이터(Little Navmap DB)로 계산하고, SimBrief는 무게·연료 등에만 쓴다
export interface RoutePlan {
  source: 'simbrief' | 'manual';
  loadedAt: string;                 // ISO 시각
  dep: { icao: string; name: string; rwy: string | null };
  arr: { icao: string; name: string; rwy: string | null };
  rwyNote: string;                  // 활주로를 고른 근거
  altn: string | null;
  crzAlt: number | null;            // ft
  crzNote: string;                  // 순항 고도 근거 (SimBrief / 권장)
  costIndex: number | null;
  blockFuel: { value: number; unit: 'KG' | 'LB' } | null;
  sid: string | null;
  sidTrans: string | null;
  star: string | null;
  starTrans: string | null;
  appr: { label: string; ils: string | null; ilsFreq: string | null; type: string; suffix: string | null } | null;
  via: string | null;
  route: string;                    // SID 끝 ~ STAR 시작 (MCDU 입력용)
  simbriefRoute: string | null;     // SimBrief OFP 경로 (AIRAC가 달라 다를 수 있다)
  fixes: RouteFix[];
  distance: number;                 // NM
  warnings: string[];
  prep: PrepInfo;
  plnPath: string | null;           // 게임 PC에 저장한 MSFS .PLN 파일 위치
}

// 지도에 그리는 주변 공항 / VOR / NDB (Little Navmap DB)
export interface MapNavItem {
  ident: string;
  kind: 'apt' | 'vor' | 'ndb';
  lat: number;
  lon: number;
}

export interface RouteProgress {
  next: number;       // fixes 배열에서 다음 지점의 인덱스
  distNext: number;   // NM
  distDest: number;   // NM, 경로를 따라 남은 거리
}

export interface RouteInfo {
  plan: RoutePlan | null;
  // 항법 데이터 상태. null이면 Little Navmap DB를 찾지 못한 것
  navdata: { airac: string | null; loadedAt: string | null; path: string } | null;
}

// --- MCDU (자동 입력 + 터치 키패드) ---

// 시뮬레이터 MCDU 키 이름 (H:A320_Neo_CDU_1_BTN_<키>). L1~L6 / R1~R6은 화면 양옆 줄 선택 키
export const MCDU_KEYS = [
  'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6',
  'DIR', 'PROG', 'PERF', 'INIT', 'DATA', 'FPLN', 'RAD', 'FUEL', 'SEC', 'ATC', 'MENU', 'AIRPORT',
  'PREVPAGE', 'NEXTPAGE', 'UP', 'DOWN', 'BRT', 'DIM',
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split(''),
  'DOT', 'PLUSMINUS', 'SP', 'DIV', 'OVFY', 'CLR'
] as const;

// FBW MCDU 화면 (SimBridge가 보내는 그대로). 글자 안에 {cyan}…{end} 같은 표시가 들어 있다
export interface McduScreen {
  title: string;
  page: string;
  lines: string[][];      // 12줄: [라벨1, 줄1, 라벨2, 줄2, …], 각 줄은 [왼쪽, 오른쪽, 가운데]
  scratchpad: string;
  arrows: boolean[];      // [위, 아래, 왼쪽, 오른쪽]
}

export type McduStepState = 'wait' | 'live' | 'done' | 'skip' | 'manual' | 'error';

export interface McduStep {
  id: string;
  title: string;
  page: string;           // MCDU 어디서 넣는지
  values: string;         // 넣을 값 요약
  state: McduStepState;
  note: string | null;    // 수동·건너뜀 이유, 오류 내용
}

export interface McduState {
  supported: boolean;                       // 에어버스 기체일 때만
  keys: 'simbridge' | 'mobiflight' | null;  // 키를 보내는 경로 (null = 보낼 수 없음)
  wasm: 'ok' | 'missing' | 'checking' | 'offline';  // MobiFlight WASM 모듈
  simbridge: boolean;                       // SimBridge로 FBW MCDU 화면을 받는 중
  simbridgeServer: boolean;                 // SimBridge 프로그램에 접속됨 (기체 화면은 아직일 수 있음)
  simbridgeAddr: string | null;             // SimBridge 주소 (안내용)
  aircraft: 'fbw' | 'asobo' | null;
  screen: McduScreen | null;
  steps: McduStep[];
  selected: number;                         // 선택한 단계 (이 단계만 / 여기부터)
  running: boolean;
  waiting: boolean;                         // 단계를 마치고 확인 대기, 또는 오류로 멈춤
  pauseEach: boolean;
  activity: string | null;                  // 지금 하는 일 ("R1 ← RKSS/RKPC")
  progress: number;                         // 현재 단계 진행률 0~1
  message: string | null;                   // 안내 또는 오류
}

export interface McduMessage {
  type: 'mcdu';
  data: McduState;
}

// FBW 화면 표시({cyan}, {small}, {sp} …)를 색·크기 조각으로 나눈다
export type McduColor = 'white' | 'cyan' | 'green' | 'amber' | 'magenta' | 'yellow' | 'red' | 'inop';
export interface McduSpan { text: string; color: McduColor; small: boolean }

const MCDU_COLORS = new Set(['white', 'cyan', 'green', 'amber', 'magenta', 'yellow', 'red', 'inop']);

export function mcduSpans(cell: string | undefined): McduSpan[] {
  const out: McduSpan[] = [];
  const stack: Array<{ color?: McduColor; small?: boolean }> = [];
  const cur = () => {
    let color: McduColor = 'white', small = false;
    for (const s of stack) { if (s.color) color = s.color; if (s.small !== undefined) small = s.small; }
    return { color, small };
  };
  for (const part of (cell ?? '').split(/(\{[a-z]+\})/)) {
    const tag = /^\{([a-z]+)\}$/.exec(part)?.[1];
    if (tag === undefined) {
      if (part) out.push({ text: part.replace(/\u00a0/g, ' '), ...cur() });
    } else if (tag === 'end') stack.pop();
    else if (tag === 'sp') out.push({ text: ' ', ...cur() });
    else if (tag === 'small' || tag === 'big') stack.push({ small: tag === 'small' });
    else if (MCDU_COLORS.has(tag)) stack.push({ color: tag as McduColor });
    else if (tag === 'left' || tag === 'right') stack.push({});
    else out.push({ text: part, ...cur() });
  }
  return out;
}

// 표시를 뺀 글자만
export const mcduText = (cell: string | undefined) => mcduSpans(cell).map((s) => s.text).join('');

// --- ATC (버튼 응답형 IFR 관제) ---

export type AtcRole = 'del' | 'gnd' | 'twr' | 'dep' | 'ctr' | 'app' | 'arrTwr' | 'arrGnd';
export const ATC_REQUESTS = ['altitude', 'direct', 'approach', 'divert', 'goaround', 'cancel'] as const;
export type AtcRequestKind = typeof ATC_REQUESTS[number];

export interface AtcRequestItem {
  kind: AtcRequestKind;
  title: string;
  note: string;
  enabled: boolean;
  options: Array<{ value: string; label: string }>;   // 비어 있으면 바로 요청
}

// 공항 유도로 지도 (/api/map/taxi?icao=)
export interface TaxiMap {
  icao: string;
  paths: number[][];               // [위도, 경도, 위도, 경도]
  runways: Array<{ ids: [string, string]; a: [number, number]; b: [number, number]; width: number }>;   // width: m
}

// 관제가 지시한 택시 경로. 거리는 출발점부터 m
export interface TaxiRoute {
  icao: string;
  kind: 'runway' | 'parking';
  from: string | null;             // 서 있던 주기장
  to: string;
  via: Array<{ name: string; from: number; to: number }>;
  pts: Array<[number, number]>;
  dist: number;
  holds: Array<{ runway: string; ends: [string, string]; at: number; pos: [number, number] }>;   // 건너기 전에 멈출 활주로
}

// 말로 복창하기
export interface AtcVoice {
  available: boolean;
  note: string | null;             // 쓸 수 없는 이유
  listening: boolean;
  heard: string | null;            // 지금 지시에 대해 마지막으로 들은 말
  message: string | null;
  items: Array<{ label: string; state: 'wait' | 'ok' | 'wrong'; heard: string | null }>;
}

export interface AtcState {
  ready: boolean;                 // 경로와 항법 데이터가 있어 관제를 쓸 수 있음
  message: string | null;         // 쓸 수 없는 이유, 요청 실패 이유
  callsign: string;
  stations: Array<{ role: AtcRole; label: string; name: string; freq: string }>;
  role: AtcRole | null;           // 지금 교신 중인 관제석
  station: string;
  freq: string;
  next: string | null;
  log: Array<{ who: string; text: string; mine: boolean }>;   // 오래된 것부터
  // 관제 지시(응답 대기). warn = 고도 이탈 또는 틀린 복창
  call: { en: string; ko: string; warn: 'altitude' | 'readback' | null } | null;
  // 조종사 차례이거나 기다리는 중일 때 안내
  idle: { title: string; note: string } | null;
  button: { id: number; label: string; say: string } | null;
  canUnable: boolean;
  requests: AtcRequestItem[];
  values: {
    arrival: boolean;             // true면 도착 활주로·접근을 보여 준다
    airport: string; runway: string; procedure: string;
    altitude: number | null;      // 허가 고도 (ft)
    altitudeText: string;         // 숫자가 아닐 때 (절차 고도, 착륙)
    squawk: string | null;
    qnh: number | null;
  };
  transAlt: number;
  taxi: { route: TaxiRoute; crossed: number; runway: string } | null;   // crossed: 횡단 허가를 받은 활주로 수
  voice: AtcVoice;
  // 시뮬레이터 실제값과 비교. null = 아직 읽지 못함
  radio: { com: boolean | null; squawk: boolean | null; qnh: number | null };
}

export interface AtcMessage {
  type: 'atc';
  data: AtcState;
}

// --- 메시지 ---

export interface StatusMessage {
  type: 'status';
  sim: 'connected' | 'disconnected';
  source: 'simconnect' | 'mock';
  aircraft: AircraftInfo | null;
  // 오토파일럿 조작 불가 사유 (null이면 조작 가능)
  apUnavailable: string | null;
}

export interface FlightMessage {
  type: 'flight';
  data: FlightData;
  phase: FlightPhase;
  progress: RouteProgress | null;
}

export interface RouteMessage {
  type: 'route';
  data: RouteInfo;
}

export interface AutopilotMessage {
  type: 'autopilot';
  data: AutopilotState | null;
}

export interface VoiceMessage {
  type: 'voice';
  settings: VoiceSettings;
  learning: boolean;
  family: VoiceFamily;
  pcAvailable: boolean;           // 게임 PC 음성(Windows) 사용 가능 여부
}

// 체크리스트 다음 항목 (조이스틱 버튼)
export interface ChecklistNextMessage {
  type: 'checklist.next';
}

// --- 체크리스트 자동 체크용 스위치 상태 ---
// 표준 SimVar만 쓴다. 기본 A320(Asobo) 기준이며 FBW는 일부만 맞는다 (web/checklists.ts의 fbw 표시).
// [키, SimVar, 단위]. 값은 bool이면 0/1, 그 밖은 숫자 그대로
export const SWITCH_VARS = [
  ['bat1', 'ELECTRICAL MASTER BATTERY:1', 'bool'],
  ['bat2', 'ELECTRICAL MASTER BATTERY:2', 'bool'],
  ['extPwr', 'EXTERNAL POWER ON:1', 'bool'],
  ['apuMaster', 'APU SWITCH', 'bool'],
  ['apuRpm', 'APU PCT RPM', 'percent over 100'],
  ['apuBleed', 'BLEED AIR APU', 'bool'],
  ['beacon', 'LIGHT BEACON', 'bool'],
  ['nav', 'LIGHT NAV', 'bool'],
  ['logo', 'LIGHT LOGO', 'bool'],
  ['strobe', 'LIGHT STROBE', 'bool'],
  ['landing', 'LIGHT LANDING', 'bool'],
  ['taxi', 'LIGHT TAXI', 'bool'],
  ['seatbelt', 'CABIN SEATBELTS ALERT SWITCH', 'bool'],
  ['parkBrake', 'BRAKE PARKING POSITION', 'bool'],
  ['flaps', 'FLAPS HANDLE INDEX', 'number'],
  ['gearDown', 'GEAR HANDLE POSITION', 'bool'],
  ['spoilerArm', 'SPOILERS ARMED', 'bool'],
  ['eng1', 'GENERAL ENG COMBUSTION:1', 'bool'],
  ['eng2', 'GENERAL ENG COMBUSTION:2', 'bool'],
  ['spoilerHandle', 'SPOILERS HANDLE POSITION', 'percent over 100'],
  ['apMaster', 'AUTOPILOT MASTER', 'bool'],
  ['engMode', 'TURB ENG IGNITION SWITCH EX1:1', 'number'], // 0 CRANK · 1 NORM · 2 IGN/START
  // 연료·무게 카드 (월드맵 무게 및 균형 / flyPad에서 넣은 값)
  ['totalLb', 'TOTAL WEIGHT', 'pounds'],
  ['fuelLb', 'FUEL TOTAL QUANTITY WEIGHT', 'pounds']
] as const;

// FBW A32NX 전용: 자체 L:Var와 FBW 연료 시스템 인덱스 (docs.flybywiresim.com Flight Deck API 기준, 실기 확인 필요).
// FBW일 때만 따로 요청한다
export const FBW_SWITCH_VARS = [
  ['fBat1', 'L:A32NX_OVHD_ELEC_BAT_1_PB_IS_AUTO', 'number'],
  ['fBat2', 'L:A32NX_OVHD_ELEC_BAT_2_PB_IS_AUTO', 'number'],
  ['fExtPwr', 'L:A32NX_OVHD_ELEC_EXT_PWR_PB_IS_ON', 'number'],
  ['fApuMaster', 'L:A32NX_OVHD_APU_MASTER_SW_PB_IS_ON', 'number'],
  ['fApuAvail', 'L:A32NX_OVHD_APU_START_PB_IS_AVAILABLE', 'number'],
  ['fApuBleed', 'L:A32NX_OVHD_PNEU_APU_BLEED_PB_IS_ON', 'number'],
  ['fIr1', 'L:A32NX_OVHD_ADIRS_IR_1_MODE_SELECTOR_KNOB', 'number'], // 0 OFF · 1 NAV · 2 ATT
  ['fIr2', 'L:A32NX_OVHD_ADIRS_IR_2_MODE_SELECTOR_KNOB', 'number'],
  ['fIr3', 'L:A32NX_OVHD_ADIRS_IR_3_MODE_SELECTOR_KNOB', 'number'],
  ['fAlignSec', 'L:A32NX_ADIRS_REMAINING_IR_ALIGNMENT_TIME', 'number'],
  ['fStrobe', 'L:LIGHTING_STROBE_0', 'number'],      // 0 ON · 1 AUTO · 2 OFF
  ['fLandL', 'L:LIGHTING_LANDING_2', 'number'],      // 0 ON · 1 OFF · 2 RETRACT
  ['fLandR', 'L:LIGHTING_LANDING_3', 'number'],
  ['fNose', 'L:LIGHTING_LANDING_1', 'number'],       // 0 T.O · 1 TAXI · 2 OFF
  ['fRwyTurn', 'CIRCUIT SWITCH ON:21', 'bool'],
  ['fPack1', 'L:A32NX_OVHD_COND_PACK_1_PB_IS_ON', 'number'],
  ['fPack2', 'L:A32NX_OVHD_COND_PACK_2_PB_IS_ON', 'number'],
  ['fEngBleed1', 'BLEED AIR ENGINE:1', 'bool'],
  ['fEngBleed2', 'BLEED AIR ENGINE:2', 'bool'],
  ['fPumpL1', 'FUELSYSTEM PUMP SWITCH:2', 'bool'],
  ['fPumpL2', 'FUELSYSTEM PUMP SWITCH:5', 'bool'],
  ['fPumpR1', 'FUELSYSTEM PUMP SWITCH:3', 'bool'],
  ['fPumpR2', 'FUELSYSTEM PUMP SWITCH:6', 'bool'],
  ['fPumpC1', 'FUELSYSTEM VALVE SWITCH:9', 'bool'],
  ['fPumpC2', 'FUELSYSTEM VALVE SWITCH:10', 'bool'],
  ['fHydEng1', 'L:A32NX_OVHD_HYD_ENG_1_PUMP_PB_IS_AUTO', 'number'],
  ['fHydEng2', 'L:A32NX_OVHD_HYD_ENG_2_PUMP_PB_IS_AUTO', 'number'],
  ['fHydElec', 'L:A32NX_OVHD_HYD_EPUMPB_PB_IS_AUTO', 'number'],
  ['fPtu', 'L:A32NX_OVHD_HYD_PTU_PB_IS_AUTO', 'number'],
  ['fParkBrake', 'L:A32NX_PARK_BRAKE_LEVER_POS', 'number'],
  ['fAutoBrk', 'L:A32NX_AUTOBRAKES_ARMED_MODE', 'number'], // 0 DIS · 1 LO · 2 MED · 3 MAX
  ['fAp1', 'L:A32NX_FCU_AP_1_LIGHT_ON', 'number'],
  ['fAp2', 'L:A32NX_FCU_AP_2_LIGHT_ON', 'number'],
  ['fTcas', 'L:A32NX_SWITCH_TCAS_POSITION', 'number'],    // 0 STBY · 1 TA · 2 TA/RA
  ['fXpdr', 'L:A32NX_TRANSPONDER_MODE', 'number']         // 0 STBY · 1 AUTO · 2 ON
] as const;
export type SwitchKey = typeof SWITCH_VARS[number][0] | typeof FBW_SWITCH_VARS[number][0];
export type SwitchValues = Partial<Record<SwitchKey, number>>;

export interface SwitchesMessage {
  type: 'switches';
  data: SwitchValues | null; // null = 시뮬레이터 연결 없음
  // 무게·연료 실제값 (kg). 이륙 전까지 갱신하고 이륙 후에는 마지막 값을 유지한다
  load: { fuel: number; zfw: number; tow: number } | null;
}

export type ServerMessage = StatusMessage | FlightMessage | AutopilotMessage | RouteMessage | VoiceMessage | ChecklistNextMessage | McduMessage | SwitchesMessage | AtcMessage;

// HTTP: POST /api/route 요청 본문. simbrief(사용자명/ID) 또는 dep+arr 중 하나
export interface RouteRequest {
  simbrief?: string;
  dep?: string;
  arr?: string;
}

export interface CommandMessage {
  type: 'command';
  command: Command;
}

export type ClientMessage = CommandMessage;

export const DEFAULT_PORT = 8787;
export const WS_PATH = '/ws';
