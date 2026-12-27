// 체크리스트 ? 위치 안내의 "FS2020 화면" 버전 (FBW A32NX에서 직접 찍은 화면, 기본 A320도 같은 배치).
// 시안 승인 2026-12-24: https://claude.ai/artifact/PoNRtS9cjDn1c4vGoScA3z
// 화면 파일은 public/shots/ (원본은 사용자가 찍은 것을 1.35배 밝게 보정).
// 여기에 없는 위치(Cessna · 기본 A320 툴바 · ATC 창 · flyPad Pushback · 사이드스틱 등)는 locator-data.ts의 그림을 그대로 쓴다.
//
// 좌표는 모두 각 화면의 픽셀 좌표.
//   Rect = [x, y, 너비, 높이]   Ring = [가운데 x, 가운데 y, 너비, 높이] (타원)

export type Rect = [number, number, number, number];
export type Ring = [number, number, number, number];

export interface Shot { file: string; w: number; h: number; title: string }

export const SHOTS = {
  ovh: { file: 'ovh.webp', w: 1276, h: 965, title: '오버헤드 전체' },
  ovhup: { file: 'ovh-upper.webp', w: 1598, h: 507, title: '오버헤드 위쪽' },
  glare: { file: 'glareshield.webp', w: 1819, h: 379, title: '글레어실드 (EFIS · FCU)' },
  capt: { file: 'capt-panel.webp', w: 1547, h: 460, title: '기장 쪽 계기판' },
  center: { file: 'center-panel.webp', w: 985, h: 729, title: '가운데 계기판' },
  mcdu: { file: 'mcdu-ecam.webp', w: 1350, h: 854, title: 'MCDU · ECAM 버튼' },
  pedf: { file: 'pedestal-front.webp', w: 1363, h: 838, title: '페데스탈 앞쪽' },
  peda: { file: 'pedestal-aft.webp', w: 1036, h: 788, title: '페데스탈 뒤쪽' },
  fpdash: { file: 'flypad-dashboard.webp', w: 1099, h: 765, title: 'flyPad Dashboard' },
  fpsvc: { file: 'flypad-services.webp', w: 1163, h: 812, title: 'flyPad Ground › Services' },
  fpfuel: { file: 'flypad-fuel.webp', w: 1148, h: 801, title: 'flyPad Ground › Fuel' },
  fppay: { file: 'flypad-payload.webp', w: 1170, h: 809, title: 'flyPad Ground › Payload' }
} satisfies Record<string, Shot>;
export type ShotId = keyof typeof SHOTS;

// ① 어느 패널: ov 화면에서 box 칸.  ② 그 안에서: zi 화면의 zoom 부분을 크게.
export interface View { ov: ShotId; box: Rect; zi: ShotId; zoom: Rect }

