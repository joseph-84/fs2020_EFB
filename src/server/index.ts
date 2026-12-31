import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  DEFAULT_PORT,
  WS_PATH,
  type AircraftInfo,
  type AutopilotState,
  type ClientMessage,
  type Command,
  type FlightData,
  type RouteInfo,
  type RoutePlan,
  type RouteProgress,
  type RouteRequest,
  type ServerMessage,
  type StatusMessage,
  type VoiceMessage,
  type VoiceSettings,
  ATC_REQUESTS,
  CALLOUTS,
  MCDU_KEYS,
  type SwitchValues
} from '../shared/protocol.js';
import { MockSource, type MockAircraft } from './sim/mock-source.js';
import { SimConnectSource } from './sim/simconnect-source.js';
import type { SimSource } from './sim/source.js';
import { PhaseDetector } from './phase.js';
import type { NavDb } from './route/navdb.js';
import { buildPlan, findNavDbPath, openNavDb, replan } from './route/plan.js';
import { RouteTracker } from './route/tracker.js';
import { savePln } from './route/pln.js';
import { CalloutEngine } from './voice/callouts.js';
import { PcSpeaker } from './voice/pc-speaker.js';
import { FakeRecognizer, WindowsRecognizer } from './voice/recognizer.js';
import { simCallsign } from './atc/phrases.js';
import { taxiNet } from './route/taxi.js';
import { DEFAULT_VOICE, familyOf, isOn, loadVoice, mergeVoice, saveVoice } from './voice/settings.js';
import { FakeFbwMcdu } from './mcdu/fake-fbw.js';
import { McduService } from './mcdu/service.js';
import { simLoad, type SimLoad } from '../shared/fuel.js';
import { SimBridgeClient, type McduLink } from './mcdu/simbridge.js';
import { AtcService } from './atc/service.js';
import { RouteFlight } from './sim/mock-route.js';
import { SimBridgeLauncher } from './mcdu/simbridge-launcher.js';

const args = process.argv.slice(2);
// --mock 또는 --mock=a320|fbw|cessna|c152
const mockArg = args.find((a) => a === '--mock' || a.startsWith('--mock='));
const useMock = mockArg !== undefined;
const mockAircraft = (mockArg?.split('=')[1] ?? 'a320') as MockAircraft;
const portArg = args.find((a) => a.startsWith('--port='));
const navdbArg = args.find((a) => a.startsWith('--navdb='))?.slice('--navdb='.length);
// FBW SimBridge (원격 MCDU). 보통 같은 PC에서 8380 포트로 돈다. --simbridge=주소:포트 로 바꿀 수 있다
const simbridgeAddr = args.find((a) => a.startsWith('--simbridge='))?.slice('--simbridge='.length) ?? process.env.SIMBRIDGE ?? '127.0.0.1:8380';
// SimBridge가 꺼져 있으면 켠다 (FBW 기체일 때만). --no-simbridge-start 로 끄고, --simbridge-exe=경로 로 실행 파일 지정
const simbridgeStart = !args.includes('--no-simbridge-start') && process.env.SIMBRIDGE_START !== '0';
const simbridgeExe = args.find((a) => a.startsWith('--simbridge-exe='))?.slice('--simbridge-exe='.length) ?? process.env.SIMBRIDGE_EXE;
const port = portArg ? Number(portArg.split('=')[1]) : Number(process.env.PORT ?? DEFAULT_PORT);
const BROADCAST_MS = 100; // UI 갱신 최대 10Hz (저사양 태블릿 부하 고려)

const webRoot = resolve(fileURLToPath(new URL('../web', import.meta.url)));
// 마지막으로 불러온 경로. 서버를 다시 시작해도 비행 중인 경로가 남도록 저장한다
const planFile = resolve(fileURLToPath(new URL('../../efb-plan.json', import.meta.url)));
const voiceFile = resolve(fileURLToPath(new URL('../../efb-voice.json', import.meta.url)));
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

