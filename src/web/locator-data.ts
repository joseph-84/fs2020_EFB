// 체크리스트 줄마다 "어디 있는지" 보여 줄 도식 데이터 (A320: FBW · 기본 기체 같은 배치).
// 실제 조종석 사진이 아니라 직접 그린 도식이다. 시안 승인 2026-12-21: https://claude.ai/artifact/Ki7CS2jYyupdMHq8g4vQXi
//
// Part = [id, 종류, x, y, w, h, 이름, 아래 글자, 지도 칸]
//   box: 구역(지도 칸) · btn: 누름 버튼 · knob: 돌리는 노브 · sw: 위아래 스위치 · lever: 레버
//   screen: 화면 · tab: 화면 속 메뉴/탭 · text: 설명 글자
export type PartKind = 'box' | 'btn' | 'knob' | 'sw' | 'lever' | 'screen' | 'tab' | 'text';
export type Part = [id: string, kind: PartKind, x: number, y: number, w: number, h: number, label?: string, sub?: string, area?: string];

export type MapId = 'ovh' | 'front' | 'screen' | 'tablet' | 'c172';
export interface Diagram { title: string; parts: Part[]; caption?: string }
export interface Panel extends Diagram { map: MapId; area: string }

export const MAPS: Record<MapId, Diagram> = {
  ovh: {
    title: '오버헤드',
    caption: '▼ 앞유리 쪽 (머리 위를 올려다본 모습)',
    parts: [
      ['adirs', 'box', 10, 10, 90, 105, 'ADIRS'], ['evac', 'box', 10, 120, 90, 60, 'EVAC · EMER'], ['gpws', 'box', 10, 185, 90, 50, 'GPWS · RCDR'], ['oxy', 'box', 10, 240, 90, 85, 'OXYGEN'],
      ['fire', 'box', 110, 10, 120, 45, 'FIRE'], ['hyd', 'box', 110, 60, 120, 40, 'HYD'], ['fuel', 'box', 110, 105, 120, 50, 'FUEL'], ['elec', 'box', 110, 160, 120, 55, 'ELEC'],
      ['aircond', 'box', 110, 220, 120, 55, 'AIR COND'], ['antiice', 'box', 110, 280, 120, 45, 'ANTI ICE · 여압'],
      ['wiper', 'box', 240, 10, 90, 150, 'WIPER · CARGO'], ['manstart', 'box', 240, 165, 90, 45, 'MAN START'], ['misc', 'box', 240, 215, 90, 110, '기타'],
      ['extlt', 'box', 10, 335, 200, 40, 'EXT LT'], ['apu', 'box', 215, 335, 55, 40, 'APU'], ['signs', 'box', 275, 335, 55, 40, 'SIGNS'], ['intlt', 'box', 10, 380, 320, 30, 'INT LT · DOME']
    ]
  },
  front: {
    title: '조종석 앞쪽',
    caption: '기장석에서 본 앞쪽',
    parts: [
      ['efisL', 'box', 14, 14, 56, 36, 'EFIS'], ['fcu', 'box', 76, 14, 188, 36, 'FCU'], ['efisR', 'box', 270, 14, 56, 36, 'EFIS'],
      ['pfdL', 'screen', 16, 66, 56, 56, 'PFD'], ['ndL', 'screen', 78, 66, 56, 56, 'ND'], ['ewd', 'screen', 142, 66, 56, 56, 'E/WD'], ['ndR', 'screen', 206, 66, 56, 56, 'ND'], ['pfdR', 'screen', 268, 66, 56, 56, 'PFD'],
      ['gear', 'box', 82, 130, 40, 55, 'GEAR'], ['sd', 'screen', 142, 128, 56, 48, 'SD'], ['abrk', 'box', 206, 130, 56, 24, 'A/BRK'],
      ['mcduL', 'box', 106, 208, 62, 58, 'MCDU'], ['mcduR', 'box', 172, 208, 62, 58, 'MCDU'], ['ecamcp', 'box', 106, 270, 128, 20, 'ECAM 버튼'],
      ['spdbrk', 'box', 106, 296, 22, 62, 'SPD'], ['thr', 'box', 134, 296, 72, 62, 'THR'], ['flaps', 'box', 212, 296, 22, 62, 'FLP'],
      ['eng', 'box', 134, 362, 72, 26, 'ENG'], ['rmp', 'box', 106, 392, 56, 24, 'XPDR'], ['trim', 'box', 166, 392, 34, 24, 'TRIM'], ['park', 'box', 204, 392, 30, 24, 'PARK'],
      ['flypad', 'box', 10, 220, 80, 100, 'flyPad'], ['stick', 'box', 10, 330, 80, 70, '사이드스틱']
    ]
  },
  screen: {
    title: '시뮬레이터 화면',
    caption: '조종석 밖, 시뮬레이터 메뉴',
    parts: [
      ['sim', 'screen', 10, 40, 320, 220, ''], ['toolbar', 'box', 14, 44, 312, 24, '툴바 (마우스를 화면 맨 위로)'], ['atcwin', 'box', 200, 90, 120, 120, 'ATC 창'],
      ['world', 'box', 10, 290, 320, 130, '월드맵 (비행 시작 전 화면)']
    ]
  },
  c172: {
    title: 'Cessna 조종석 앞쪽',
    caption: '조종석 앞쪽 (152도 비슷한 자리)',
    parts: [
      ['instr', 'box', 14, 30, 160, 120, '비행 계기', 'G1000: 왼쪽 화면 PFD'], ['eng', 'box', 14, 154, 160, 26, '엔진 · 연료 계기'],
      ['radio', 'box', 180, 30, 90, 150, '무전기 · GPS', 'G1000: MFD'], ['right', 'box', 276, 30, 54, 150, ''],
      ['key', 'box', 14, 190, 44, 30, '키'], ['master', 'box', 62, 190, 112, 30, 'MASTER · AVIONICS'], ['sws', 'box', 14, 224, 160, 26, '스위치 줄'],
      ['cb', 'box', 14, 254, 160, 22, '회로 차단기'], ['pbrk', 'box', 14, 280, 60, 24, 'PARK'],
      ['carb', 'box', 182, 190, 26, 50, 'CH'], ['thr', 'box', 212, 190, 26, 50, 'THR'], ['mix', 'box', 242, 190, 26, 50, 'MIX'], ['flaps', 'box', 276, 190, 54, 50, 'FLAPS'],
      ['yoke', 'box', 14, 312, 160, 40, '조종간'], ['pedals', 'box', 14, 358, 160, 40, '러더 페달'],
      ['trim', 'box', 200, 262, 40, 80, '트림'], ['fuelsel', 'box', 186, 352, 70, 50, '연료 선택']
    ]
  },
  tablet: {
    title: '이 EFB',
    caption: '갤럭시북 EFB 화면',
    parts: [
      ['tabs', 'box', 10, 40, 320, 30, 'FLY · MAP · ROUTE · MCDU · CHECKLIST'], ['list', 'box', 10, 80, 90, 300, '단계 목록'], ['card', 'box', 110, 80, 220, 80, '카드'], ['items', 'box', 110, 170, 220, 210, '체크 항목']
    ]
  }
};