const V = {
  adirs: { ov: 'ovh', box: [30, 95, 270, 195], zi: 'ovhup', zoom: [55, 110, 345, 240] },
  hyd: { ov: 'ovh', box: [305, 225, 645, 95], zi: 'ovhup', zoom: [395, 262, 810, 128] },
  fuel: { ov: 'ovh', box: [305, 320, 645, 95], zi: 'ovhup', zoom: [395, 382, 810, 125] },
  elec: { ov: 'ovh', box: [305, 415, 645, 155], zi: 'ovh', zoom: [305, 412, 645, 160] },
  aircond: { ov: 'ovh', box: [305, 572, 645, 165], zi: 'ovh', zoom: [305, 570, 645, 170] },
  antiice: { ov: 'ovh', box: [305, 740, 645, 70], zi: 'ovh', zoom: [305, 730, 645, 90] },
  extlt: { ov: 'ovh', box: [305, 808, 280, 157], zi: 'ovh', zoom: [300, 805, 290, 160] },
  apu: { ov: 'ovh', box: [590, 808, 80, 157], zi: 'ovh', zoom: [520, 805, 220, 160] },
  intlt: { ov: 'ovh', box: [672, 808, 278, 60], zi: 'ovh', zoom: [660, 800, 300, 80] },
  signs: { ov: 'ovh', box: [672, 865, 278, 100], zi: 'ovh', zoom: [660, 858, 300, 107] },
  oxy: { ov: 'ovh', box: [25, 670, 270, 70], zi: 'ovh', zoom: [20, 662, 280, 85] },
  manstart: { ov: 'ovh', box: [965, 740, 300, 60], zi: 'ovh', zoom: [960, 735, 310, 75] },
  efis: { ov: 'glare', box: [20, 95, 490, 265], zi: 'glare', zoom: [20, 95, 490, 265] },
  fcu: { ov: 'glare', box: [515, 75, 800, 280], zi: 'glare', zoom: [515, 75, 800, 280] },
  pfd: { ov: 'capt', box: [345, 75, 360, 355], zi: 'capt', zoom: [300, 40, 880, 420] },
  nd: { ov: 'capt', box: [785, 75, 360, 355], zi: 'capt', zoom: [300, 40, 880, 420] },
  ewd: { ov: 'center', box: [340, 50, 330, 315], zi: 'center', zoom: [330, 40, 350, 335] },
  ecamcp: { ov: 'mcdu', box: [548, 250, 790, 280], zi: 'mcdu', zoom: [548, 250, 790, 280] },
  abrk: { ov: 'center', box: [725, 45, 220, 200], zi: 'center', zoom: [700, 25, 285, 230] },
  gear: { ov: 'center', box: [725, 365, 105, 180], zi: 'center', zoom: [680, 350, 300, 210] },
  thr: { ov: 'pedf', box: [385, 40, 600, 600], zi: 'pedf', zoom: [400, 50, 580, 560] },
  ptrim: { ov: 'pedf', box: [385, 0, 600, 650], zi: 'pedf', zoom: [370, 0, 640, 650] },
  eng: { ov: 'pedf', box: [550, 635, 280, 200], zi: 'pedf', zoom: [510, 625, 360, 213] },
  xpdr: { ov: 'pedf', box: [965, 660, 385, 175], zi: 'pedf', zoom: [960, 650, 400, 188] },
  wx: { ov: 'pedf', box: [35, 660, 370, 175], zi: 'pedf', zoom: [30, 650, 380, 188] },
  peda: { ov: 'peda', box: [40, 75, 960, 470], zi: 'peda', zoom: [40, 20, 960, 540] },
  park: { ov: 'peda', box: [405, 370, 225, 165], zi: 'peda', zoom: [370, 320, 320, 240] },
  rtrim: { ov: 'peda', box: [405, 170, 225, 160], zi: 'peda', zoom: [400, 160, 240, 175] },
  mcdu: { ov: 'mcdu', box: [0, 0, 545, 854], zi: 'mcdu', zoom: [0, 380, 545, 474] },
  mcduAll: { ov: 'mcdu', box: [0, 0, 545, 854], zi: 'mcdu', zoom: [0, 60, 545, 600] },
  fpdash: { ov: 'fpdash', box: [110, 95, 470, 650], zi: 'fpdash', zoom: [0, 40, 620, 460] },
  fpsvc: { ov: 'fpsvc', box: [160, 110, 930, 650], zi: 'fpsvc', zoom: [0, 30, 1163, 782] },
  fpfuel: { ov: 'fpfuel', box: [108, 688, 656, 92], zi: 'fpfuel', zoom: [0, 30, 1148, 771] },
  fppay: { ov: 'fppay', box: [128, 375, 495, 320], zi: 'fppay', zoom: [0, 30, 1170, 779] }
} satisfies Record<string, View>;

export interface PhotoSpot { v: keyof typeof V; r: Ring[]; r2?: Ring[] }

// 버튼 한 개 크기 어림
const b = (x: number, y: number, w = 48, h = 46): Ring => [x, y, w, h];

