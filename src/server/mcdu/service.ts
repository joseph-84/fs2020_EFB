import { EventEmitter } from 'node:events';
import {
  MCDU_KEYS, mcduText,
  type AircraftKind, type Command, type McduScreen, type McduState, type McduStep, type RoutePlan
} from '../../shared/protocol.js';
import type { SimSource } from '../sim/source.js';
import type { McduLink } from './simbridge.js';
import { effectivePrep, type SimLoad } from '../../shared/fuel.js';

// MCDU 자동 입력 + 터치 키패드.
// 키는 FBW + SimBridge면 SimBridge로, 아니면 MobiFlight WASM 모듈로 H:A320_Neo_CDU_1_BTN_<키>를 보낸다.
// FBW + SimBridge(화면을 읽을 수 있음): 화면을 보면서 목록에서 줄을 찾아 누른다 → 경로까지 전부 자동.
// 화면을 못 읽을 때: 줄 위치가 고정된 INIT / INIT B / PERF만 시간 간격을 두고 넣는다.

const KEY_SET = new Set<string>(MCDU_KEYS);
const CHAR_KEY: Record<string, string> = { '/': 'DIV', '.': 'DOT', ' ': 'SP', '-': 'PLUSMINUS' };

// FBW는 글자 키를 150~200ms 뒤에 처리한다(무작위). 간격이 짧으면 순서가 뒤바뀔 수 있다
const CHAR_MS = 240;
// 화면을 못 읽을 때 기다리는 시간
const BLIND_PAGE_MS = 1200;
const BLIND_LSK_MS = 1800;
// 화면을 읽을 때: 마지막 변화 뒤 이만큼 조용하면 처리 끝으로 본다
const QUIET_MS = 450;
const SETTLE_TIMEOUT_MS = 4000;

class Stopped extends Error {}
class McduError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fl = (ft: number | null) => (ft === null ? null : String(Math.round(ft / 100)).padStart(3, '0'));
const tons = (v: number | null | undefined) => (v === null || v === undefined ? null : (v / 1000).toFixed(1));

// 칸 글자 정리: 선택 표시 {, }, <, >, *, [, ] 를 떼고 공백으로 나눈다
function tokens(cell: string): string[] {
  return mcduText(cell).trim().replace(/^[{<[]+/, '').replace(/[}>*\]]+$/, '').trim().split(/\s+/).filter(Boolean);
}
// FBW 목록에서 선택 가능한 줄은 "{" 또는 "}"로 시작/끝난다. 이미 선택된 줄은 공백이다
const selectable = (cell: string) => /^\s*[{<]|[}>]\s*$/.test(mcduText(cell));

// 항로 문자열 "SEL A582 SOT Z50 BULTI" → [A582→SOT, Z50→BULTI]
function airwayPairs(route: string): Array<{ via: string; to: string }> {
  const t = route.trim().split(/\s+/).filter(Boolean);
  const out: Array<{ via: string; to: string }> = [];
  for (let i = 1; i + 1 < t.length; i += 2) out.push({ via: t[i], to: t[i + 1] });
  return out;
}

// FBW 접근 이름: ILS07, RNV25-Y, VOR07 … (ApproachUtils.shortApproachName)
function approachMatcher(p: RoutePlan): ((t: string) => boolean) | null {
  if (!p.appr || !p.arr.rwy) return null;
  const rwy = p.arr.rwy, sfx = p.appr.suffix ? `-${p.appr.suffix}` : '';
  const type = p.appr.type === 'GPS' ? 'RNAV' : p.appr.type;
  const prefix = { RNAV: 'RNV', LOCB: 'BAC', VORDME: 'VOR', NDBDME: 'NDB' }[type] ?? type.slice(0, 3);
  return (t) => t === `${prefix}${rwy}${sfx}` || (t.endsWith(`${rwy}${sfx}`) && t.startsWith(prefix.slice(0, 2)));
}