// 세부 그림 (600 × 360)
export const PANELS: Record<string, Panel> = {
  adirs: { title: 'ADIRS', map: 'ovh', area: 'adirs', parts: [
    ['disp', 'screen', 170, 50, 260, 40, '정렬 남은 시간 · 위치'],
    ['ob1', 'btn', 120, 112, 60, 34, 'ON BAT'], ['ob3', 'btn', 270, 112, 60, 34, 'ON BAT'], ['ob2', 'btn', 420, 112, 60, 34, 'ON BAT'],
    ['ir1', 'knob', 120, 200, 60, 60, 'IR 1', 'OFF · NAV · ATT'], ['ir3', 'knob', 270, 200, 60, 60, 'IR 3', 'OFF · NAV · ATT'], ['ir2', 'knob', 420, 200, 60, 60, 'IR 2', 'OFF · NAV · ATT'],
    ['t', 'text', 300, 330, 0, 0, '왼쪽부터 IR 1 · IR 3 · IR 2 순서']
  ] },
  extlt: { title: 'EXT LT', map: 'ovh', area: 'extlt', parts: [
    ['strobe', 'sw', 28, 140, 44, 50, 'STROBE', 'ON\nAUTO\nOFF'], ['beacon', 'sw', 100, 140, 44, 50, 'BEACON', 'ON · OFF'], ['wing', 'sw', 172, 140, 44, 50, 'WING', 'ON · OFF'],
    ['navlogo', 'sw', 244, 140, 44, 50, 'NAV&LOGO', '1 · 2 · OFF'], ['rwy', 'sw', 316, 140, 44, 50, 'RWY TURN', 'ON · OFF'], ['landL', 'sw', 388, 140, 44, 50, 'LAND L', 'ON\nOFF\nRETRACT'],
    ['landR', 'sw', 460, 140, 44, 50, 'LAND R', 'ON\nOFF\nRETRACT'], ['nose', 'sw', 532, 140, 44, 50, 'NOSE', 'T.O\nTAXI\nOFF'],
    ['t', 'text', 300, 330, 0, 0, '스위치는 위가 ON, 아래로 갈수록 OFF · RETRACT']
  ] },
  signs: { title: 'SIGNS', map: 'ovh', area: 'signs', parts: [
    ['belts', 'sw', 130, 130, 60, 60, 'SEAT BELTS', 'ON · OFF'], ['smoke', 'sw', 270, 130, 60, 60, 'NO SMOKING', 'ON · AUTO · OFF'], ['emer', 'sw', 410, 130, 60, 60, 'EMER EXIT LT', 'ON · ARM · OFF']
  ] },
  antiice: { title: 'ANTI ICE · CABIN PRESS', map: 'ovh', area: 'antiice', parts: [
    ['wai', 'btn', 60, 80, 80, 56, 'WING'], ['eai1', 'btn', 160, 80, 80, 56, 'ENG 1'], ['eai2', 'btn', 260, 80, 80, 56, 'ENG 2'], ['probe', 'btn', 400, 80, 140, 56, 'PROBE/WINDOW\nHEAT', 'AUTO = 불 꺼짐'],
    ['modesel', 'btn', 60, 240, 80, 56, 'MODE SEL', 'AUTO = 불 꺼짐'], ['ldgelev', 'knob', 220, 236, 64, 64, 'LDG ELEV', '맨 왼쪽 AUTO'], ['manvs', 'sw', 360, 240, 60, 56, 'MAN V/S'], ['ditch', 'btn', 470, 240, 80, 56, 'DITCHING']
  ] },
  aircond: { title: 'AIR COND', map: 'ovh', area: 'aircond', parts: [
    ['ckpt', 'knob', 80, 50, 50, 50, 'CKPT'], ['fwd', 'knob', 180, 50, 50, 50, 'FWD CAB'], ['aft', 'knob', 280, 50, 50, 50, 'AFT CAB'], ['hotair', 'btn', 420, 46, 90, 54, 'HOT AIR'],
    ['bleed1', 'btn', 50, 150, 90, 54, 'ENG 1\nBLEED'], ['apubleed', 'btn', 255, 150, 90, 54, 'APU\nBLEED', 'ON = 파란 불'], ['bleed2', 'btn', 460, 150, 90, 54, 'ENG 2\nBLEED'],
    ['xbleed', 'knob', 270, 250, 60, 60, 'X BLEED', 'SHUT · AUTO · OPEN'],
    ['pack1', 'btn', 50, 262, 90, 54, 'PACK 1'], ['pack2', 'btn', 460, 262, 90, 54, 'PACK 2']
  ] },
  elec: { title: 'ELEC', map: 'ovh', area: 'elec', parts: [
    ['volt', 'screen', 230, 30, 140, 30, 'BAT 전압 (V)'],
    ['bat1', 'btn', 220, 90, 70, 54, 'BAT 1', 'AUTO = 불 꺼짐'], ['bat2', 'btn', 310, 90, 70, 54, 'BAT 2'], ['galy', 'btn', 460, 90, 90, 54, 'GALY & CAB'],
    ['gen1', 'btn', 40, 230, 80, 54, 'GEN 1'], ['apugen', 'btn', 180, 230, 80, 54, 'APU GEN'], ['extpwr', 'btn', 330, 230, 90, 54, 'EXT PWR', 'AVAIL 초록 → 누르면 ON'], ['gen2', 'btn', 480, 230, 80, 54, 'GEN 2']
  ] },
  apu: { title: 'APU', map: 'ovh', area: 'apu', parts: [
    ['apumaster', 'btn', 170, 120, 100, 70, 'MASTER SW', 'ON = 파란 불'], ['apustart', 'btn', 330, 120, 100, 70, 'START', 'AVAIL 초록이 켜지면 끝'],
    ['t', 'text', 300, 320, 0, 0, 'MASTER SW 먼저, 몇 초 뒤 START']
  ] },
  fuel: { title: 'FUEL', map: 'ovh', area: 'fuel', parts: [
    ['l1', 'btn', 40, 80, 60, 64, 'L TK\n1', 'OFF 불'], ['l2', 'btn', 110, 80, 60, 64, 'L TK\n2'],
    ['c1', 'btn', 200, 70, 60, 64, 'CTR\n1'], ['fmode', 'btn', 270, 70, 60, 64, 'MODE\nSEL'], ['c2', 'btn', 340, 70, 60, 64, 'CTR\n2'],
    ['xfeed', 'btn', 270, 200, 60, 64, 'X FEED', 'OPEN 불'],
    ['r1', 'btn', 440, 80, 60, 64, 'R TK\n1'], ['r2', 'btn', 510, 80, 60, 64, 'R TK\n2'],
    ['t', 'text', 300, 330, 0, 0, '버튼의 흰 OFF 글자가 꺼져 있으면 ON']
  ] },
  hyd: { title: 'HYD', map: 'ovh', area: 'hyd', parts: [
    ['heng1', 'btn', 30, 140, 80, 60, 'ENG 1\nPUMP'], ['helecb', 'btn', 140, 140, 90, 60, 'ELEC PUMP\n(BLUE)', 'AUTO'], ['ptu', 'btn', 260, 140, 80, 60, 'PTU', 'AUTO'],
    ['helecy', 'btn', 370, 140, 90, 60, 'ELEC PUMP\n(YELLOW)'], ['heng2', 'btn', 490, 140, 80, 60, 'ENG 2\nPUMP'],
    ['t', 'text', 300, 320, 0, 0, '불이 꺼져 있으면 ON · AUTO (시동 전 FAULT 불은 정상)']
  ] },
  oxy: { title: 'OXYGEN', map: 'ovh', area: 'oxy', parts: [
    ['crew', 'btn', 240, 130, 120, 70, 'CREW SUPPLY', 'OFF 불이 꺼져 있으면 ON']
  ] },
  manstart: { title: 'ENG MAN START', map: 'ovh', area: 'manstart', parts: [
    ['ms1', 'btn', 180, 130, 100, 70, 'MAN START\n1'], ['ms2', 'btn', 320, 130, 100, 70, 'MAN START\n2'],
    ['t', 'text', 300, 300, 0, 0, '불이 꺼져 있으면 OFF']
  ] },
  intlt: { title: 'INT LT', map: 'ovh', area: 'intlt', parts: [
    ['dome', 'sw', 140, 130, 60, 60, 'DOME', 'BRT · DIM · OFF'], ['integ', 'knob', 290, 130, 60, 60, 'INTEG LT'], ['annlt', 'sw', 430, 130, 60, 60, 'ANN LT', 'TEST · BRT · DIM']
  ] },
  fcu: { title: 'EFIS · FCU', map: 'front', area: 'fcu', parts: [
    ['baro', 'knob', 50, 70, 64, 64, 'BARO', '당김 STD · 누름 QNH', 'efisL'], ['fd', 'btn', 26, 200, 50, 36, 'FD', '', 'efisL'], ['ls', 'btn', 88, 200, 50, 36, 'LS', '', 'efisL'],
    ['ndmode', 'knob', 30, 280, 44, 44, 'MODE', '', 'efisL'], ['ndrange', 'knob', 96, 280, 44, 44, 'RANGE', '', 'efisL'],
    ['spdw', 'screen', 190, 40, 56, 24, '---'], ['hdgw', 'screen', 264, 40, 56, 24, '---'], ['altw', 'screen', 456, 40, 64, 24, '05000'],
    ['spd', 'knob', 190, 100, 56, 56, 'SPD'], ['hdg', 'knob', 264, 100, 56, 56, 'HDG'],
    ['ap1', 'btn', 340, 70, 46, 30, 'AP1'], ['ap2', 'btn', 396, 70, 46, 30, 'AP2'], ['athr', 'btn', 368, 112, 46, 30, 'A/THR'], ['loc', 'btn', 340, 160, 46, 30, 'LOC'], ['appr', 'btn', 396, 160, 46, 30, 'APPR'],
    ['alt', 'knob', 458, 100, 60, 60, 'ALT', '돌림 · 당김 · 누름'], ['vs', 'knob', 540, 104, 48, 48, 'V/S'],
    ['t', 'text', 380, 250, 0, 0, '왼쪽 EFIS (기장석) · 오른쪽 FCU (가운데)']
  ] },
  pfd: { title: 'PFD (왼쪽 첫 번째 화면)', map: 'front', area: 'pfdL', parts: [
    ['fma', 'screen', 190, 20, 260, 34, 'FMA: MAN FLX · SRS · RWY'], ['tape', 'screen', 60, 20, 90, 300, '속도띠'], ['v1', 'tab', 152, 60, 26, 26, '1'],
    ['fs', 'tab', 152, 110, 26, 60, 'F S ●'], ['att', 'screen', 190, 64, 260, 220, '자세계'], ['alttape', 'screen', 470, 20, 80, 300, '고도띠'],
    ['t', 'text', 300, 345, 0, 0, '속도띠 가운데 노란 줄 = 지금 속도']
  ] },
  nd: { title: 'ND (왼쪽 두 번째 화면)', map: 'front', area: 'ndL', parts: [
    ['ndscr', 'screen', 120, 20, 360, 300, '경로 · 활주로 · 거리'], ['t', 'text', 300, 345, 0, 0, '모드 · 거리는 EFIS 노브로 바꿔요']
  ] },
  ewd: { title: 'ECAM 위 화면 (E/WD)', map: 'front', area: 'ewd', parts: [
    ['n1', 'screen', 60, 20, 300, 110, 'N1 · EGT 엔진 계기'], ['fob', 'screen', 380, 20, 160, 110, 'FOB 연료 · FLAP'],
    ['memo', 'screen', 60, 150, 480, 150, 'MEMO · 경고 (T.O / LDG MEMO는 파란 글자가 없어야)']
  ] },
  sd: { title: 'ECAM 아래 화면 · ECAM 버튼', map: 'front', area: 'sd', parts: [
    ['sdscr', 'screen', 150, 10, 300, 170, '시스템 화면 (ENG · DOOR · F/CTL · ELEC …)'],
    ['bEng', 'btn', 40, 210, 56, 34, 'ENG', '', 'ecamcp'], ['bBleed', 'btn', 104, 210, 56, 34, 'BLEED', '', 'ecamcp'], ['bElec', 'btn', 168, 210, 56, 34, 'ELEC', '', 'ecamcp'], ['bHyd', 'btn', 232, 210, 56, 34, 'HYD', '', 'ecamcp'],
    ['bApu', 'btn', 296, 210, 56, 34, 'APU', '', 'ecamcp'], ['bDoor', 'btn', 360, 210, 56, 34, 'DOOR', '', 'ecamcp'], ['bFctl', 'btn', 424, 210, 56, 34, 'F/CTL', '', 'ecamcp'], ['bSts', 'btn', 488, 210, 56, 34, 'STS', '', 'ecamcp'],
    ['bTo', 'btn', 40, 280, 110, 40, 'T.O CONFIG', '', 'ecamcp'], ['bClr', 'btn', 470, 280, 74, 40, 'CLR', '', 'ecamcp']
  ] },
  mainc: { title: '메인 패널 가운데', map: 'front', area: 'abrk', parts: [
    ['gearlv', 'lever', 60, 50, 60, 220, 'GEAR', 'UP · DOWN', 'gear'],
    ['abLo', 'btn', 220, 90, 70, 50, 'LO'], ['abMed', 'btn', 300, 90, 70, 50, 'MED'], ['abMax', 'btn', 380, 90, 70, 50, 'MAX'],
    ['askid', 'sw', 480, 190, 60, 60, 'A/SKID &\nN/W STRG', 'ON · OFF'], ['bpress', 'screen', 260, 200, 150, 70, '브레이크 압력'],
    ['t', 'text', 335, 78, 0, 0, 'AUTO BRK']
  ] },
  ped: { title: '페데스탈 (추력 레버 주변)', map: 'front', area: 'thr', parts: [
    ['spdbrk', 'lever', 100, 40, 34, 170, 'SPD BRK', '당겨 올리면 ARM', 'spdbrk'],
    ['ptrim', 'lever', 180, 40, 22, 170, '트림 휠', '', 'thr'],
    ['thr1', 'lever', 232, 30, 46, 170, 'THR 1', ''], ['thr2', 'lever', 322, 30, 46, 170, 'THR 2', ''],
    ['dToga', 'text', 420, 42, 0, 0, 'TOGA'], ['dFlx', 'text', 420, 78, 0, 0, 'FLX/MCT'], ['dCl', 'text', 420, 114, 0, 0, 'CL'], ['dIdle', 'text', 420, 190, 0, 0, 'IDLE'],
    ['flapslv', 'lever', 466, 40, 34, 170, 'FLAPS', '0 · 1 · 2 · 3 · FULL', 'flaps'],
    ['eng1', 'sw', 236, 268, 38, 56, 'ENG 1', '', 'eng'], ['eng2', 'sw', 326, 268, 38, 56, 'ENG 2', '', 'eng'], ['engmode', 'knob', 420, 270, 54, 54, 'MODE', 'CRANK · NORM · IGN', 'eng']
  ] },
  pedaft: { title: '페데스탈 뒤쪽', map: 'front', area: 'rmp', parts: [
    ['xpdr', 'screen', 40, 40, 200, 50, 'XPDR 코드'], ['tcas', 'knob', 270, 40, 56, 56, 'TCAS', 'STBY · TA · TA/RA'], ['wx', 'sw', 380, 40, 56, 56, 'WX RADAR', 'ON · OFF'],
    ['rtrim', 'knob', 120, 210, 60, 60, 'RUDDER TRIM', 'RESET 버튼으로 0', 'trim'], ['park', 'knob', 400, 210, 64, 64, 'PARK BRK', '당겨서 돌리기', 'park']
  ] },
  stick: { title: '사이드스틱 · 러더 페달', map: 'front', area: 'stick', parts: [
    ['grip', 'lever', 120, 60, 70, 180, '사이드스틱', '왼쪽 창가'], ['apdisc', 'btn', 210, 60, 70, 34, 'AP 끄기', '빨간 버튼'],
    ['pedals', 'box', 340, 160, 220, 100, '러더 페달', '위쪽을 밟으면 브레이크'],
    ['t', 'text', 300, 330, 0, 0, '조이스틱 · 러더 장치가 그대로 이 역할']
  ] },
  mcdu: { title: 'MCDU', map: 'front', area: 'mcduL', parts: [
    ['scr', 'screen', 150, 12, 300, 160, 'MCDU 화면'],
    ['lsk', 'tab', 104, 22, 36, 140, 'LSK'], ['rsk', 'tab', 460, 22, 36, 140, 'RSK'],
    ['dir', 'btn', 40, 190, 80, 32, 'DIR'], ['prog', 'btn', 130, 190, 80, 32, 'PROG'], ['perf', 'btn', 220, 190, 80, 32, 'PERF'], ['init', 'btn', 310, 190, 80, 32, 'INIT'], ['data', 'btn', 400, 190, 80, 32, 'DATA'],
    ['fpln', 'btn', 40, 232, 80, 32, 'F-PLN'], ['radnav', 'btn', 130, 232, 80, 32, 'RAD NAV'], ['fuelpred', 'btn', 220, 232, 80, 32, 'FUEL PRED'], ['secf', 'btn', 310, 232, 80, 32, 'SEC F-PLN'], ['menu', 'btn', 400, 232, 80, 32, 'MENU'],
    ['airport', 'btn', 40, 274, 80, 32, 'AIRPORT'], ['next', 'btn', 130, 274, 80, 32, 'NEXT PAGE'],
    ['t', 'text', 300, 345, 0, 0, 'EFB의 MCDU 탭 키패드도 같은 키 배치']
  ] },
  flypad: { title: 'flyPad (FBW 전용)', map: 'front', area: 'flypad', parts: [
    ['mDash', 'tab', 20, 30, 110, 26, 'Dashboard'], ['mDisp', 'tab', 20, 60, 110, 26, 'Dispatch'], ['mGround', 'tab', 20, 90, 110, 26, 'Ground'], ['mPerf', 'tab', 20, 120, 110, 26, 'Performance'],
    ['mNav', 'tab', 20, 150, 110, 26, 'Navigation'], ['mAtc', 'tab', 20, 180, 110, 26, 'Online ATC'], ['mFail', 'tab', 20, 210, 110, 26, 'Failures'], ['mCheck', 'tab', 20, 240, 110, 26, 'Checklists'],
    ['mPre', 'tab', 20, 270, 110, 26, 'Presets'], ['mSet', 'tab', 20, 300, 110, 26, 'Settings'],
    ['quick', 'tab', 470, 6, 110, 22, 'Quick Controls'], ['content', 'screen', 145, 36, 440, 300, '']
  ] },
  toolbar: { title: '시뮬레이터 툴바', map: 'screen', area: 'toolbar', parts: [
    ['tMark', 'tab', 30, 14, 60, 32, '마커'], ['tAtc', 'tab', 98, 14, 60, 32, 'ATC'], ['tCheck', 'tab', 166, 14, 60, 32, '체크리스트'], ['tWb', 'tab', 234, 14, 60, 32, '무게·균형'],
    ['tCam', 'tab', 302, 14, 60, 32, '카메라'], ['tWx', 'tab', 370, 14, 60, 32, '날씨'], ['tVfr', 'tab', 438, 14, 60, 32, 'VFR 지도'], ['tNav', 'tab', 506, 14, 60, 32, '내비로그'],
    ['win', 'screen', 110, 80, 380, 260, '']
  ] },
  worldmap: { title: '월드맵 (비행 시작 전)', map: 'screen', area: 'world', parts: [
    ['wDep', 'tab', 40, 30, 150, 34, '출발'], ['wArr', 'tab', 410, 30, 150, 34, '도착'], ['wPlan', 'tab', 200, 30, 200, 34, '비행 계획 · 불러오기'],
    ['wMap', 'screen', 40, 80, 520, 200, '지도'], ['wFly', 'tab', 440, 296, 120, 40, '비행']
  ] },
  // Cessna 172 (FS2020 기본 G1000 · 클래식, 152도 같은 자리에 비슷하게 있다)
  cSw: { title: '왼쪽 아래 스위치 패널', map: 'c172', area: 'master', parts: [
    ['key', 'knob', 50, 60, 70, 70, 'IGNITION 키', 'OFF · R · L · BOTH · START', 'key'],
    ['master', 'btn', 170, 60, 100, 70, 'MASTER\nALT | BAT', '빨간 두 칸 스위치'], ['avionics', 'btn', 300, 60, 100, 70, 'AVIONICS\nBUS 1 | 2'],
    ['fpump', 'sw', 30, 200, 44, 50, 'FUEL PUMP', '', 'sws'], ['bcn', 'sw', 100, 200, 44, 50, 'BCN', '', 'sws'], ['land', 'sw', 170, 200, 44, 50, 'LAND', '', 'sws'],
    ['taxi', 'sw', 240, 200, 44, 50, 'TAXI', '', 'sws'], ['nav', 'sw', 310, 200, 44, 50, 'NAV', '', 'sws'], ['strobe', 'sw', 380, 200, 44, 50, 'STROBE', '', 'sws'],
    ['pitot', 'sw', 450, 200, 44, 50, 'PITOT HT', '', 'sws'],
    ['cb', 'tab', 30, 296, 470, 34, '회로 차단기 줄 (튀어나온 것이 없으면 IN)', '', 'cb'],
    ['t', 'text', 300, 280, 0, 0, '스위치는 위 ON / 아래 OFF']
  ] },
  cPwr: { title: '가운데 아래 · 출력 레버', map: 'c172', area: 'thr', parts: [
    ['park', 'knob', 30, 240, 56, 56, 'PARK BRAKE', '당겨서 돌리기', 'pbrk'],
    ['carb', 'lever', 140, 40, 34, 160, 'CARB HEAT', '당김 = ON', 'carb'], ['thr', 'lever', 230, 40, 40, 160, 'THROTTLE', '밀면 출력 ↑'],
    ['mix', 'lever', 320, 40, 34, 160, 'MIXTURE', '빨강 · 밀면 RICH', 'mix'],
    ['flapsw', 'sw', 470, 50, 50, 150, 'FLAPS', 'UP · 10 · 20 · 30', 'flaps'],
    ['t', 'text', 300, 335, 0, 0, 'G1000(연료 분사식)에는 CARB HEAT가 없어요']
  ] },
  cInstr: { title: '비행 계기', map: 'c172', area: 'instr', parts: [
    ['asi', 'screen', 40, 30, 110, 110, '속도계'], ['ai', 'screen', 170, 30, 110, 110, '자세계'], ['alt', 'screen', 300, 30, 110, 110, '고도계'],
    ['tc', 'screen', 40, 170, 110, 110, '선회계'], ['hdg', 'screen', 170, 170, 110, 110, '방향계'], ['vsi', 'screen', 300, 170, 110, 110, '승강계'],
    ['baro', 'knob', 460, 70, 44, 44, 'BARO', '고도계 아래 노브'], ['hdgknob', 'knob', 460, 200, 44, 44, 'HDG', '방향계 노브'],
    ['t', 'text', 300, 330, 0, 0, 'G1000 기체는 왼쪽 화면 PFD의 같은 자리 (BARO는 화면 오른쪽 아래 노브)']
  ] },
  cEng: { title: '엔진 · 연료 계기', map: 'c172', area: 'eng', parts: [
    ['rpm', 'screen', 40, 40, 150, 110, 'RPM'], ['oil', 'screen', 210, 40, 150, 110, 'OIL PRESS · TEMP'], ['fuelq', 'screen', 380, 40, 180, 110, 'FUEL L · R'],
    ['etc', 'screen', 40, 180, 320, 70, 'EGT · VAC · AMP'],
    ['t', 'text', 300, 320, 0, 0, 'G1000 기체는 MFD 왼쪽의 엔진 띠']
  ] },
  cRadio: { title: '무전기 · GPS · 트랜스폰더', map: 'c172', area: 'radio', parts: [
    ['audio', 'tab', 60, 20, 480, 30, '오디오 패널 (COM1 · COM2 선택)'], ['gps', 'screen', 60, 60, 480, 120, 'COM · NAV · GPS (G1000: MFD 위 주파수 칸)'],
    ['ap', 'tab', 60, 192, 480, 34, '오토파일럿 (KAP 140 · G1000 GFC 700)'],
    ['xpdr', 'screen', 60, 250, 340, 50, 'XPDR 코드'], ['xmode', 'knob', 450, 252, 56, 56, 'XPDR 모드', 'OFF · SBY · ON · ALT'],
    ['t', 'text', 300, 345, 0, 0, 'G1000 트랜스폰더는 PFD 아래 XPDR 소프트키']
  ] },
  cFloor: { title: '바닥 · 좌석 사이', map: 'c172', area: 'fuelsel', parts: [
    ['trimw', 'lever', 110, 30, 40, 200, 'ELEVATOR TRIM', '앞으로 = 기수 내림', 'trim'], ['tomark', 'tab', 160, 120, 70, 26, 'T/O 표시', '', 'trim'],
    ['sel', 'knob', 320, 150, 90, 90, 'FUEL SELECTOR', 'LEFT · BOTH · RIGHT'], ['shut', 'btn', 470, 160, 70, 60, 'FUEL\nSHUTOFF', '밀어 넣으면 ON']
  ] },
  cYoke: { title: '조종간 · 러더 페달', map: 'c172', area: 'yoke', parts: [
    ['yoke', 'box', 80, 60, 200, 90, 'YOKE (조종간)', '조이스틱이 이 역할', 'yoke'],
    ['pedals', 'box', 340, 160, 220, 100, '러더 페달', '위쪽을 밟으면 브레이크', 'pedals'],
    ['t', 'text', 300, 320, 0, 0, '조이스틱 · 러더 장치가 그대로 이 역할']
  ] },
  cExt: { title: '밖에서 본 비행기', map: 'screen', area: 'sim', parts: [
    ['prop', 'tab', 250, 14, 100, 30, '프로펠러'], ['body', 'box', 260, 50, 80, 280, '동체'],
    ['wl', 'box', 40, 110, 210, 60, '왼쪽 날개 · 연료 탱크'], ['wr', 'box', 350, 110, 210, 60, '오른쪽 날개 · 연료 탱크'], ['tail', 'box', 200, 300, 200, 40, '꼬리 날개']
  ] },
  efb: { title: '이 EFB의 CHECKLIST 탭', map: 'tablet', area: 'card', parts: [
    ['eCard', 'box', 60, 40, 480, 110, 'FUEL & LOAD 카드: FUEL PLAN · IN SIM · TOW'], ['eItems', 'box', 60, 170, 480, 160, '체크 항목']
  ] }
};