// --- 상태 ---
const source: SimSource = useMock ? new MockSource(mockAircraft) : new SimConnectSource();
let simConnected = false;
let aircraft: AircraftInfo | null = null;
let apUnavailable: string | null = null;
let latestFlight: FlightData | null = null;
const phase = new PhaseDetector();
let nav: NavDb | null = null;
let navPath: string | null = null;
let plan: RoutePlan | null = null;
let progress: RouteProgress | null = null;
const tracker = new RouteTracker();
let voice: VoiceSettings = structuredClone(DEFAULT_VOICE);
let learning = false;
const callouts = new CalloutEngine();
const pc = new PcSpeaker();

// --- MCDU ---
// 모의 모드(fbw)에서는 가짜 FBW MCDU를 붙인다. 실제로는 SimBridge에 접속을 시도한다 (없으면 키패드만)
let mcduLink: McduLink | null = null;
if (useMock && mockAircraft === 'fbw') {
  const fake = new FakeFbwMcdu(() => plan);
  mcduLink = fake;
  (source as MockSource).onHEvent = (name) => fake.press(name.replace(/^A320_Neo_CDU_1_BTN_/, ''));
} else if (!useMock) {
  mcduLink = new SimBridgeClient(`ws://${simbridgeAddr}/interfaces/v1/mcdu`);
}
const mcdu = new McduService(source, mcduLink);
const link = mcduLink;
const launcher = !useMock && simbridgeStart && link
  ? new SimBridgeLauncher({ addr: simbridgeAddr, exe: simbridgeExe, isUp: () => link.serverUp })
  : null;
let mcduDirty = false;
let latestSwitches: SwitchValues | null = null;
let simWeights: SimLoad | null = null;
let switchesDirty = false;
mcdu.on('change', () => { mcduDirty = true; });

// --- ATC ---
let atcDirty = false;
// 모의 모드에서는 화면의 복창 문장을 들은 것처럼 흉내낸다. --mock-voice=slip 이면 첫 복창의 숫자를 틀리게 듣는다
const ears = useMock ? new FakeRecognizer(args.includes('--mock-voice=slip')) : new WindowsRecognizer();
const atc = new AtcService({
  nav: () => nav,
  isGa: () => aircraft?.kind === 'cessna',
  tune: (hz) => source.tuneCom1(hz),
  squawk: (code) => source.setSquawk(code),
  speak: (text) => { if (voice.enabled) pc.say(text, voice.volume, 'atc'); },
  hush: () => pc.hush(),
  ears,
  replan: (arr, rwy) => {
    if (!nav || !plan || !latestFlight) throw new Error('경로가 없습니다');
    const p = replan(nav, plan, { arr, rwy }, { lat: latestFlight.lat, lon: latestFlight.lon, next: progress?.next ?? 1, onGround: latestFlight.onGround }, aircraft?.kind === 'cessna');
    setPlan(p, false);
    return p;
  },
  goTo: (i) => tracker.goTo(i)
});
atc.on('change', () => { atcDirty = true; });
// 관제 확인용 모의 비행 (--mock-flight=route)
if (source instanceof MockSource && args.includes('--mock-flight=route')) {
  source.routeFlight = new RouteFlight({ plan: () => plan, next: () => progress?.next ?? 1, gate: () => (plan ? taxiNet(nav, plan.dep.icao)?.gate() ?? null : null), atc: () => atc.pilot }, Number(args.find((a) => a.startsWith('--mock-speed='))?.split('=')[1]) || 15);
}

const voiceMessage = (): VoiceMessage => ({ type: 'voice', settings: voice, learning, family: familyOf(aircraft?.kind), pcAvailable: pc.available });

function setVoice(next: VoiceSettings): void {
  voice = next;
  broadcast(voiceMessage());
  saveVoice(voiceFile, voice).catch((e: Error) => console.warn('[voice] 설정 저장 실패:', e.message));
}