type Run = (c: Ctx) => Promise<void>;
interface StepDef { meta: McduStep; run: Run | null }

export interface McduServiceEvents { change: [] }

export class McduService extends EventEmitter<McduServiceEvents> {
  private kind: AircraftKind | null = null;
  private plan: RoutePlan | null = null;
  private sim: SimLoad | null = null;
  private steps: StepDef[] = [];
  private builtFor = '';
  private selected = 0;
  private running = false;
  private waiting = false;
  private pauseEach = true;
  private activity: string | null = null;
  private progress = 0;
  private message: string | null = null;
  private abort = false;
  private resume: ((d: 'continue' | 'retry' | 'stop') => void) | null = null;

  constructor(private readonly source: SimSource, private readonly link: McduLink | null) {
    super();
    link?.on('change', () => { this.rebuild(); this.emit('change'); });
    source.on('wasm', () => this.emit('change'));
  }

  setAircraft(kind: AircraftKind | null): void {
    if (kind === this.kind) return;
    this.kind = kind;
    this.stopRun();
    this.rebuild(true);
    this.emit('change');
  }

  // 시뮬레이터 실제 무게·연료 (SimBrief가 없을 때 INIT B·PERF 값에 쓴다)
  setSim(sim: SimLoad | null): void {
    const sig = (x: SimLoad | null) => (x ? `${Math.round(x.zfw / 100)}|${Math.round(x.fuel / 100)}` : '');
    if (sig(sim) === sig(this.sim)) return;
    this.sim = sim;
    const before = this.builtFor;
    this.rebuild();
    if (this.builtFor !== before) this.emit('change');
  }

  setPlan(plan: RoutePlan | null): void {
    this.plan = plan;
    this.stopRun();
    this.rebuild(true);
    this.emit('change');
  }

  private get airbus() { return this.kind === 'fbw-a32nx' || this.kind === 'asobo-a320'; }
  private get screen(): McduScreen | null { return this.kind === 'fbw-a32nx' ? this.link?.screen ?? null : null; }
  private get guided() { return this.screen !== null; }

  keysPath(): McduState['keys'] {
    if (this.screen) return 'simbridge';
    if (this.source.wasm === 'ok') return 'mobiflight';
    return null;
  }

  press(key: string): boolean {
    if (!KEY_SET.has(key) || !this.airbus) return false;
    if (this.screen && this.link) return this.link.press(key);
    return this.source.execCalculator(`(>H:A320_Neo_CDU_1_BTN_${key})`);
  }

  state(): McduState {
    return {
      supported: this.airbus,
      keys: this.airbus ? this.keysPath() : null,
      wasm: this.source.wasm,
      simbridge: this.screen !== null,
      simbridgeServer: this.link?.serverUp ?? false,
      simbridgeAddr: this.link?.addr ?? null,
      aircraft: this.kind === 'fbw-a32nx' ? 'fbw' : this.kind === 'asobo-a320' ? 'asobo' : null,
      screen: this.screen,
      steps: this.steps.map((s) => s.meta),
      selected: this.selected,
      running: this.running,
      waiting: this.waiting,
      pauseEach: this.pauseEach,
      activity: this.activity,
      progress: this.progress,
      message: this.message
    };
  }

  handle(cmd: Extract<Command, { name: `mcdu.${string}` }>): void {
    if (cmd.name === 'mcdu.key') { this.press(cmd.key); return; }
    if (cmd.name === 'mcdu.pauseEach') { this.pauseEach = cmd.on; this.emit('change'); return; }
    if (cmd.name === 'mcdu.select') {
      if (!this.running && cmd.step >= 0 && cmd.step < this.steps.length) { this.selected = cmd.step; this.emit('change'); }
      return;
    }
    switch (cmd.action) {
      case 'all':
      case 'step':
        if (this.running || !this.airbus) return;
        if (!this.keysPath()) { this.message = 'MCDU 키를 보낼 수 없어요. MobiFlight WASM 모듈이나 SimBridge를 확인해 주세요.'; this.emit('change'); return; }
        void this.run(cmd.step ?? this.selected, cmd.action === 'step');
        return;
      case 'stop': this.stopRun(); return;
      case 'continue': case 'retry': this.resume?.(cmd.action); return;
    }
  }