// 줄에서 가리킬 곳: 세부 그림 + 강조할 부품 (+ 다음에 누를 부품) + 화면 속 추가 그림
export interface Spot {
  id?: string;      // SPOTS의 키 (아래에서 채움). FS2020 화면(locator-photos.ts)을 찾을 때 쓴다
  p: string;
  on: string[];
  on2?: string[];
  where: string;
  how: string;
  extra?: Part[];
}

const FP_GROUND_TABS: Part[] = [
  ['gServ', 'tab', 160, 46, 96, 28, 'Services'], ['gFuel', 'tab', 264, 46, 96, 28, 'Fuel'], ['gPay', 'tab', 368, 46, 96, 28, 'Payload'], ['gPush', 'tab', 472, 46, 100, 28, 'Pushback']
];
const ATC_MENU: Part[] = [
  ['a1', 'tab', 130, 100, 340, 32, '1  출발 허가 (IFR) 요청'], ['a2', 'tab', 130, 140, 340, 32, '2  택시 · 이륙 허가 요청'], ['a3', 'tab', 130, 180, 340, 32, '3  ATIS · 주파수'],
  ['a4', 'tab', 130, 220, 340, 32, '4  지상 서비스 (연료 · 전원 · 문 · 푸시백)'], ['a5', 'tab', 130, 260, 340, 32, '…  번호를 누르거나 키보드 숫자']
];
const WB_WIN: Part[] = [['wbFuel', 'tab', 130, 100, 110, 32, '연료'], ['wbLoad', 'tab', 250, 100, 110, 32, '탑재'], ['wbT', 'text', 300, 230, 0, 0, '슬라이더나 숫자로 kg 맞추기']];