// 음성 명령은 시뮬레이터가 아니라 서버에서 처리한다. 소리는 항상 게임 PC에서 난다
function handleVoice(cmd: Extract<Command, { name: `voice.${string}` }>): void {
  if (cmd.name === 'voice.set') setVoice(mergeVoice(voice, cmd.settings));
  else if (cmd.name === 'voice.learn') {
    learning = cmd.on;
    broadcast(voiceMessage());
  } else if (cmd.name === 'voice.say') pc.say(cmd.text, voice.volume);
}

const routeInfo = (): RouteInfo => ({
  plan,
  navdata: nav && navPath
    ? { airac: nav.meta.airac_cycle ?? null, loadedAt: nav.meta.last_load_timestamp ?? null, path: navPath }
    : null
});

// restartAtc = false: 관제 요청(활주로 변경·회항)으로 바뀐 경로라 관제를 이어 간다
function setPlan(p: RoutePlan | null, restartAtc = true): void {
  plan = p;
  progress = null;
  tracker.setPlan(p);
  mcdu.setPlan(p);
  if (restartAtc) atc.setPlan(p);
  broadcast({ type: 'route', data: routeInfo() });
  writeFile(planFile, JSON.stringify(p)).catch((e: Error) => console.warn('[route] 경로 저장 실패:', e.message));
}
let flightDirty = false;
let latestAp: AutopilotState | null = null;
let apDirty = false;

const statusMessage = (): StatusMessage => ({
  type: 'status',
  sim: simConnected ? 'connected' : 'disconnected',
  source: source.name,
  aircraft,
  apUnavailable
});

// --- HTTP (웹 UI 정적 파일) ---
async function serveStatic(req: IncomingMessage, res: ServerResponse): Promise<void> {
  let urlPath: string;
  try {
    urlPath = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  } catch {
    res.writeHead(400).end(); // %E0 같은 잘못된 주소로 서버가 죽지 않게
    return;
  }
  const rel = normalize(urlPath === '/' ? '/index.html' : urlPath);
  const file = join(webRoot, rel);
  if (!file.startsWith(webRoot + sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found. 웹 UI가 빌드되지 않았다면 `npm run build`를 먼저 실행하세요.');
  }
}

// 브라우저에 열린 다른 웹사이트가 이 서버로 명령을 보내지 못하게 한다 (Origin이 없으면 브라우저가 아니므로 허용)
function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

// --- HTTP API: 경로 ---
function sendJson(res: ServerResponse, code: number, body: unknown): void {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<string> {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 10_000) throw new Error('요청이 너무 큽니다');
  }
  return body;
}

async function handleRoute(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method === 'GET') return sendJson(res, 200, routeInfo());
  if (!sameOrigin(req)) return sendJson(res, 403, { error: 'forbidden' });
  if (req.method === 'DELETE') {
    setPlan(null);
    return sendJson(res, 200, routeInfo());
  }
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method not allowed' });
  if (!nav) return sendJson(res, 503, { error: 'FS2020 항법 데이터(Little Navmap DB)를 찾지 못했습니다' });
  try {
    const body = JSON.parse(await readBody(req)) as RouteRequest;
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
    const request: RouteRequest = { simbrief: str(body.simbrief), dep: str(body.dep), arr: str(body.arr) };
    const p = await buildPlan(nav, request, aircraft?.kind);
    // 기본 기체용 .PLN을 게임 PC에 저장한다 (Cessna 등 GA는 저고도 항로)
    try {
      p.plnPath = await savePln(p, aircraft?.kind === 'cessna' ? 'low' : 'high');
    } catch (e) {
      console.warn('[route] .PLN 저장 실패:', (e as Error).message);
    }
    console.log(`[route] ${p.dep.icao} ${p.dep.rwy ?? ''} → ${p.arr.icao} ${p.arr.rwy ?? ''}: ${p.sid ?? ''} ${p.route} ${p.star ?? ''} (${p.distance} NM)`);
    setPlan(p);
    sendJson(res, 200, routeInfo());
  } catch (e) {
    sendJson(res, 400, { error: (e as Error).message });
  }
}