// 위치 id (locator-data.ts SPOTS) → 화면
export const PHOTO_SPOTS: Record<string, PhotoSpot> = {
  'adirs.ir': { v: 'adirs', r: [[218, 258, 300, 92]] },
  'adirs.onbat': { v: 'adirs', r: [[228, 145, 80, 40]] },
  'hyd.eng': { v: 'hyd', r: [b(560, 352, 70, 66), b(1050, 352, 70, 66)] },
  'hyd.elec': { v: 'hyd', r: [[868, 338, 220, 96]] },
  'fuel.l': { v: 'fuel', r: [[556, 472, 150, 70]] },
  'fuel.c': { v: 'fuel', r: [b(733, 472, 70, 66), b(880, 472, 70, 66)] },
  'fuel.r': { v: 'fuel', r: [[1053, 472, 150, 70]] },
  'fuel.mode': { v: 'fuel', r: [b(806, 472, 70, 66)] },
  'fuel.xfeed': { v: 'fuel', r: [b(806, 415, 70, 60)] },
  'fuel.all': { v: 'fuel', r: [[806, 472, 640, 82]] },
  'elec.bat': { v: 'elec', r: [[615, 450, 95, 50]] },
  'elec.ext': { v: 'elec', r: [b(710, 540)] },
  'elec.gen': { v: 'elec', r: [b(440, 538), b(820, 538), b(373, 485)] },
  'air.packs': { v: 'aircond', r: [b(365, 662), b(896, 662)] },
  'air.hot': { v: 'aircond', r: [b(873, 618)] },
  'air.bleed': { v: 'aircond', r: [b(440, 705), b(820, 705)] },
  'air.xbleed': { v: 'aircond', r: [b(727, 708, 58, 58)] },
  'air.apubleed': { v: 'aircond', r: [b(630, 705)] },
  'antiice.all': { v: 'antiice', r: [b(350, 775), [510, 775, 110, 48]] },
  'antiice.eng': { v: 'antiice', r: [[510, 775, 110, 48]] },
  'antiice.probe': { v: 'antiice', r: [b(628, 775)] },
  'press.mode': { v: 'antiice', r: [b(768, 775), b(838, 780, 56, 56)] },
  'extlt.strobe': { v: 'extlt', r: [b(347, 845, 42, 48)] },
  'extlt.beacon': { v: 'extlt', r: [b(408, 845, 42, 48)] },
  'extlt.wing': { v: 'extlt', r: [b(474, 845, 42, 48)] },
  'extlt.navlogo': { v: 'extlt', r: [b(548, 845, 42, 48)] },
  'extlt.rwy': { v: 'extlt', r: [b(352, 908, 42, 54)] },
  'extlt.land': { v: 'extlt', r: [[446, 908, 106, 58]] },
  'extlt.nose': { v: 'extlt', r: [b(548, 908, 42, 54)] },
  'extlt.noserwy': { v: 'extlt', r: [b(352, 908, 42, 54), b(548, 908, 42, 54)] },
  'apu.master': { v: 'apu', r: [b(628, 855)] },
  'apu.start': { v: 'apu', r: [b(628, 900)] },
  'apu.both': { v: 'apu', r: [b(628, 855)], r2: [b(628, 900)] },
  'apu.off': { v: 'apu', r: [b(628, 855)] },
  'signs.belts': { v: 'signs', r: [b(701, 905, 42, 50)] },
  'signs.smoke': { v: 'signs', r: [b(757, 905, 42, 50)] },
  'signs.emer': { v: 'signs', r: [b(882, 905, 42, 54)] },
  'signs.emersmoke': { v: 'signs', r: [b(757, 905, 42, 50), b(882, 905, 42, 54)] },
  'intlt.dome': { v: 'intlt', r: [b(825, 845, 42, 46), b(703, 845, 46, 46)] },
  'oxy.crew': { v: 'oxy', r: [b(248, 715)] },
  'eng.manstart': { v: 'manstart', r: [[1039, 785, 112, 56]] },

  'efis.baro': { v: 'efis', r: [b(95, 262, 96, 92)] },
  'efis.fd': { v: 'efis', r: [b(93, 330, 54, 40)] },
  'efis.ls': { v: 'efis', r: [b(150, 330, 54, 40)] },
  'efis.nd': { v: 'efis', r: [b(262, 235, 104, 104), b(430, 240, 96, 96)] },
  'fcu.alt': { v: 'fcu', r: [b(1052, 240, 88, 88)] },
  'fcu.ap1': { v: 'fcu', r: [b(878, 260, 58, 54)] },
  'fcu.ap': { v: 'fcu', r: [[913, 260, 134, 58]] },
  'fcu.appr': { v: 'fcu', r: [b(1220, 332, 62, 40)] },

  'pfd.tape': { v: 'pfd', r: [[525, 252, 345, 345]] },
  'pfd.v1': { v: 'pfd', r: [[525, 252, 345, 345]] },
  'pfd.fma': { v: 'pfd', r: [[525, 252, 345, 345]] },
  'nd.scr': { v: 'nd', r: [[958, 252, 345, 345]] },
  'ecam.memo': { v: 'ewd', r: [[507, 320, 300, 80]] },
  'ecam.eng': { v: 'ewd', r: [[507, 135, 300, 150]] },
  'ecam.door': { v: 'ecamcp', r: [b(917, 425, 60, 42)] },
  'ecam.sts': { v: 'ecamcp', r: [b(920, 485, 60, 42)] },
  'ecam.toconfig': { v: 'ecamcp', r: [b(838, 297, 56, 42)] },
  'main.abrk': { v: 'abrk', r: [[803, 148, 140, 52]] },
  'main.askid': { v: 'abrk', r: [b(910, 140, 48, 62)] },
  'main.gear': { v: 'gear', r: [b(760, 455, 70, 175)] },

  'ped.thr': { v: 'thr', r: [[692, 440, 380, 270]] },
  'ped.eng': { v: 'eng', r: [[688, 705, 220, 100]] },
  'ped.eng1': { v: 'eng', r: [b(625, 710, 70, 84)] },
  'ped.eng2': { v: 'eng', r: [b(752, 710, 70, 84)] },
  'ped.mode': { v: 'eng', r: [b(688, 772, 84, 84)] },
  'ped.ptrim': { v: 'ptrim', r: [[430, 330, 100, 560], [950, 330, 100, 560]] },
  'ped.spd': { v: 'peda', r: [[312, 140, 100, 240]] },
  'ped.flaps': { v: 'peda', r: [[710, 140, 110, 240]] },
  'ped.xpdr': { v: 'xpdr', r: [[1110, 735, 140, 160]] },
  'ped.tcas': { v: 'xpdr', r: [[1110, 735, 140, 160]], r2: [[1285, 790, 90, 60]] },
  'ped.wx': { v: 'wx', r: [[215, 740, 350, 150]] },
  'ped.rtrim': { v: 'rtrim', r: [[515, 250, 200, 110]] },
  'ped.park': { v: 'park', r: [b(588, 468, 90, 84)] },

  'mcdu.init': { v: 'mcdu', r: [b(277, 426, 60, 36)] },
  'mcdu.initb': { v: 'mcdu', r: [b(277, 426, 60, 36)], r2: [b(85, 600, 60, 40)] },
  'mcdu.fpln': { v: 'mcdu', r: [b(85, 470, 60, 38)] },
  'mcdu.radnav': { v: 'mcdu', r: [b(148, 470, 60, 38)] },
  'mcdu.perf': { v: 'mcdu', r: [b(212, 426, 60, 36)] },
  'mcdu.appr': { v: 'mcduAll', r: [b(212, 426, 60, 36)], r2: [b(35, 338, 44, 30)] },
  'mcdu.minimum': { v: 'mcdu', r: [b(212, 426, 60, 36)] },
  'mcdu.fuelpred': { v: 'mcdu', r: [b(212, 470, 60, 38)] },

  'fp.ofp': { v: 'fpdash', r: [b(60, 80, 54, 54)], r2: [[345, 441, 450, 52]] },
  'fp.fuel': { v: 'fpfuel', r: [b(55, 203, 56, 56), b(880, 66, 76, 40)], r2: [b(730, 733, 80, 100)] },
  'fp.payload': { v: 'fppay', r: [b(62, 208, 56, 56), b(969, 67, 96, 40)], r2: [[385, 482, 150, 100], b(515, 665, 84, 46)] },
  'fp.services': { v: 'fpsvc', r: [b(63, 208, 56, 56), b(805, 70, 96, 40)], r2: [[957, 215, 262, 72], [308, 676, 240, 66]] }
};

export function photoFor(spotId: string | undefined): { spot: PhotoSpot; view: View } | null {
  if (!spotId) return null;
  const spot = PHOTO_SPOTS[spotId];
  return spot ? { spot, view: V[spot.v] as View } : null;
}