const OVH_ROW = '오버헤드';
export const SPOTS: Record<string, Spot> = {
  // 오버헤드
  'adirs.ir': { p: 'adirs', on: ['ir1', 'ir3', 'ir2'], where: `${OVH_ROW} 맨 왼쪽 위 · ADIRS`, how: '아래 노브 3개를 한 칸씩 돌려요. 왼쪽부터 IR 1 · 3 · 2 순서예요.' },
  'adirs.align': { p: 'adirs', on: ['disp'], where: `${OVH_ROW} 맨 왼쪽 위 · ADIRS 창`, how: '창의 남은 시간이 0이 되면 정렬 끝. 오래 걸리면 flyPad 맨 위 Quick Controls → Align ADIRS.' },
  'adirs.onbat': { p: 'adirs', on: ['ob1', 'ob3', 'ob2'], where: `${OVH_ROW} 맨 왼쪽 위 · ADIRS`, how: 'ADIRS 글자 바로 아래 ON BAT 불이 꺼져 있으면 돼요.' },
  'extlt.strobe': { p: 'extlt', on: ['strobe'], where: `${OVH_ROW} 맨 아래 줄 왼쪽 · EXT LT`, how: '맨 왼쪽 스위치 · 위 ON / 가운데 AUTO / 아래 OFF' },
  'extlt.beacon': { p: 'extlt', on: ['beacon'], where: `${OVH_ROW} 맨 아래 줄 왼쪽 · EXT LT`, how: '왼쪽에서 두 번째 스위치 · 위 ON / 아래 OFF' },
  'extlt.wing': { p: 'extlt', on: ['wing'], where: `${OVH_ROW} 맨 아래 줄 왼쪽 · EXT LT`, how: '왼쪽에서 세 번째 스위치' },
  'extlt.navlogo': { p: 'extlt', on: ['navlogo'], where: `${OVH_ROW} 맨 아래 줄 왼쪽 · EXT LT`, how: '왼쪽에서 네 번째 스위치 · 1이나 2면 ON, 맨 아래 OFF' },
  'extlt.rwy': { p: 'extlt', on: ['rwy'], where: `${OVH_ROW} 맨 아래 줄 왼쪽 · EXT LT`, how: '가운데 RWY TURN OFF 스위치' },
  'extlt.land': { p: 'extlt', on: ['landL', 'landR'], where: `${OVH_ROW} 맨 아래 줄 왼쪽 · EXT LT`, how: '오른쪽에서 2 · 3번째 스위치 두 개 · 위 ON / 가운데 OFF / 아래 RETRACT' },
  'extlt.nose': { p: 'extlt', on: ['nose'], where: `${OVH_ROW} 맨 아래 줄 왼쪽 · EXT LT`, how: '맨 오른쪽 스위치 · 위 T.O / 가운데 TAXI / 아래 OFF' },
  'extlt.noserwy': { p: 'extlt', on: ['rwy', 'nose'], where: `${OVH_ROW} 맨 아래 줄 왼쪽 · EXT LT`, how: 'RWY TURN OFF와 NOSE 스위치' },
  'signs.belts': { p: 'signs', on: ['belts'], where: `${OVH_ROW} 맨 아래 줄 오른쪽 · SIGNS`, how: '왼쪽 SEAT BELTS 스위치' },
  'signs.smoke': { p: 'signs', on: ['smoke'], where: `${OVH_ROW} 맨 아래 줄 오른쪽 · SIGNS`, how: '가운데 NO SMOKING 스위치' },
  'signs.emer': { p: 'signs', on: ['emer'], where: `${OVH_ROW} 맨 아래 줄 오른쪽 · SIGNS`, how: '오른쪽 EMER EXIT LT 스위치' },
  'signs.emersmoke': { p: 'signs', on: ['smoke', 'emer'], where: `${OVH_ROW} 맨 아래 줄 오른쪽 · SIGNS`, how: 'NO SMOKING · EMER EXIT LT 스위치 두 개' },
  'antiice.all': { p: 'antiice', on: ['wai', 'eai1', 'eai2'], where: `${OVH_ROW} 가운데 줄 아래 · ANTI ICE`, how: '버튼에 파란 ON 불이 없으면 OFF' },
  'antiice.eng': { p: 'antiice', on: ['eai1', 'eai2'], where: `${OVH_ROW} 가운데 줄 아래 · ANTI ICE`, how: 'ENG 1 · ENG 2 버튼 · 누르면 파란 ON' },
  'antiice.probe': { p: 'antiice', on: ['probe'], where: `${OVH_ROW} 가운데 줄 아래 · ANTI ICE`, how: '불이 꺼져 있으면 AUTO' },
  'press.mode': { p: 'antiice', on: ['modesel', 'ldgelev'], where: `${OVH_ROW} 가운데 줄 아래 · CABIN PRESS`, how: 'MODE SEL 불 꺼짐 · LDG ELEV 노브 맨 왼쪽(AUTO)' },
  'air.packs': { p: 'aircond', on: ['pack1', 'pack2'], where: `${OVH_ROW} 가운데 줄 · AIR COND`, how: '아래 양쪽 PACK 1 · 2 · OFF 불이 꺼져 있으면 ON' },
  'air.hot': { p: 'aircond', on: ['hotair'], where: `${OVH_ROW} 가운데 줄 · AIR COND`, how: '오른쪽 위 HOT AIR · OFF 불 꺼짐 = ON' },
  'air.bleed': { p: 'aircond', on: ['bleed1', 'bleed2'], where: `${OVH_ROW} 가운데 줄 · AIR COND`, how: '가운데 줄 양쪽 ENG 1 · 2 BLEED · OFF 불 꺼짐 = ON' },
  'air.xbleed': { p: 'aircond', on: ['xbleed'], where: `${OVH_ROW} 가운데 줄 · AIR COND`, how: '가운데 아래 X BLEED 노브를 가운데(AUTO)로' },
  'air.apubleed': { p: 'aircond', on: ['apubleed'], where: `${OVH_ROW} 가운데 줄 · AIR COND`, how: '가운데 APU BLEED 버튼 · 파란 ON 불 = ON' },
  'elec.bat': { p: 'elec', on: ['bat1', 'bat2'], where: `${OVH_ROW} 가운데 줄 · ELEC`, how: '위쪽 BAT 1 · 2 · 전압을 본 뒤 누르면 OFF 불이 꺼짐 (AUTO)' },
  'elec.ext': { p: 'elec', on: ['extpwr'], where: `${OVH_ROW} 가운데 줄 · ELEC`, how: 'EXT PWR 버튼 · 초록 AVAIL일 때 누르면 파란 ON' },
  'elec.gen': { p: 'elec', on: ['gen1', 'gen2', 'galy'], where: `${OVH_ROW} 가운데 줄 · ELEC`, how: 'GEN 1 · 2 · GALY & CAB 버튼에 FAULT · OFF 불이 없으면 돼요' },
  'apu.master': { p: 'apu', on: ['apumaster'], where: `${OVH_ROW} 맨 아래 줄 가운데 · APU`, how: '왼쪽 MASTER SW · 파란 ON 불' },
  'apu.start': { p: 'apu', on: ['apustart'], where: `${OVH_ROW} 맨 아래 줄 가운데 · APU`, how: '오른쪽 START · 약 1분 뒤 초록 AVAIL' },
  'apu.both': { p: 'apu', on: ['apumaster'], on2: ['apustart'], where: `${OVH_ROW} 맨 아래 줄 가운데 · APU`, how: 'MASTER SW → START 순서' },
  'apu.off': { p: 'apu', on: ['apumaster'], where: `${OVH_ROW} 맨 아래 줄 가운데 · APU`, how: 'APU BLEED(AIR COND 가운데)를 먼저 끄고 MASTER SW를 눌러 끄기' },
  'fuel.l': { p: 'fuel', on: ['l1', 'l2'], where: `${OVH_ROW} 가운데 줄 위에서 세 번째 · FUEL`, how: '왼쪽 버튼 두 개 · 흰 OFF 글자가 꺼지게' },
  'fuel.c': { p: 'fuel', on: ['c1', 'c2'], where: `${OVH_ROW} 가운데 줄 위에서 세 번째 · FUEL`, how: '위 가운데 줄 양쪽 두 개 (가운데 MODE SEL은 그대로)' },
  'fuel.r': { p: 'fuel', on: ['r1', 'r2'], where: `${OVH_ROW} 가운데 줄 위에서 세 번째 · FUEL`, how: '오른쪽 버튼 두 개 · 흰 OFF 글자가 꺼지게' },
  'fuel.mode': { p: 'fuel', on: ['fmode'], where: `${OVH_ROW} 가운데 줄 위에서 세 번째 · FUEL`, how: '가운데 MODE SEL · 불이 꺼져 있으면 AUTO' },
  'fuel.xfeed': { p: 'fuel', on: ['xfeed'], where: `${OVH_ROW} 가운데 줄 위에서 세 번째 · FUEL`, how: '가운데 아래 X FEED · OPEN 불이 꺼져 있으면 OFF' },
  'fuel.all': { p: 'fuel', on: ['l1', 'l2', 'c1', 'c2', 'r1', 'r2'], where: `${OVH_ROW} 가운데 줄 위에서 세 번째 · FUEL`, how: '펌프 버튼 6개 · 누르면 흰 OFF 글자가 켜짐' },
  'hyd.eng': { p: 'hyd', on: ['heng1', 'heng2'], where: `${OVH_ROW} 가운데 줄 위에서 두 번째 · HYD`, how: '양쪽 끝 ENG 1 · 2 PUMP' },
  'hyd.elec': { p: 'hyd', on: ['helecb', 'ptu'], where: `${OVH_ROW} 가운데 줄 위에서 두 번째 · HYD`, how: 'BLUE ELEC PUMP · PTU · 불이 꺼져 있으면 AUTO' },
  'oxy.crew': { p: 'oxy', on: ['crew'], where: `${OVH_ROW} 왼쪽 줄 아래 · OXYGEN`, how: 'CREW SUPPLY 버튼 · 흰 OFF 불이 꺼져 있으면 ON' },
  'eng.manstart': { p: 'manstart', on: ['ms1', 'ms2'], where: `${OVH_ROW} 오른쪽 줄 · ENG MAN START`, how: '버튼 두 개에 불이 없으면 OFF' },
  'intlt.dome': { p: 'intlt', on: ['dome', 'integ'], where: `${OVH_ROW} 맨 아래 · INT LT`, how: 'DOME 스위치 · INTEG LT 노브 (밤에만)' },
  // 앞쪽
  'efis.baro': { p: 'fcu', on: ['baro'], where: '앞유리 아래 긴 패널 맨 왼쪽 · EFIS', how: '노브를 돌려 숫자 맞추기 · 당기면 STD, 누르면 QNH' },
  'efis.fd': { p: 'fcu', on: ['fd'], where: '앞유리 아래 긴 패널 맨 왼쪽 · EFIS', how: 'FD 버튼 · 초록 불 = ON (부기장 쪽도 같은 버튼)' },
  'efis.ls': { p: 'fcu', on: ['ls'], where: '앞유리 아래 긴 패널 맨 왼쪽 · EFIS', how: 'LS 버튼 · 초록 불 = ON, PFD에 ILS 표시' },
  'efis.nd': { p: 'fcu', on: ['ndmode', 'ndrange'], where: '앞유리 아래 긴 패널 맨 왼쪽 · EFIS', how: 'MODE 노브 ARC · RANGE 노브 10' },
  'fcu.alt': { p: 'fcu', on: ['alt', 'altw'], where: '앞유리 아래 긴 패널 가운데 · FCU 오른쪽', how: 'ALT 노브를 돌려 숫자 맞추기 · 당기면 바로 그 고도로, 누르면 계획대로' },
  'fcu.ap1': { p: 'fcu', on: ['ap1'], where: '앞유리 아래 긴 패널 가운데 · FCU', how: 'AP1 버튼 · 초록 불 = ON' },
  'fcu.ap': { p: 'fcu', on: ['ap1', 'ap2'], where: '앞유리 아래 긴 패널 가운데 · FCU', how: 'AP1 · AP2 버튼 불이 꺼지면 OFF · 사이드스틱 빨간 버튼으로도' },
  'fcu.appr': { p: 'fcu', on: ['appr'], where: '앞유리 아래 긴 패널 가운데 · FCU', how: 'APPR 버튼 · PFD 위 FMA에 LOC · G/S' },
  'pfd.tape': { p: 'pfd', on: ['tape'], where: '왼쪽 첫 번째 화면 PFD · 왼쪽 세로 띠', how: '속도띠 가운데 노란 줄이 지금 속도' },
  'pfd.v1': { p: 'pfd', on: ['v1'], where: '왼쪽 첫 번째 화면 PFD · 속도띠 옆', how: '파란 1 표시가 노란 줄에 닿으면 V1' },
  'pfd.fma': { p: 'pfd', on: ['fma'], where: '왼쪽 첫 번째 화면 PFD · 맨 위 줄', how: 'FMA: 맨 위 글자 줄 · LVR CLB가 깜빡이면 추력 레버를 CL 칸으로' },
  'nd.scr': { p: 'nd', on: ['ndscr'], where: '왼쪽 두 번째 화면 ND', how: '경로 · 활주로 번호 · 다음 지점을 확인' },
  'ecam.memo': { p: 'ewd', on: ['memo'], where: '가운데 위 화면 E/WD · 아래쪽', how: 'MEMO에 파란 글자(할 일)가 남아 있지 않으면 돼요' },
  'ecam.eng': { p: 'ewd', on: ['n1'], where: '가운데 위 화면 E/WD · 위쪽', how: 'N1 · EGT 바늘이 멈추고 빨간 · 주황 표시가 없으면 돼요' },
  'ecam.door': { p: 'sd', on: ['bDoor'], on2: ['sdscr'], where: '페데스탈 맨 앞 · ECAM 버튼', how: 'DOOR 버튼 → 아래 화면의 문이 모두 초록' },
  'ecam.sts': { p: 'sd', on: ['bSts'], on2: ['sdscr'], where: '페데스탈 맨 앞 · ECAM 버튼', how: 'STS 버튼 → 아래 화면 STATUS 확인' },
  'ecam.toconfig': { p: 'sd', on: ['bTo'], where: '페데스탈 맨 앞 · ECAM 버튼 왼쪽 아래', how: 'T.O CONFIG 버튼 · 위 화면 MEMO에 T.O CONFIG NORMAL' },
  'main.abrk': { p: 'mainc', on: ['abLo', 'abMed', 'abMax'], where: '메인 패널 가운데 · AUTO BRK', how: 'LO · MED · MAX 버튼 · 누른 버튼에 파란 불' },
  'main.askid': { p: 'mainc', on: ['askid'], where: '메인 패널 가운데 · 기어 레버 오른쪽', how: 'A/SKID & N/W STRG 스위치 ON' },
  'main.gear': { p: 'mainc', on: ['gearlv'], where: '메인 패널 가운데 왼쪽 · GEAR 레버', how: '바퀴 모양 레버 · 위 UP / 아래 DOWN (조이스틱 버튼이 있으면 그걸로)' },
  'main.brakes': { p: 'stick', on: ['pedals'], where: '발 밑 러더 페달', how: '페달 위쪽을 살짝 밟아 브레이크 확인' },
  'ped.thr': { p: 'ped', on: ['thr1', 'thr2'], where: '가운데 페데스탈 · 큰 레버 두 개', how: '앞에서부터 TOGA · FLX/MCT · CL · IDLE 칸 (스로틀 장치를 쓰면 그 칸 위치)' },
  'ped.eng': { p: 'ped', on: ['eng1', 'eng2'], where: '가운데 페데스탈 · 추력 레버 바로 아래', how: '위 ON / 아래 OFF · 당겨서 넘기기' },
  'ped.eng1': { p: 'ped', on: ['eng1'], where: '가운데 페데스탈 · 추력 레버 바로 아래', how: '왼쪽 ENG 1 스위치를 위(ON)로' },
  'ped.eng2': { p: 'ped', on: ['eng2'], where: '가운데 페데스탈 · 추력 레버 바로 아래', how: '오른쪽 ENG 2 스위치를 위(ON)로' },
  'ped.mode': { p: 'ped', on: ['engmode'], where: '가운데 페데스탈 · ENG 스위치 오른쪽', how: 'MODE 노브 · 왼쪽 CRANK / 가운데 NORM / 오른쪽 IGN/START' },
  'ped.spd': { p: 'ped', on: ['spdbrk'], where: '가운데 페데스탈 왼쪽 · SPEED BRAKE 레버', how: '맨 아래가 RET · 당겨 올리면 GND SPOILERS ARM' },
  'ped.flaps': { p: 'ped', on: ['flapslv'], where: '가운데 페데스탈 오른쪽 · FLAPS 레버', how: '당겨 올리고 칸을 옮겨요 · 0 · 1 · 2 · 3 · FULL' },
  'ped.ptrim': { p: 'ped', on: ['ptrim'], where: '가운데 페데스탈 · 추력 레버 옆 트림 휠', how: '휠을 돌려 PERF TAKE OFF의 THS 값으로 (기본 기체는 자동)' },
  'ped.xpdr': { p: 'pedaft', on: ['xpdr'], where: '가운데 페데스탈 뒤쪽 · XPDR', how: '숫자 키로 스쿽 코드 4자리' },
  'ped.tcas': { p: 'pedaft', on: ['xpdr', 'tcas'], where: '가운데 페데스탈 뒤쪽 · XPDR · TCAS', how: 'TCAS 노브 · STBY / TA / TA/RA' },
  'ped.wx': { p: 'pedaft', on: ['wx'], where: '가운데 페데스탈 뒤쪽 · WX RADAR', how: 'WX RADAR 스위치' },
  'ped.rtrim': { p: 'pedaft', on: ['rtrim'], where: '가운데 페데스탈 맨 뒤 · RUDDER TRIM', how: '창에 0.0 · 아니면 RESET 버튼' },
  'ped.park': { p: 'pedaft', on: ['park'], where: '가운데 페데스탈 맨 뒤 · PARK BRK', how: '손잡이를 당겨서 돌리기 · 위 ON / 아래 OFF (조이스틱 버튼이 있으면 그걸로)' },
  'stick.rotate': { p: 'stick', on: ['grip'], where: '조이스틱 (사이드스틱)', how: '천천히 당겨 피치 약 15° (초당 3° 정도)' },
  'stick.fctl': { p: 'stick', on: ['grip', 'pedals'], where: '조이스틱 · 러더', how: '4방향 끝까지 · 러더 양쪽 끝까지 · ECAM F/CTL 화면에서 확인' },
  // MCDU
  'mcdu.init': { p: 'mcdu', on: ['init'], where: '페데스탈 맨 앞 MCDU · EFB MCDU 탭', how: 'INIT 키 → INIT A 페이지 (EFB MCDU 탭 자동 입력도 가능)' },
  'mcdu.initb': { p: 'mcdu', on: ['init'], on2: ['next'], where: '페데스탈 맨 앞 MCDU · EFB MCDU 탭', how: 'INIT 키 → NEXT PAGE → INIT B' },
  'mcdu.fpln': { p: 'mcdu', on: ['fpln'], where: '페데스탈 맨 앞 MCDU · EFB MCDU 탭', how: 'F-PLN 키 · 출발 공항 줄의 LSK로 SID, 도착 공항 줄로 STAR · 접근' },
  'mcdu.radnav': { p: 'mcdu', on: ['radnav'], where: '페데스탈 맨 앞 MCDU', how: 'RAD NAV 키 · ILS · VOR 주파수' },
  'mcdu.perf': { p: 'mcdu', on: ['perf'], where: '페데스탈 맨 앞 MCDU · EFB MCDU 탭', how: 'PERF 키 → TAKE OFF 페이지 · NEXT PHASE로 CLB · CRZ · APPR' },
  'mcdu.appr': { p: 'mcdu', on: ['perf'], on2: ['lsk'], where: '페데스탈 맨 앞 MCDU', how: 'PERF 키 → 왼쪽 아래 ACTIVATE APPR PHASE → CONFIRM' },
  'mcdu.minimum': { p: 'mcdu', on: ['perf'], where: '페데스탈 맨 앞 MCDU · PERF APPR', how: 'PERF APPR 페이지의 MDA(BARO) 또는 DH(RADIO)에 입력 · PFD에 표시' },
  'mcdu.fuelpred': { p: 'mcdu', on: ['fuelpred'], where: '페데스탈 맨 앞 MCDU', how: 'FUEL PRED 키 · 도착 연료 · EXTRA' },
  // 화면
  'fp.ofp': { p: 'flypad', on: ['mDash'], where: '왼쪽 창가 태블릿 flyPad · Dashboard', how: '왼쪽 맨 위 아이콘(Dashboard) → Import SimBrief Data. flyPad 설정에 SimBrief 아이디가 있어야 해요 (MCDU에는 따로 넣어요)',
    extra: [['xOfp', 'tab', 200, 120, 330, 40, 'Import SimBrief Data']] },
  'fp.fuel': { p: 'flypad', on: ['mGround'], on2: ['gFuel'], where: '왼쪽 창가 태블릿 flyPad · Ground → Fuel', how: '왼쪽 트럭 아이콘(Ground) → 위 Fuel 탭 → 아래 막대나 숫자 칸으로 목표량 → 오른쪽 ▶ (Refuel Time: Instant · Fast · Real)',
    extra: [...FP_GROUND_TABS, ['xFuel', 'tab', 200, 140, 330, 40, '목표량 kg  ▶']] },
  'fp.payload': { p: 'flypad', on: ['mGround'], on2: ['gPay'], where: '왼쪽 창가 태블릿 flyPad · Ground → Payload', how: '왼쪽 트럭 아이콘(Ground) → 위 Payload 탭 → Planned 칸에 승객 · 화물 → 아래 파란 탑승 버튼 (Boarding Time: Instant · Fast · Real)',
    extra: [...FP_GROUND_TABS, ['xPay', 'tab', 200, 140, 330, 40, '승객 · 화물 → 탑승 버튼']] },
  'fp.services': { p: 'flypad', on: ['mGround'], on2: ['gServ'], where: '왼쪽 창가 태블릿 flyPad · Ground → Services', how: '왼쪽 트럭 아이콘(Ground) → 위 Services 탭 → Ground Power Unit · Wheel Chocks (켜지면 초록). 문 · 연료차 · 탑승교도 여기',
    extra: [...FP_GROUND_TABS, ['xGpu', 'tab', 200, 120, 330, 34, 'Ground Power Unit'], ['xDoor', 'tab', 200, 162, 330, 34, 'Wheel Chocks · Door Fwd']] },
  'fp.push': { p: 'flypad', on: ['mGround'], on2: ['gPush'], where: '왼쪽 창가 태블릿 flyPad · Ground → Pushback', how: 'Ground → Pushback → Call Tug → 방향 · 속도 (끝나면 Release Tug)',
    extra: [...FP_GROUND_TABS, ['xTug', 'tab', 200, 140, 330, 40, 'Call / Release Tug']] },
  'tb.fuel': { p: 'toolbar', on: ['tWb'], on2: ['wbFuel'], where: '화면 맨 위 툴바 (마우스를 위로)', how: '무게 및 균형 → 연료 탭', extra: WB_WIN },
  'tb.payload': { p: 'toolbar', on: ['tWb'], on2: ['wbLoad'], where: '화면 맨 위 툴바 (마우스를 위로)', how: '무게 및 균형 → 탑재 탭 · 승객 · 화물 무게', extra: WB_WIN },
  'atc.clr': { p: 'toolbar', on: ['tAtc'], on2: ['a1', 'a2'], where: '화면 맨 위 툴바 → ATC 창', how: 'ATC 창에서 요청 → 관제 답을 듣고 다시 읽기(번호 누르기)', extra: ATC_MENU },
  'atc.atis': { p: 'toolbar', on: ['tAtc'], on2: ['a3'], where: '화면 맨 위 툴바 → ATC 창', how: 'ATC 창 → 도착 공항 ATIS 듣기 (QNH · 활주로)', extra: ATC_MENU },
  'atc.ground': { p: 'toolbar', on: ['tAtc'], on2: ['a4'], where: '화면 맨 위 툴바 → ATC 창', how: 'ATC 창 → 지상 서비스 (연료 · 지상 전원 · 문 · 푸시백)', extra: ATC_MENU },
  'world.pln': { p: 'worldmap', on: ['wPlan'], where: '월드맵 (비행 시작 전 화면)', how: '비행 계획 → 불러오기로 .PLN 선택 (EFB ROUTE 탭에서 저장한 파일)' },
  // Cessna
  'c.key': { p: 'cSw', on: ['key'], where: '계기판 왼쪽 아래 · 열쇠', how: '키를 돌려요: OFF · R · L · BOTH · START (시동은 START에서 잡고 있다가 걸리면 놓기)' },
  'c.master': { p: 'cSw', on: ['master'], where: '계기판 왼쪽 아래 · 빨간 MASTER', how: 'ALT · BAT 두 칸을 함께 위(ON)로' },
  'c.avionics': { p: 'cSw', on: ['avionics'], where: '계기판 왼쪽 아래 · MASTER 오른쪽', how: 'AVIONICS BUS 1 · 2 (시동할 때는 OFF, 시동 뒤 ON)' },
  'c.bcn': { p: 'cSw', on: ['bcn'], where: '계기판 왼쪽 아래 · 스위치 줄', how: 'BCN 스위치를 위(ON)로' },
  'c.lights': { p: 'cSw', on: ['land', 'taxi', 'nav', 'strobe'], where: '계기판 왼쪽 아래 · 스위치 줄', how: 'LAND · TAXI · NAV · STROBE 스위치 (낮에도 NAV · STROBE ON)' },
  'c.land': { p: 'cSw', on: ['land'], where: '계기판 왼쪽 아래 · 스위치 줄', how: 'LAND 스위치를 위(ON)로' },
  'c.cb': { p: 'cSw', on: ['cb'], where: '계기판 맨 아래 · 회로 차단기 줄', how: '튀어나온 차단기가 없으면 돼요 (시뮬레이터에서는 보통 그대로)' },
  'c.park': { p: 'cPwr', on: ['park'], where: '계기판 왼쪽 맨 아래 · PARK BRAKE 손잡이', how: '손잡이를 당겨서 돌려요 (조이스틱 버튼이 있으면 그걸로)' },
  'c.carb': { p: 'cPwr', on: ['carb'], where: '가운데 아래 · 스로틀 왼쪽', how: '당기면 ON(HOT), 밀면 COLD. G1000 기체(연료 분사식)에는 없으니 건너뛰기' },
  'c.thr': { p: 'cPwr', on: ['thr'], where: '가운데 아래 · 검은 손잡이 THROTTLE', how: '밀면 출력이 올라가요 · RPM 계기를 보며 맞추기' },
  'c.mix': { p: 'cPwr', on: ['mix'], where: '가운데 아래 · 빨간 손잡이 MIXTURE', how: '끝까지 밀면 RICH, 당기면 LEAN, 끝까지 당기면 IDLE CUTOFF(엔진 꺼짐)' },
  'c.runup': { p: 'cPwr', on: ['thr'], on2: ['carb'], where: '가운데 아래 · THROTTLE', how: '파킹 브레이크 상태에서 1800 RPM → 키를 L · R로 바꿔 RPM이 조금만 떨어지는지 → CARB HEAT 당겼다 밀기' },
  'c.flaps': { p: 'cPwr', on: ['flapsw'], where: '가운데 아래 오른쪽 · FLAPS 레버', how: 'UP · 10 · 20 · 30 · 플랩 표시를 보며 한 칸씩' },
  'c.instr': { p: 'cInstr', on: ['asi', 'ai', 'alt', 'tc', 'hdg', 'vsi'], where: '조종석 왼쪽 계기', how: '고도계 BARO 맞추기 · 방향계를 나침반에 맞추기 · 이상한 깃발이 없는지' },
  'c.asi': { p: 'cInstr', on: ['asi'], where: '조종석 왼쪽 계기 · 왼쪽 위 속도계', how: '속도계 바늘 (G1000은 PFD 왼쪽 세로 띠)' },
  'c.atis': { p: 'cRadio', on: ['gps'], where: '가운데 무전기 → 고도계 BARO', how: 'COM에 ATIS 주파수 → 들은 QNH를 고도계 BARO 노브로 (G1000은 PFD 오른쪽 아래 노브)' },
  'c.xpdr': { p: 'cRadio', on: ['xmode'], where: '가운데 무전기 맨 아래 · 트랜스폰더', how: '모드 노브를 ALT(비행) 또는 SBY(지상)로 · G1000은 PFD XPDR 소프트키' },
  'c.rpm': { p: 'cEng', on: ['rpm'], where: '엔진 계기 · RPM', how: '스로틀로 RPM 맞추기' },
  'c.oil': { p: 'cEng', on: ['oil'], where: '엔진 계기 · OIL', how: '시동 뒤 30초 안에 초록 범위로 올라오면 돼요' },
  'c.fuelq': { p: 'cEng', on: ['fuelq'], where: '엔진 계기 · FUEL L · R', how: '왼쪽 · 오른쪽 탱크 양 확인' },
  'c.trim': { p: 'cFloor', on: ['trimw', 'tomark'], where: '좌석 사이 · 트림 휠', how: '휠을 돌려 표시를 T/O 칸에 · 비행 중에는 조종간 힘이 빠지게' },
  'c.fuelsel': { p: 'cFloor', on: ['sel'], where: '좌석 사이 바닥 · 연료 선택', how: '노브를 BOTH로' },
  'c.yoke': { p: 'cYoke', on: ['yoke'], where: '조종간 (조이스틱)', how: '앞뒤 · 좌우 끝까지 움직여 날개와 꼬리가 맞게 움직이는지' },
  'c.brakes': { p: 'cYoke', on: ['pedals'], where: '러더 페달 위쪽', how: '페달 위쪽을 밟아 브레이크 확인' },
  'c.seats': { p: 'cYoke', on: [], where: '시뮬레이터에는 스위치가 없어요', how: '확인만 하고 체크하면 돼요' },
  'c.ext': { p: 'cExt', on: ['wl', 'wr', 'body', 'prop'], where: '밖을 둘러보기 (외부 카메라)', how: '시뮬레이터에서는 확인만 · 연료 · 오일은 EFB 계획과 무게 및 균형 창으로' },
  'c.prop': { p: 'cExt', on: ['prop'], where: '밖 · 프로펠러 앞', how: '사람 · 물건이 없는지 보고 시동' },
  'efb.card': { p: 'efb', on: ['eCard'], where: '이 화면 · FUEL & LOAD 카드', how: '체크리스트 위 카드의 IN SIM · TOW 줄이 초록이면 맞아요' }
};