  private stopRun(): void {
    if (!this.running) return;
    this.abort = true;
    this.resume?.('stop');
  }

  // 단계 목록은 기체·경로·화면 연결이 바뀔 때 다시 만든다. 같은 구성이면 진행 상태를 유지한다
  private rebuild(force = false): void {
    if (this.running) return;
    const simKey = this.plan && !this.plan.prep.weights && this.sim ? `${Math.round(this.sim.zfw / 100)}|${Math.round(this.sim.fuel / 100)}` : '';
    const key = `${this.kind}|${this.plan?.loadedAt}|${this.guided}|${simKey}`;
    if (!force && key === this.builtFor) return;
    const prev = new Map(this.steps.map((s) => [s.meta.id, s.meta.state] as const));
    this.builtFor = key;
    this.steps = this.airbus && this.plan ? buildSteps({ ...this.plan, prep: effectivePrep(this.plan, null, this.sim, false) }, this.kind === 'fbw-a32nx', this.guided) : [];
    if (!force) for (const s of this.steps) if (s.run && prev.get(s.meta.id) === 'done') s.meta.state = 'done';
    this.selected = Math.max(0, this.steps.findIndex((s) => s.run && s.meta.state !== 'done'));
    this.message = this.airbus && !this.plan ? 'ROUTE 탭에서 경로를 먼저 불러오세요.' : null;
  }

  private async run(from: number, only: boolean): Promise<void> {
    this.running = true;
    this.abort = false;
    this.message = null;
    this.emit('change');
    const ctx = new Ctx(this);
    try {
      for (let i = from; i < this.steps.length; i++) {
        if (only && i !== from) break;
        const step = this.steps[i];
        if (!step.run) {
          if (only) this.message = step.meta.note ?? '이 단계는 자동으로 넣지 않아요.';
          continue;
        }
        this.selected = i;
        step.meta.state = 'live';
        step.meta.note = null;
        this.progress = 0;
        this.emit('change');
        let retry = false;
        try {
          await step.run(ctx);
          step.meta.state = 'done';
        } catch (e) {
          if (e instanceof Stopped) { step.meta.state = 'wait'; break; }
          step.meta.state = 'error';
          step.meta.note = e instanceof McduError ? e.message : `오류: ${(e as Error).message}`;
          this.message = `${step.meta.title}: ${step.meta.note} 키패드로 고친 뒤 "계속"을 누르거나 "다시"로 이 단계를 다시 넣으세요.`;
          const d = await this.waitUser();
          if (d === 'stop') break;
          retry = d === 'retry';
          if (!retry) step.meta.note = `${step.meta.note} (넘어감)`;
        } finally {
          this.activity = null;
        }
        if (retry) { i--; continue; }
        const next = this.steps.findIndex((s, j) => j > i && s.run);
        if (next < 0 || only) { if (next >= 0) this.selected = next; continue; }
        this.selected = next;
        if (this.pauseEach) {
          this.message = `${step.meta.title} 완료. MCDU를 확인하고 "계속"을 누르세요.`;
          const d = await this.waitUser();
          if (d === 'stop') break;
          if (d === 'retry') { i--; continue; }
        }
        this.message = null;
      }
      if (!this.abort && !only && this.steps.every((s) => !s.run || s.meta.state === 'done')) {
        this.message = this.guided
          ? '자동 입력을 마쳤어요. F-PLN의 DISCONTINUITY와 각 페이지 값을 확인하세요.'
          : '자동 입력을 마쳤어요. 각 페이지 값을 확인하세요.';
      }
    } finally {
      if (this.abort) this.message = '중지했어요.';
      this.running = false;
      this.waiting = false;
      this.activity = null;
      this.progress = 0;
      this.emit('change');
    }
  }

