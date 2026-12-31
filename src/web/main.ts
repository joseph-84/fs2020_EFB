import '@fontsource/b612/400.css';
import '@fontsource/b612/700.css';
import '@fontsource/b612-mono/400.css';
import '@fontsource/b612-mono/700.css';
import './style.css';
import {
  FLIGHT_PHASES, WS_PATH,
  type ClientMessage, type Command, type FlightData, type FlightPhase, type RouteInfo, type RouteProgress, type ServerMessage, type StatusMessage
} from '../shared/protocol';
import { AtcView } from './atc';
import { ChecklistView, PHASE_LABEL } from './checklist';
import { FcuView } from './fcu';
import { MapView } from './map';
import { McduView } from './mcdu';
import { PrepCards } from './prep';
import { etaSec, fmtEte, RouteView } from './route';
import { VoiceView } from './voice';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// --- 화면 맞춤 ---
// 화면은 1440×960 기준으로 만들었다. 기기 화면에 맞춰 통째로 키우거나 줄이고,
// 기준보다 남는 방향(가로 또는 세로)은 레이아웃이 늘어나서 채운다 (해상도·비율과 상관없이 겹치지 않게)
const BASE_W = 1440, BASE_H = 960;
function fitScreen(): void {
  const app = document.querySelector<HTMLElement>('.app')!;
  const w = window.innerWidth, h = window.innerHeight;
  const s = Math.min(w / BASE_W, h / BASE_H);
  Object.assign(app.style, { width: `${w / s}px`, height: `${h / s}px`, transform: s === 1 ? '' : `scale(${s})` });
}
fitScreen();
window.addEventListener('resize', fitScreen);

// --- 서버로 명령 전송 ---
let socket: WebSocket | null = null;

function send(command: Command): void {
  if (socket?.readyState !== WebSocket.OPEN) return;
  const msg: ClientMessage = { type: 'command', command };
  socket.send(JSON.stringify(msg));
}

const fcu = new FcuView($('fcu-view'), send);
const checklist = new ChecklistView($('checklist-view'));
const route = new RouteView($('route-view'));
// 연료·무게, MCDU 상태, V속도 카드는 체크리스트 단계 위에 나온다 (PREP 탭은 체크리스트 v3에서 없앰)
const prep = new PrepCards(() => {
  const { text, vals } = prep.planInfo();
  checklist.setPlan(text, vals);
  checklist.refresh();
}, () => showTab('mcdu'));
checklist.setCards((kind) => prep.card(kind));
const map = new MapView($('map-view'));
const mcdu = new McduView($('mcdu-view'), send);
const atc = new AtcView($('atc-view'), $('atc-call'), $('atc-badge'), send, () => showTab('atc'));
const voice = new VoiceView($('voice-btn'), $('voice-panel'), send);
// 주소 끝 #voice: 음성 설정 패널을 연 채로 시작
if (location.hash === '#voice') voice.openPanel();
let routeInfo: RouteInfo = { plan: null, navdata: null };
let lastFlight: FlightData | null = null;
$('simrate-down').addEventListener('click', () => send({ name: 'simrate', dir: -1 }));
$('simrate-up').addEventListener('click', () => send({ name: 'simrate', dir: 1 }));

// --- 탭 전환 ---
type Tab = 'fly' | 'map' | 'route' | 'atc' | 'mcdu' | 'checklist';
const TAB_KEY = 'efb.tab';

function showTab(tab: Tab): void {
  document.querySelectorAll<HTMLElement>('.view').forEach((v) => (v.hidden = v.dataset.view !== tab));
  document.querySelectorAll<HTMLButtonElement>('.tab').forEach((b) => {
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  map.setVisible(tab === 'map');
  atc.setVisible(tab === 'atc');
  try { localStorage.setItem(TAB_KEY, tab); } catch { /* 저장 불가 환경 무시 */ }
}

$('tabbar').addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.tab');
  if (btn?.dataset.tab) showTab(btn.dataset.tab as Tab);
});

const TABS: Tab[] = ['fly', 'map', 'route', 'atc', 'mcdu', 'checklist'];
// v1의 FCU / FLIGHT 탭은 FLY 하나로 합쳐졌다 (저장된 탭, #fcu 주소 호환)
// PREP 탭은 체크리스트로 합쳐졌다
const toTab = (t: string | null): Tab | null => (t === 'fcu' || t === 'flight' ? 'fly' : t === 'prep' ? 'checklist' : TABS.includes(t as Tab) ? (t as Tab) : null);
let initialTab: Tab = 'fly';
try { initialTab = toTab(localStorage.getItem(TAB_KEY)) ?? 'fly'; } catch { /* 무시 */ }
// 주소 끝에 #map 처럼 붙이면 해당 탭으로 시작
initialTab = toTab(location.hash.slice(1)) ?? initialTab;
showTab(initialTab);