for (const [k, v] of Object.entries(SPOTS)) v.id = k;

// A320 체크리스트 줄 이름 → 위치. 같은 이름이 단계마다 나와도 같은 스위치다.
// 기체마다 다른 줄은 { fbw, asobo }.
export const A320_LOC: Record<string, string | { fbw: string; asobo: string }> = {
  'GPU · 쵸크': 'fp.services', '지상 전원': 'atc.ground', '비행 계획 (.PLN)': 'world.pln',
  'BAT 1 · BAT 2': 'elec.bat', 'EXT PWR': 'elec.ext', 'APU MASTER SW': 'apu.master', 'APU START': 'apu.start', 'DOME · INTEG LT': 'intlt.dome',
  'IR 1 · 2 · 3': 'adirs.ir', 'ADIRS 정렬': 'adirs.align', 'ON BAT 불': 'adirs.onbat', 'CREW SUPPLY': 'oxy.crew',
  'STROBE': 'extlt.strobe', 'BEACON': 'extlt.beacon', 'WING': 'extlt.wing', 'NAV & LOGO': 'extlt.navlogo', 'RWY TURN OFF': 'extlt.rwy', 'LAND L · R': 'extlt.land', 'NOSE': 'extlt.nose', 'NOSE · RWY TURN OFF': 'extlt.noserwy',
  'SEAT BELTS': 'signs.belts', 'NO SMOKING': 'signs.smoke', 'EMER EXIT LT': 'signs.emer', 'EMER EXIT LT · NO SMOKING': 'signs.emersmoke',
  'WING · ENG 1 · ENG 2': 'antiice.all', 'ENG ANTI ICE': 'antiice.eng', 'PROBE / WINDOW HEAT': 'antiice.probe', 'MODE SEL · LDG ELEV': 'press.mode',
  'PACK 1 · PACK 2': 'air.packs', 'PACKS': 'air.packs', 'HOT AIR': 'air.hot', 'ENG BLEED 1 · 2': 'air.bleed', 'X BLEED': 'air.xbleed', 'APU BLEED': 'air.apubleed',
  'GEN 1 · 2 · GALY & CAB': 'elec.gen',
  'L TK PUMP 1 · 2': 'fuel.l', 'CTR TK PUMP 1 · 2': 'fuel.c', 'R TK PUMP 1 · 2': 'fuel.r', 'MODE SEL': 'fuel.mode', 'X FEED': 'fuel.xfeed', 'FUEL PUMPS': 'fuel.all',
  'ENG 1 · ENG 2 PUMP': 'hyd.eng', 'ELEC PUMP · PTU': 'hyd.elec', 'MAN START 1 · 2': 'eng.manstart',
  'SimBrief OFP': 'fp.ofp', '연료 넣기': { fbw: 'fp.fuel', asobo: 'tb.fuel' }, '승객 · 화물': { fbw: 'fp.payload', asobo: 'tb.payload' }, '탑재 연료': 'efb.card', 'TOW': 'efb.card',
  'INIT A': 'mcdu.init', 'F-PLN': 'mcdu.fpln', 'RAD NAV': 'mcdu.radnav', 'INIT B': 'mcdu.initb', 'PERF TAKE OFF': 'mcdu.perf', 'PERF CLB · CRZ': 'mcdu.perf',
  'BARO': 'efis.baro', 'FD': 'efis.fd', 'ND': 'efis.nd', 'FCU ALT': 'fcu.alt',
  'AUTO BRK': 'main.abrk', 'A/SKID & N/W STRG': 'main.askid', 'ECAM': 'ecam.memo',
  'ENG MASTER 1 · 2': 'ped.eng', 'ENG MODE SEL': 'ped.mode', 'PARKING BRAKE': 'ped.park', 'SPEED BRAKE': 'ped.spd', 'FLAPS': 'ped.flaps', 'RUDDER TRIM': 'ped.rtrim',
  'XPDR · TCAS': 'ped.tcas', 'WX RADAR': 'ped.wx',
  '출발 허가': 'atc.clr', '문 · GPU · 쵸크': 'fp.services', '문 · 지상 전원': 'atc.ground', 'THRUST LEVERS': 'ped.thr', 'XPDR CODE': 'ped.xpdr',
  '푸시백': { fbw: 'fp.push', asobo: 'atc.ground' },
  'ENG 2 MASTER': 'ped.eng2', 'ENG 1 MASTER': 'ped.eng1', 'N1 · EGT': 'ecam.eng',
  'GND SPOILERS': 'ped.spd', 'PITCH TRIM': 'ped.ptrim', 'FLIGHT CONTROLS': 'stick.fctl', 'DOOR 화면': 'ecam.door', 'STATUS': 'ecam.sts',
  '택시 허가': 'atc.clr', 'BRAKES': 'main.brakes', 'T.O CONFIG 버튼': 'ecam.toconfig', 'ECAM MEMO': 'ecam.memo',
  '이륙 허가': 'atc.clr', '활주로': 'nd.scr',
  'FMA': 'pfd.fma', '100 kt': 'pfd.tape', 'V1': 'pfd.v1', 'VR → 회전': 'stick.rotate',
  '양의 상승률 → GEAR': 'main.gear', 'AP 1': 'fcu.ap1', 'LVR CLB 깜빡임': 'pfd.fma', 'F 속도 → FLAPS': 'ped.flaps', 'S 속도 → FLAPS': 'ped.flaps',
  'ECAM MEMO · STATUS': 'ecam.memo',
  'FUEL PRED': 'mcdu.fuelpred', '도착 입력': 'mcdu.fpln', '도착 ATIS': 'atc.atis', '접근 브리핑': 'nd.scr', 'T/D에서 FCU ALT': 'fcu.alt',
  'MINIMUM': 'mcdu.minimum', 'LS': 'efis.ls', 'APPR': 'fcu.appr', 'APPR 단계': 'mcdu.appr',
  '녹색 점 → FLAPS': 'ped.flaps', 'LDG GEAR': 'main.gear', '착륙 허가': 'atc.clr', 'AP': 'fcu.ap',
  'APU': 'apu.both', 'GPU · 쵸크 · 문': 'fp.services', 'APU BLEED · APU MASTER': 'apu.off'
};