  private waitUser(): Promise<'continue' | 'retry' | 'stop'> {
    if (this.abort) return Promise.resolve('stop');
    this.waiting = true;
    this.emit('change');
    return new Promise((res) => {
      this.resume = (d) => {
        this.resume = null;
        this.waiting = false;
        if (d !== 'stop') this.message = null;
        res(d);
      };
    });
  }

  // --- Ctx에서 쓰는 내부 접근 ---
  /** @internal */ _check(): void { if (this.abort) throw new Stopped(); }
  /** @internal */ _activity(text: string, progress?: number): void {
    this.activity = text;
    if (progress !== undefined) this.progress = Math.max(this.progress, Math.min(1, progress));
    this.emit('change');
  }
  /** @internal */ _screen(): McduScreen | null { return this.screen; }
  /** @internal */ _version(): number { return this.link?.version ?? 0; }
  /** @internal */ _guided(): boolean { return this.guided; }
}

// 단계 실행 도구
class Ctx {
  constructor(private readonly s: McduService) {}

  get guided() { return this.s._guided(); }

  private async press(key: string): Promise<void> {
    this.s._check();
    if (!this.s.press(key)) throw new McduError(`키(${key})를 보내지 못했어요.`);
  }

  private async settle(prev: number): Promise<void> {
    const start = Date.now();
    let last = this.s._version();
    let changedAt = last !== prev ? Date.now() : 0;
    while (Date.now() - start < SETTLE_TIMEOUT_MS) {
      await sleep(50);
      this.s._check();
      const v = this.s._version();
      if (v !== last) { last = v; changedAt = Date.now(); }
      if (changedAt && Date.now() - changedAt >= QUIET_MS) return;
    }
  }

  private scr(): McduScreen {
    const s = this.s._screen();
    if (!s) throw new McduError('MCDU 화면 연결(SimBridge)이 끊겼어요.');
    return s;
  }

  scratch(): string { return this.guided ? mcduText(this.scr().scratchpad).trim() : ''; }
  title(): string { return this.guided ? mcduText(this.scr().title).trim() : ''; }
  // n번째 줄 선택 키 옆의 칸 (n = 1~6)
  cell(side: 'L' | 'R', n: number): string { return this.scr().lines[n * 2 - 1]?.[side === 'L' ? 0 : 1] ?? ''; }
  label(side: 'L' | 'R' | 'C', n: number): string { return this.scr().lines[n * 2 - 2]?.[side === 'L' ? 0 : side === 'R' ? 1 : 2] ?? ''; }
  all(): string { const s = this.scr(); return [s.title, ...s.lines.flat()].map(mcduText).join(' '); }

  // 페이지 키 (INIT, FPLN, PERF, NEXTPAGE …)
  async key(k: string, progress?: number): Promise<void> {
    this.s._activity(k, progress);
    const v = this.s._version();
    await this.press(k);
    if (this.guided) await this.settle(v); else await sleep(BLIND_PAGE_MS);
  }

  // 스크래치패드에 글자 입력
  async type(text: string): Promise<void> {
    if (this.guided) await this.clearScratch();
    for (const ch of text.toUpperCase()) {
      const k = CHAR_KEY[ch] ?? ch;
      if (!KEY_SET.has(k)) throw new McduError(`입력할 수 없는 글자: ${ch}`);
      await this.press(k);
      await sleep(CHAR_MS);
    }
    if (this.guided) {
      await sleep(300);
      if (this.scratch() !== text.toUpperCase()) throw new McduError(`스크래치패드가 "${this.scratch()}"예요 ("${text}"를 넣으려 했어요).`);
    }
  }

  private async clearScratch(): Promise<void> {
    for (let i = 0; i < 30 && this.scratch() !== ''; i++) {
      const v = this.s._version();
      await this.press('CLR');
      await this.settle(v);
    }
    if (this.scratch() !== '') throw new McduError(`스크래치패드를 비우지 못했어요: ${this.scratch()}`);
  }