// --- 표시 헬퍼: 값이 바뀔 때만 DOM 갱신 (저사양 태블릿 부하 최소화) ---
function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

const pad = (n: number, len: number) => String(Math.round(n)).padStart(len, '0');
const fmtHdg = (deg: number) => pad(((Math.round(deg) % 360) + 360) % 360 || 360, 3);
// B612 Mono는 쉼표 폭이 넓어 큰 숫자 칸을 넘치므로 구분자 없이 표시한다 (계기 표기와 동일)
const fmtInt = (n: number) => String(Math.round(n));
const fmtZulu = (sec: number) => `${pad(Math.floor(sec / 3600) % 24, 2)}:${pad(Math.floor(sec / 60) % 60, 2)}Z`;

// --- FLY 위쪽 정보 띠: FCU 카드에 없는 값 ---
interface InfoItem {
  label: string;
  gaOnly?: boolean;   // Cessna는 SPD 카드가 없어 IAS를 여기서 보여 준다
  info?: boolean;     // 값을 정보색(하늘색)으로
}

const INFO: Record<'ias' | 'gs' | 'fuel' | 'next' | 'dest', InfoItem> = {
  ias: { label: 'IAS', gaOnly: true },
  gs: { label: 'GS' },
  fuel: { label: 'FUEL' },
  next: { label: 'NEXT WPT', info: true },
  dest: { label: 'DEST' }
};
type InfoKey = keyof typeof INFO;

const infoEls = {} as Record<InfoKey, { root: HTMLElement; value: HTMLElement; unit: HTMLElement; sub: HTMLElement }>;
for (const [key, item] of Object.entries(INFO) as Array<[InfoKey, InfoItem]>) {
  const root = document.createElement('div');
  root.className = 'fly-item stale';
  root.hidden = !!item.gaOnly;
  root.innerHTML = `
    <span class="fly-item__label"></span>
    <div class="fly-item__main"><span class="mono fly-item__value">—</span><span class="fly-item__unit"></span></div>
    <span class="mono fly-item__sub">&nbsp;</span>`;
  root.querySelector<HTMLElement>('.fly-item__label')!.textContent = item.label;
  const value = root.querySelector<HTMLElement>('.fly-item__value')!;
  if (item.info) value.classList.add('fly-item__value--info');
  $('fly-info').appendChild(root);
  infoEls[key] = { root, value, unit: root.querySelector<HTMLElement>('.fly-item__unit')!, sub: root.querySelector<HTMLElement>('.fly-item__sub')! };
}

function setInfo(key: InfoKey, value: string, unit: string, sub: string): void {
  const e = infoEls[key];
  setText(e.value, value);
  setText(e.unit, unit);
  setText(e.sub, sub || '\u00a0');
}

function setGaInfo(ga: boolean): void {
  infoEls.ias.root.hidden = !ga;
  $('fly-info').dataset.count = String(ga ? 5 : 4);
}
setGaInfo(false);

// --- 비행 단계 ---
const phaseSteps = FLIGHT_PHASES.map((p) => {
  const step = document.createElement('div');
  step.className = 'phase-step';
  step.innerHTML = '<span class="phase-step__bar"></span><span class="phase-step__label"></span>';
  step.querySelector<HTMLElement>('.phase-step__label')!.textContent = PHASE_LABEL[p];
  $('phase-steps').appendChild(step);
  return step;
});

function renderPhase(phase: FlightPhase): void {
  const cur = FLIGHT_PHASES.indexOf(phase);
  phaseSteps.forEach((s, i) => {
    const state = i < cur ? 'past' : i === cur ? 'current' : 'future';
    if (s.dataset.state !== state) s.dataset.state = state;
  });
  const chip = $('phase');
  chip.hidden = false;
  setText(chip, PHASE_LABEL[phase]);
  checklist.setPhase(phase);
  prep.setPhase(phase);
}

// --- 다음 지점 / 목적지 (ROUTE 경로 기준) ---
function renderRouteSide(d: FlightData | null, progress: RouteProgress | null): void {
  const plan = routeInfo.plan;
  const next = plan && progress ? plan.fixes[progress.next] : null;
  const ete = progress && d && d.gs >= 50 ? (progress.distNext / d.gs) * 3600 : null;
  setInfo('next', next?.ident ?? '—', '',
    progress ? `${Math.round(progress.distNext)} NM${ete === null ? '' : ` · ${fmtEte(ete)}`}` : '');
  const destDist = progress?.distDest ?? plan?.distance ?? null;
  const eta = destDist === null ? null : etaSec(destDist, d);
  setInfo('dest', plan?.arr.icao ?? '—', plan?.arr.name ?? '',
    destDist === null ? '' : `${Math.round(destDist)} NM${eta === null ? '' : ` · ETA ${fmtZulu(eta)}`}`);
  for (const k of ['next', 'dest'] as const) infoEls[k].root.classList.toggle('stale', !plan);
}