// Cessna 172 / 152 체크리스트 줄 이름 → 위치
export const C172_LOC: Record<string, string> = {
  'FLIGHT PLAN (.PLN)': 'world.pln', 'PREFLIGHT INSPECTION': 'c.ext', 'SEATS / BELTS': 'c.seats', 'FUEL SELECTOR': 'c.fuelsel', 'CIRCUIT BREAKERS': 'c.cb',
  'AVIONICS': 'c.avionics', 'BRAKES': 'c.brakes', 'MIXTURE': 'c.mix', 'THROTTLE': 'c.thr', 'MASTER': 'c.master', 'BEACON': 'c.bcn', 'PROPELLER AREA': 'c.prop',
  'IGNITION': 'c.key', 'OIL PRESSURE': 'c.oil', 'PARKING BRAKE': 'c.park', 'FLIGHT CONTROLS': 'c.yoke', 'FLIGHT INSTRUMENTS': 'c.instr', 'FUEL QUANTITY': 'c.fuelq',
  'ELEVATOR TRIM': 'c.trim', 'RUN-UP 1800 RPM': 'c.runup', 'FLAPS': 'c.flaps', 'TRANSPONDER': 'c.xpdr', 'LIGHTS': 'c.lights', 'AIRSPEED': 'c.asi',
  'POWER': 'c.rpm', 'ATIS / ALTIMETER': 'c.atis', 'CARB HEAT': 'c.carb', 'LANDING LIGHT': 'c.land'
};