  // 줄 선택 키. check=true면 처리 후 스크래치패드에 남은 글자(오류 메시지)가 있는지 본다
  async lsk(k: string, what: string, progress?: number, check = true): Promise<void> {
    this.s._activity(`${k} ${what}`, progress);
    const v = this.s._version();
    await this.press(k);
    if (!this.guided) { await sleep(BLIND_LSK_MS); return; }
    await this.settle(v);
    if (check && this.scratch() !== '') throw new McduError(`MCDU가 "${this.scratch()}"라고 해요 (${k} ${what}).`);
  }

  async enter(k: string, value: string, progress?: number): Promise<void> {
    this.s._activity(`${k} ← ${value}`, progress);
    await this.type(value);
    await this.lsk(k, `← ${value}`, progress);
  }

  expect(re: RegExp, what: string): void {
    if (!re.test(this.all())) throw new McduError(`${what} 화면이 아니에요 (지금: ${this.title() || '제목 없음'}).`);
  }

  // 화면 1~6줄에서 조건에 맞는 칸을 찾는다. 없으면 위/아래 키로 넘겨 가며 찾는다
  async find(pred: (tok: string[], cell: string) => boolean, what: string, sides: Array<'L' | 'R'> = ['L'], rows = [1, 2, 3, 4, 5, 6]): Promise<string> {
    const scan = () => {
      for (const n of rows) for (const side of sides) {
        const c = this.cell(side, n);
        if (c && pred(tokens(c), c)) return { key: `${side}${n}`, cell: c };
      }
      return null;
    };
    const seen = new Set<string>();
    const sig = () => JSON.stringify(this.scr().lines);
    for (const dir of ['UP', 'DOWN'] as const) {
      for (let i = 0; i < 15; i++) {
        const hit = scan();
        if (hit) { this.lastFound = hit.cell; return hit.key; }
        seen.add(sig());
        const arrows = this.scr().arrows;
        if (!(dir === 'UP' ? arrows[0] : arrows[1])) break;
        await this.key(dir);
        if (seen.has(sig())) break;
      }
    }
    throw new McduError(`${what}을(를) MCDU 목록에서 찾지 못했어요.`);
  }
  lastFound = '';

  // TMPY 비행계획이면 INSERT*
  async insert(progress?: number): Promise<void> {
    if (this.guided) {
      if (!/INSERT/.test(mcduText(this.cell('R', 6)))) return;
    }
    await this.lsk('R6', 'INSERT', progress);
  }

  // F-PLN에서 지점을 찾아 LAT REV를 연다
  async latRev(ident: string, airport: boolean, progress?: number): Promise<void> {
    await this.key('FPLN', progress);
    const k = await this.find((t) => (airport ? (t[0] ?? '').startsWith(ident) : t[0] === ident), `F-PLN의 ${ident}`);
    await this.lsk(k, `${ident} LAT REV`, progress, false);
    this.expect(/LAT REV/, 'LAT REV');
  }
}