// --- HTTP API: 지도에 그릴 주변 공항 / VOR / NDB (?s=&w=&n=&e=) ---
function handleMapNav(url: URL, res: ServerResponse): void {
  if (!nav) return sendJson(res, 200, []);
  const [s, w, n, e] = ['s', 'w', 'n', 'e'].map((k) => Number(url.searchParams.get(k)));
  if (![s, w, n, e].every(Number.isFinite) || n - s > 20 || e - w > 30) return sendJson(res, 400, { error: '범위가 잘못됐습니다' });
  sendJson(res, 200, nav.mapItems(s, w, n, e));
}

// --- HTTP API: 공항 유도로 지도 (?icao=) ---
function handleMapTaxi(url: URL, res: ServerResponse): void {
  const icao = url.searchParams.get('icao') ?? '';
  if (!/^[A-Z0-9]{2,5}$/.test(icao)) return sendJson(res, 400, { error: '공항이 잘못됐습니다' });
  const net = taxiNet(nav, icao);
  if (net) sendJson(res, 200, net.map());
  else sendJson(res, 404, { error: '유도로 데이터가 없습니다' });
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const path = url.pathname;
  if (path === '/api/route') void handleRoute(req, res);
  else if (path === '/api/map/nav') handleMapNav(url, res);
  else if (path === '/api/map/taxi') handleMapTaxi(url, res);
  else void serveStatic(req, res);
});

// --- WebSocket ---
const wss = new WebSocketServer({ server, path: WS_PATH, maxPayload: 64 * 1024, verifyClient: ({ req }: { req: IncomingMessage }) => sameOrigin(req) });

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function broadcast(msg: ServerMessage): void {
  const text = JSON.stringify(msg);
  for (const ws of wss.clients) if (ws.readyState === ws.OPEN) ws.send(text);
}

wss.on('connection', (ws, req) => {
  console.log(`[ws] 클라이언트 접속: ${req.socket.remoteAddress}`);
  send(ws, statusMessage());
  if (latestFlight) send(ws, { type: 'flight', data: latestFlight, phase: phase.current, progress });
  send(ws, { type: 'route', data: routeInfo() });
  send(ws, voiceMessage());
  send(ws, { type: 'autopilot', data: latestAp });
  send(ws, { type: 'mcdu', data: mcdu.state() });
  send(ws, { type: 'atc', data: atc.state() });
  send(ws, { type: 'switches', data: latestSwitches, load: simWeights });
  let talking = false;
  ws.on('message', (raw) => {
    const cmd = parseCommand(raw.toString());
    if (cmd?.name === 'atc.listen') talking = cmd.on;
    if (cmd && cmd.name.startsWith('voice.')) handleVoice(cmd as Extract<Command, { name: `voice.${string}` }>);
    else if (cmd && cmd.name.startsWith('mcdu.')) mcdu.handle(cmd as Extract<Command, { name: `mcdu.${string}` }>);
    else if (cmd && cmd.name.startsWith('atc.')) atc.handle(cmd as Extract<Command, { name: `atc.${string}` }>);
    else if (cmd) source.execute(cmd);
    else console.warn('[ws] 잘못된 메시지 무시:', raw.toString().slice(0, 200));
  });
  ws.on('close', () => {
    // 누른 채로 접속이 끊기면 마이크를 닫는다
    if (talking) atc.handle({ name: 'atc.listen', on: false });
    console.log(`[ws] 클라이언트 종료: ${req.socket.remoteAddress}`);
  });
});

const FCU_TARGETS = new Set(['spd', 'hdg', 'alt', 'vs']);