function renderFlight(d: FlightData): void {
  for (const k of ['ias', 'gs', 'fuel'] as const) infoEls[k].root.classList.remove('stale');
  setInfo('ias', String(Math.round(d.ias)), 'KT', `M ${d.mach.toFixed(2).replace(/^0/, '')}`);
  setInfo('gs', String(Math.round(d.gs)), 'KT', `WIND ${fmtHdg(d.windDir)}/${Math.round(d.windSpd)}`);
  setInfo('fuel', fmtInt(d.fuelKg), 'KG', 'FOB');
  fcu.setFlight(d);
  map.setFlight(d);
  atc.setFlight(d);
  const rate = $('simrate');
  setText(rate, `${d.simRate < 1 ? d.simRate : Math.round(d.simRate)}×`);
  rate.dataset.changed = String(Math.abs(d.simRate - 1) > 0.01);
  setText($('utc'), fmtZulu(d.zuluSec));
}

function markStale(): void {
  for (const k of ['ias', 'gs', 'fuel'] as const) infoEls[k].root.classList.add('stale');
  fcu.setFlight(null);
  map.setFlight(null);
  atc.setFlight(null);
  $('phase').hidden = true;
  phaseSteps.forEach((s) => (s.dataset.state = 'future'));
}

// --- 상태바 ---
const AIRCRAFT_LABEL: Record<string, string> = {
  'fbw-a32nx': 'FBW A32NX',
  'asobo-a320': 'A320neo'
};

function renderConnection(state: 'ok' | 'waiting' | 'down', text: string): void {
  const conn = document.querySelector<HTMLElement>('.conn')!;
  conn.dataset.state = state;
  setText($('conn-text'), text);
}

function renderStatus(s: StatusMessage): void {
  $('mock-badge').hidden = s.source !== 'mock';
  if (s.sim === 'connected') {
    renderConnection('ok', 'CONNECTED');
  } else {
    renderConnection('waiting', '시뮬레이터 대기 중');
    markStale();
  }
  const label = s.aircraft ? AIRCRAFT_LABEL[s.aircraft.kind] ?? s.aircraft.title : '—';
  setText($('aircraft'), label);
  setGaInfo(s.aircraft?.kind === 'cessna');
  checklist.setAircraft(s.aircraft?.kind, s.aircraft ? label : '');
  prep.setAircraft(s.aircraft?.kind, label);
  fcu.setUnavailable(s.sim !== 'connected' ? '시뮬레이터 연결을 기다리는 중…' : s.apUnavailable);
}

// --- WebSocket (자동 재접속) ---
function connect(): void {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}${WS_PATH}`);
  socket = ws;
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data as string) as ServerMessage;
    if (msg.type === 'status') renderStatus(msg);
    else if (msg.type === 'flight') {
      lastFlight = msg.data;
      renderFlight(msg.data);
      renderPhase(msg.phase);
      route.update(msg.data, msg.progress);
      map.setProgress(msg.progress);
      renderRouteSide(msg.data, msg.progress);
      checklist.setFlight(msg.data.ias, msg.data.onGround);
    } else if (msg.type === 'voice') {
      voice.update(msg);
      checklist.setVoice(msg.settings.enabled ? (text) => voice.say(text) : null);
    } else if (msg.type === 'checklist.next') {
      checklist.advance();
    } else if (msg.type === 'route') {
      routeInfo = msg.data;
      route.setInfo(msg.data);
      map.setPlan(msg.data.plan);
      prep.setPlan(msg.data.plan);
      mcdu.setPlan(msg.data.plan);
      renderRouteSide(lastFlight, null);
    }
    else if (msg.type === 'autopilot') fcu.update(msg.data);
    else if (msg.type === 'mcdu') {
      mcdu.update(msg.data);
      // MCDU 자동 입력 단계가 끝나면(건너뜀 포함) 체크리스트 FMS PREP 줄을 자동 체크
      const steps = msg.data.steps;
      prep.setMcdu(steps);
      checklist.setMcdu(steps.length ? Object.fromEntries(steps.map((st) => [st.id, st.state])) : null);
    } else if (msg.type === 'atc') {
      atc.update(msg.data);
      map.setTaxi(msg.data.taxi);
    } else if (msg.type === 'switches') {
      checklist.setSwitches(msg.data);
      prep.setSimLoad(msg.load);
    }
  };
  ws.onclose = () => {
    renderConnection('down', '브리지 서버 연결 끊김');
    markStale();
    fcu.setUnavailable('브리지 서버에 다시 연결하는 중…');
    setTimeout(connect, 2000);
  };
}

connect();