// --- 단계 정의 ---
function buildSteps(p: RoutePlan, fbw: boolean, guided: boolean): StepDef[] {
  const w = p.prep.weights, f = p.prep.fuel, to = p.prep.takeoff;
  const flaps = to?.flaps ? /\d/.exec(to.flaps)?.[0] ?? null : null;
  const crz = fl(p.crzAlt);
  const step = (id: string, title: string, page: string, values: string, run: Run | null, note: string | null = null, skip = false): StepDef =>
    ({ meta: { id, title, page, values, state: run ? 'wait' : skip ? 'skip' : 'manual', note }, run });
  const vals = (...a: Array<[string, string | number | null | undefined]>) =>
    a.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => `${k} ${v}`).join(' · ') || '넣을 값 없음';

  const fromTo = `${p.dep.icao}/${p.arr.icao}`;
  const steps: StepDef[] = [];

  // 1. INIT A
  steps.push(step('init', 'INIT A', 'INIT',
    vals(['FROM/TO', fbw ? fromTo : null], ['FLT', p.prep.flightNo], ['CI', p.costIndex], ['CRZ', crz ? `FL${crz}` : null]),
    async (c) => {
      await c.key('INIT', 0.05);
      if (c.guided) { if (/FUEL|ZFW/.test(c.all())) await c.key('PREVPAGE'); c.expect(/INIT/, 'INIT A'); }
      if (fbw && !(c.guided && mcduText(c.cell('R', 1)).includes(fromTo))) {
        await c.enter('R1', fromTo, 0.3);
        // FROM/TO를 넣으면 ROUTE SELECTION 화면으로 간다 → RETURN
        if (!c.guided) await c.lsk('L6', 'RETURN', 0.4, false);
        else if (!/^INIT/.test(c.title())) await c.lsk(await c.find((t) => t.includes('RETURN'), 'RETURN', ['L'], [6]), 'RETURN', 0.4, false);
        if (c.guided && !/^INIT/.test(c.title())) await c.key('INIT');
      }
      const has = (side: 'L' | 'R', n: number, v: string) => c.guided && mcduText(c.cell(side, n)).replace(/\s/g, '').includes(v);
      if (p.prep.flightNo && !has('L', 3, p.prep.flightNo)) await c.enter('L3', p.prep.flightNo, 0.6);
      if (p.costIndex !== null && !has('L', 5, String(p.costIndex))) await c.enter('L5', String(p.costIndex), 0.8);
      if (crz && !has('L', 6, `FL${crz}`)) await c.enter('L6', crz, 1);
    }, fbw ? null : 'FROM/TO는 월드맵 .PLN으로 들어가므로 넣지 않아요.'));

  // 2~4. 경로: FBW + SimBridge만 자동
  const routeAuto = fbw && guided;
  const routeRun = (r: Run) => (routeAuto ? r : null);
  const routeNote = fbw
    ? 'SimBridge를 켜면 자동으로 넣어요. 지금은 키패드로 직접 넣으세요.'
    : '월드맵에서 .PLN을 불러오면 들어가요 (ROUTE 탭에서 저장).';
  const skipRoute = !fbw;

  steps.push(step('dep', '출발 (활주로·SID)', `F-PLN → ${p.dep.icao} LAT REV → DEPARTURE`,
    vals(['RWY', p.dep.rwy], ['SID', p.sid ?? 'NONE'], ['TRANS', p.sidTrans]),
    routeRun(async (c) => {
      await c.latRev(p.dep.icao, true, 0.1);
      await c.lsk(await c.find((_t, cell) => mcduText(cell).includes('DEPARTURE'), '<DEPARTURE', ['L'], [1]), 'DEPARTURE', 0.2, false);
      c.expect(/DEPARTURE/, 'DEPARTURES');
      if (p.dep.rwy) {
        const rwy = p.dep.rwy;
        if (/SIDS/.test(mcduText(c.label('L', 2))) && !mcduText(c.cell('L', 1)).includes(rwy)) await c.key('NEXTPAGE');
        if (!/SIDS/.test(mcduText(c.label('L', 2)))) {
          const k = await c.find((t) => (t[0] ?? '').split('-')[0] === rwy, `활주로 ${rwy}`, ['L'], [2, 3, 4, 5]);
          if (selectable(c.lastFound)) await c.lsk(k, `RWY ${rwy}`, 0.45, false);
          else await c.key('NEXTPAGE');
        }
      }
      if (p.sid) {
        const sid = p.sid;
        const k = await c.find((t) => t[0] === sid, `SID ${sid}`, ['L'], [2, 3, 4, 5]);
        if (selectable(c.lastFound)) await c.lsk(k, `SID ${sid}`, 0.7, false);
        if (p.sidTrans) {
          const tr = p.sidTrans;
          const kt = await c.find((t) => t.at(-1) === tr, `TRANS ${tr}`, ['R'], [2, 3, 4, 5]);
          if (selectable(c.lastFound)) await c.lsk(kt, `TRANS ${tr}`, 0.85, false);
        }
      }
      await c.insert(1);
    }), routeAuto ? null : routeNote, skipRoute));

  const pairs = airwayPairs(p.route);
  const first = p.route.trim().split(/\s+/)[0] ?? null;
  steps.push(step('route', '항로', 'F-PLN → LAT REV → AIRWAYS / NEXT WPT',
    p.route || '넣을 값 없음',
    first ? routeRun(async (c) => {
      const total = pairs.length + 1;
      // SID가 없으면 출발 공항 다음에 첫 지점을 넣는다
      if (!p.sid) {
        await c.latRev(p.dep.icao, true);
        c.expect(/NEXT WPT/, 'LAT REV NEXT WPT');
        await c.enter('R3', first, 0.5 / total);
        await c.insert(1 / total);
      }
      let anchor = first, i = 0;
      while (i < pairs.length) {
        if (pairs[i].via === 'DCT') {
          await c.latRev(anchor, false);
          c.expect(/NEXT WPT/, 'LAT REV NEXT WPT');
          await c.enter('R3', pairs[i].to);
          anchor = pairs[i].to;
          i++;
          await c.insert((i + 1) / total);
          continue;
        }
        await c.latRev(anchor, false);
        await c.lsk(await c.find((_t, cell) => mcduText(cell).includes('AIRWAYS'), 'AIRWAYS>', ['R'], [5]), 'AIRWAYS', undefined, false);
        c.expect(/AIRWAYS/, 'AIRWAYS');
        let n = 0;
        while (i < pairs.length && pairs[i].via !== 'DCT' && n < 5) {
          const { via, to: fix } = pairs[i];
          const kv = await c.find((_t, cell) => mcduText(cell).trim().startsWith('['), 'VIA 입력 칸', ['L'], [1, 2, 3, 4, 5]);
          await c.enter(kv, via);
          const kt = await c.find((_t, cell) => mcduText(cell).trim().startsWith('['), 'TO 입력 칸', ['R'], [1, 2, 3, 4, 5]);
          await c.enter(kt, fix, (i + 1.5) / total);
          anchor = fix;
          i++;
          n++;
        }
        await c.insert((i + 1) / total);
      }
    }) : null, first && routeAuto ? null : routeNote, skipRoute));

  const apprMatch = approachMatcher(p);
  const apprText = p.appr ? p.appr.label : null;
  steps.push(step('arr', '도착 (STAR·접근)', `F-PLN → ${p.arr.icao} LAT REV → ARRIVAL`,
    vals(['APPR', apprText], ['VIA', p.via], ['STAR', p.star ?? 'NONE'], ['TRANS', p.starTrans]),
    routeRun(async (c) => {
      await c.latRev(p.arr.icao, true, 0.1);
      await c.lsk(await c.find((_t, cell) => mcduText(cell).includes('ARRIVAL'), 'ARRIVAL>', ['R'], [1]), 'ARRIVAL', 0.2, false);
      c.expect(/ARRIVAL/, 'ARRIVAL');
      const starList = () => /STARS/.test(mcduText(c.label('L', 3)));
      const vias = async () => {
        if (!/APPROACH VIAS/.test(c.title())) return;
        if (p.via) {
          const via = p.via;
          const k = await c.find((t) => t[0] === via, `VIA ${via}`, ['L'], [1, 2, 3, 4, 5]);
          await c.lsk(k, `VIA ${via}`, undefined, false);
        }
        if (/APPROACH VIAS/.test(c.title())) await c.lsk('L6', 'RETURN', undefined, false);
      };
      if (apprMatch && apprText) {
        if (starList()) await c.key('NEXTPAGE');
        const k = await c.find((t) => apprMatch(t[0] ?? ''), `접근 ${apprText}`, ['L'], [3, 4, 5]);
        if (selectable(c.lastFound)) await c.lsk(k, `APPR ${apprText}`, 0.45, false);
        else await c.key('NEXTPAGE');
        await vias();
      }
      if (p.via && !p.star && /<VIAS/.test(mcduText(c.cell('L', 2)))) { await c.lsk('L2', 'VIAS', undefined, false); await vias(); }
      if (p.star) {
        const star = p.star;
        if (!starList()) await c.key('NEXTPAGE');
        const k = await c.find((t) => t[0] === star, `STAR ${star}`, ['L'], [3, 4, 5]);
        if (selectable(c.lastFound)) await c.lsk(k, `STAR ${star}`, 0.7, false);
        await vias();
        if (p.starTrans) {
          const tr = p.starTrans;
          const kt = await c.find((t) => t.at(-1) === tr, `TRANS ${tr}`, ['R'], [3, 4, 5]);
          if (selectable(c.lastFound)) await c.lsk(kt, `TRANS ${tr}`, 0.85, false);
        }
      }
      await c.insert(1);
    }), routeAuto ? null : routeNote, skipRoute));

  // 5. INIT B (FBW만, 엔진 시동 전)
  const zfw = w?.zfw ? tons(w.zfw) : null;
  const zfwcg = w?.zfwcg ?? null;
  // 시뮬레이터에 실제로 실린 연료가 있으면 그 값 (SimBrief 없이 월드맵에서 넣은 경우)
  const block = tons(p.prep.weightSrc === 'sim' && p.prep.sim ? p.prep.sim.fuel : f?.block);
  steps.push(step('initb', '연료·무게', fbw ? 'INIT B (엔진 시동 전)' : '월드맵 무게 및 균형',
    vals(['ZFW', zfw], ['ZFWCG', zfwcg ?? (fbw ? 'flyPad' : null)], ['BLOCK', block]),
    fbw ? async (c) => {
      await c.key('INIT', 0.1);
      if (!c.guided || !/ZFW/.test(c.all())) await c.key('NEXTPAGE', 0.2);
      if (c.guided) c.expect(/ZFW/, 'INIT B');
      if (zfw && zfwcg !== null) await c.enter('R1', `${zfw}/${zfwcg.toFixed(1)}`, 0.6);
      else {
        // 비워 두고 누르면 FBW가 flyPad 탑재 값으로 스크래치패드를 채운다 → 한 번 더 누르면 입력
        await c.lsk('R1', 'ZFW/ZFWCG (flyPad 값)', 0.4, false);
        await c.lsk('R1', 'ZFW/ZFWCG', 0.6);
      }
      if (block) await c.enter('R2', block, 1);
    } : null, fbw ? null : '기본 A320은 월드맵에서 무게·연료를 정해요.', !fbw));

  // 6. PERF TAKE OFF
  steps.push(step('perf', '이륙 성능', 'PERF TAKE OFF',
    vals(['V1', to?.v1], ['VR', to?.vr], ['V2', to?.v2], ['FLAPS', flaps], ['FLEX', to?.flex]),
    to && (to.v1 || flaps || to.flex) ? async (c) => {
      await c.key('PERF', 0.1);
      if (c.guided) c.expect(/TAKE OFF/, 'PERF TAKE OFF');
      if (to.v1) await c.enter('L1', String(to.v1), 0.3);
      if (to.vr) await c.enter('L2', String(to.vr), 0.45);
      if (to.v2) await c.enter('L3', String(to.v2), 0.6);
      if (flaps) await c.enter('R3', flaps, 0.8);
      if (to.flex) await c.enter('R4', String(to.flex), 1);
    } : null, to ? null : '이륙 성능 값이 없어요 (체크리스트 FUEL & LOAD에서 연료·무게를 넣거나 SimBrief로 불러오면 채워져요).', !to));

  return steps;
}