// UI에서 온 명령을 최소한으로 검증한다 (같은 LAN의 태블릿만 접속한다고 가정)
function parseCommand(text: string): Command | null {
  let msg: ClientMessage;
  try { msg = JSON.parse(text) as ClientMessage; } catch { return null; }
  const c = msg?.type === 'command' ? (msg.command as Command | undefined) : undefined;
  if (!c || typeof c.name !== 'string') return null;
  switch (c.name) {
    case 'fcu.adjust':
      return FCU_TARGETS.has(c.target) && Number.isFinite(c.delta) && Math.abs(c.delta) <= 10000 ? c : null;
    case 'fcu.push':
    case 'fcu.pull':
      return FCU_TARGETS.has(c.target) ? c : null;
    case 'mode.toggle':
      return typeof c.mode === 'string' ? c : null;
    case 'hdg.sync':
      return c;
    case 'simrate':
      return c.dir === 1 || c.dir === -1 ? c : null;
    case 'voice.set':
      return c.settings && typeof c.settings === 'object' ? c : null;
    case 'voice.learn':
      return typeof c.on === 'boolean' ? c : null;
    case 'voice.say':
      return typeof c.text === 'string' && c.text.length <= 200 ? c : null;
    case 'mcdu.key':
      return typeof c.key === 'string' && (MCDU_KEYS as readonly string[]).includes(c.key) ? c : null;
    case 'mcdu.run':
      return ['all', 'step', 'stop', 'continue', 'retry'].includes(c.action) && (c.step === undefined || Number.isInteger(c.step)) ? c : null;
    case 'mcdu.select':
      return Number.isInteger(c.step) ? c : null;
    case 'mcdu.pauseEach':
      return typeof c.on === 'boolean' ? c : null;
    case 'atc.reply':
    case 'atc.unable':
      return Number.isInteger(c.id) ? c : null;
    case 'atc.listen':
      return typeof c.on === 'boolean' ? c : null;
    case 'atc.repeat':
    case 'atc.tune':
      return c;
    case 'atc.request':
      return ATC_REQUESTS.includes(c.kind) && (c.value === undefined || (typeof c.value === 'string' && c.value.length <= 10)) ? c : null;
    default:
      return null;
  }
}

source.on('connection', (connected) => {
  simConnected = connected;
  if (!connected) {
    aircraft = null;
    apUnavailable = null;
    latestFlight = null;
    latestAp = null;
    phase.reset();
    callouts.reset();
    mcdu.setAircraft(null);
    atc.reset();
    launcher?.setWanted(false);
    latestSwitches = null;
    simWeights = null;
    mcdu.setSim(null);
    broadcast({ type: 'autopilot', data: null });
    broadcast({ type: 'switches', data: null, load: null });
  }
  broadcast(statusMessage());
});
source.on('aircraft', (info, unavailable) => {
  if (info.title !== aircraft?.title) {
    phase.reset();
    callouts.reset();
  }
  const changed = info.title !== aircraft?.title;
  aircraft = info;
  if (changed) atc.reset();
  mcdu.setAircraft(info.kind);
  launcher?.setWanted(info.kind === 'fbw-a32nx');
  broadcast(voiceMessage());
  apUnavailable = unavailable;
  broadcast(statusMessage());
});
source.on('switches', (values) => {
  latestSwitches = values;
  // 무게는 지상에서 이륙 전까지만 읽는다 (이륙 후에는 마지막 값을 유지해 속도가 흔들리지 않게)
  if (latestFlight?.onGround !== false && (phase.current === 'preflight' || phase.current === 'taxi')) {
    simWeights = simLoad(values);
    mcdu.setSim(simWeights);
  }
  switchesDirty = true;
});
source.on('autopilot', (state) => {
  latestAp = state;
  apDirty = true;
});
source.on('radio', (state) => atc.setRadio(state));
source.on('callsign', (id) => atc.setCallsign(simCallsign(id)));
source.on('joystick', (device, button) => {
  if (learning) {
    learning = false;
    console.log(`[voice] 체크리스트 버튼: 조이스틱 ${device} 버튼 ${button}`);
    setVoice({ ...voice, joystick: { device, button } });
  } else if (voice.joystick && voice.joystick.device === device && voice.joystick.button === button) {
    broadcast({ type: 'checklist.next' });
  }
});
source.on('flight', (data) => {
  latestFlight = data;
  phase.update(data);
  const family = familyOf(aircraft?.kind);
  for (const id of callouts.update(data, phase.current, plan)) {
    if (!isOn(voice, family, id)) continue;
    const phrase = CALLOUTS.find((c) => c.id === id)!.phrase;
    console.log(`[voice] ${phrase}`);
    pc.say(phrase, voice.volume);
  }
  progress = tracker.update(data, data.onGround);
  atc.update(data, phase.current, progress);
  flightDirty = true;
});

setInterval(() => {
  if (flightDirty && latestFlight) {
    broadcast({ type: 'flight', data: latestFlight, phase: phase.current, progress });
    flightDirty = false;
  }
  if (apDirty) {
    broadcast({ type: 'autopilot', data: latestAp });
    apDirty = false;
  }
  if (mcduDirty) {
    broadcast({ type: 'mcdu', data: mcdu.state() });
    mcduDirty = false;
  }
  if (atcDirty) {
    broadcast({ type: 'atc', data: atc.state() });
    atcDirty = false;
  }
  if (switchesDirty) {
    broadcast({ type: 'switches', data: latestSwitches, load: simWeights });
    switchesDirty = false;
  }
}, BROADCAST_MS);

server.listen(port, () => {
  console.log(`Tablet EFB 브리지 서버 시작 (데이터: ${useMock ? `모의 데이터 / ${mockAircraft}` : 'SimConnect'})`);
  console.log(`태블릿 브라우저에서 아래 주소로 접속하세요:`);
  for (const addrs of Object.values(networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal) console.log(`  http://${a.address}:${port}`);
    }
  }
  console.log(`  http://localhost:${port} (이 PC)`);
  source.start();
  ears.open();
  void loadRouteData();
  void loadVoice(voiceFile).then((v) => { voice = v; broadcast(voiceMessage()); });
});

// 항법 데이터는 항로망을 만드는 데 몇 초 걸리므로 서버를 띄운 뒤에 불러온다
async function loadRouteData(): Promise<void> {
  navPath = findNavDbPath(navdbArg);
  if (!navPath) {
    console.log('[route] Little Navmap DB를 찾지 못해 ROUTE 탭을 쓸 수 없습니다 (--navdb=경로 로 지정 가능)');
    return;
  }
  try {
    nav = await openNavDb(navPath);
    console.log(`[route] FS2020 항법 데이터: ${navPath} (${nav.meta.last_load_timestamp ?? '?'} 로드분, 항로망 ${nav.graphMs}ms)`);
  } catch (e) {
    console.warn(`[route] 항법 데이터를 열지 못했습니다: ${(e as Error).message}`);
  }
  try {
    const saved = JSON.parse(await readFile(planFile, 'utf8')) as RoutePlan | null;
    if (saved?.fixes && saved.prep) {
      plan = saved;
      tracker.setPlan(saved);
      mcdu.setPlan(saved);
      atc.setPlan(saved);
      console.log(`[route] 저장된 경로 불러옴: ${saved.dep.icao} → ${saved.arr.icao}`);
    }
  } catch { /* 저장된 경로 없음 */ }
  broadcast({ type: 'route', data: routeInfo() });
  atcDirty = true;
}

function shutdown(): void {
  source.stop();
  mcduLink?.stop();
  launcher?.stop();
  pc.stop();
  ears.close();
  server.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
