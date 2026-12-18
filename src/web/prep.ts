import type { AircraftKind, FlightPhase, PrepInfo, RoutePlan, SwitchValues } from '../shared/protocol';
import { A320, DEFAULT_FUEL_INPUTS, effectivePrep, type FuelInputs, type SimLoad } from '../shared/fuel';
import { setupSteps, tons, type SetupStep } from './setup';

const STORE_KEY = 'efb.prep';
const SIMBRIEF_KEY = 'efb.simbrief';
const FUEL_KEY = 'efb.fuelplan';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const dash = (v: number | string | null | undefined) => (v === null || v === undefined || v === '' ? '—' : String(v));
const int = (v: number | null | undefined) => (v === null || v === undefined ? '—' : String(Math.round(v)));
const kg = (v: number | null | undefined) => (v === null || v === undefined ? '—' : Math.round(v).toLocaleString('en-US'));
const t1 = (v: number) => `${(v / 1000).toFixed(1)} t`;

// PREP 탭: 무게·연료, 이륙·착륙 속도, 기체별 입력 순서. 체크 상태는 경로(불러온 시각)별로 기기에 저장한다
export class PrepView {
  private plan: RoutePlan | null = null;
  private kind: AircraftKind | undefined;
  private label = '';
  private step = 0;
  private checked: Record<number, boolean[]> = {};
  private inputs: FuelInputs = { ...DEFAULT_FUEL_INPUTS };
  private sim: SimLoad | null = null;
  private phase: FlightPhase | null = null;

  constructor(private readonly root: HTMLElement) {
    try {
      const saved = JSON.parse(localStorage.getItem(FUEL_KEY) ?? 'null') as Partial<FuelInputs> | null;
      if (saved) this.inputs = { ...this.inputs, ...saved };
    } catch { /* 무시 */ }
    this.render();
  }

  // 시뮬레이터 무게·연료 (서버가 이륙 전까지 갱신하고 이후에는 유지한 값)
  setSimLoad(load: SimLoad | null): void {
    if (load?.fuel === this.sim?.fuel && load?.zfw === this.sim?.zfw) return;
    this.sim = load;
    this.render();
  }

  private ga(): boolean { return this.kind === 'cessna'; }

  // 화면과 입력 순서에 쓰는 PREP (SimBrief 없으면 EFB 계산 + 시뮬레이터 실제값)
  private prep(p: RoutePlan): PrepInfo {
    return effectivePrep(p, this.inputs, this.sim, this.ga());
  }

  setPlan(plan: RoutePlan | null): void {
    const changed = plan?.loadedAt !== this.plan?.loadedAt;
    this.plan = plan;
    if (changed) {
      this.step = 0;
      this.load();
    }
    this.render();
  }

  setAircraft(kind: AircraftKind | undefined, label: string): void {
    if (kind === this.kind && label === this.label) return;
    if (kind !== this.kind) this.step = 0;
    this.kind = kind;
    this.label = label;
    this.render();
  }

  // 강하가 시작되면 도착 준비 단계로 넘어간다
  setPhase(phase: FlightPhase): void {
    this.phase = phase;
    if (!this.plan || (phase !== 'descent' && phase !== 'approach')) return;
    const steps = this.steps();
    const idx = steps.findIndex((s) => s.arrival);
    if (idx >= 0 && idx !== this.step) {
      this.step = idx;
      this.render();
    }
  }

  private steps(): SetupStep[] {
    if (!this.plan) return [];
    let user = '';
    try { user = localStorage.getItem(SIMBRIEF_KEY) ?? ''; } catch { /* 무시 */ }
    return setupSteps({ ...this.plan, prep: this.prep(this.plan) }, this.kind, user).steps;
  }

  private load(): void {
    this.checked = {};
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null') as { id: string; checked: Record<number, boolean[]> } | null;
      if (saved && saved.id === this.plan?.loadedAt) this.checked = saved.checked;
    } catch { /* 저장 불가 환경 무시 */ }
  }

  private save(): void {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ id: this.plan?.loadedAt, checked: this.checked })); } catch { /* 무시 */ }
  }

  private render(): void {
    const raw = this.plan;
    const p = raw ? { ...raw, prep: this.prep(raw) } : null;
    const left = el('div', 'prep-left');
    const right = el('div', 'prep-right');
    if (!p || this.ga()) left.append(this.weightPanel(p), this.fuelPanel(p));
    else if (p.prep.weightSrc === 'simbrief') left.append(this.fuelPanel(p), this.simPanel(p));
    else left.append(this.fuelPlanPanel(p), this.simPanel(p));
    right.append(this.speedPanel(p), this.setupPanel(p));
    this.root.replaceChildren(left, right);
  }

  private panelHead(title: string, note: string): HTMLElement {
    const h = el('div', 'prep-head');
    h.append(el('span', 'prep-head__title', title), el('span', 'prep-head__note', note));
    return h;
  }

  private empty(text: string): HTMLElement {
    return el('span', 'prep-empty', text);
  }

  private weightPanel(p: RoutePlan | null): HTMLElement {
    const panel = el('div', 'panel prep-panel');
    const w = p?.prep.weights;
    const unit = p?.prep.units === 'LB' ? '1000 LB' : '톤';
    panel.append(this.panelHead('WEIGHT', `SimBrief · ${unit} (계획 / 최대)`));
    if (!w) {
      panel.append(this.empty(p ? 'SimBrief OFP를 불러오면 무게가 표시됩니다.' : 'ROUTE 탭에서 경로를 불러오세요.'));
      return panel;
    }
    for (const [label, v, max] of [['ZFW', w.zfw, w.maxZfw], ['TOW', w.tow, w.maxTow], ['LW', w.ldw, w.maxLdw]] as const) {
      const row = el('div', 'prep-weight');
      const top = el('div', 'prep-weight__top');
      const val = el('span', 'mono prep-weight__value', dash(tons(v)));
      val.append(el('span', 'prep-weight__max', ` / ${dash(tons(max))}`));
      top.append(el('span', 'prep-weight__label', label), val);
      const bar = el('div', 'prep-bar');
      const fill = el('div', 'prep-bar__fill');
      const pct = v && max ? (v / max) * 100 : 0;
      fill.style.width = `${Math.min(100, pct)}%`;
      fill.dataset.level = pct > 100 ? 'over' : pct > 95 ? 'near' : 'ok';
      bar.append(fill);
      row.append(top, bar);
      panel.append(row);
    }
    const grid = el('div', 'prep-mini');
    for (const [label, value] of [['PAX', dash(w.pax)], ['CARGO', int(w.cargo)], ['ZFW CG', w.zfwcg === null ? '—' : `${w.zfwcg}%`]]) {
      const c = el('div', 'prep-mini__cell');
      c.append(el('span', 'prep-mini__label', label), el('span', 'mono prep-mini__value', value));
      grid.append(c);
    }
    panel.append(grid);
    return panel;
  }

  private fuelPanel(p: RoutePlan | null): HTMLElement {
    const panel = el('div', 'panel prep-panel prep-panel--grow');
    const f = p?.prep.fuel;
    panel.append(this.panelHead('FUEL', `SimBrief · ${p?.prep.units ?? 'KG'}`));
    if (!f) {
      panel.append(this.empty(p ? 'SimBrief OFP를 불러오면 연료가 표시됩니다.' : ''));
      return panel;
    }
    const block = el('div', 'prep-block');
    block.append(el('span', 'prep-block__label', 'BLOCK'), el('span', 'mono prep-block__value', int(f.block)));
    panel.append(block);
    for (const [label, v] of [['TRIP', f.trip], ['ALTN', f.altn], ['FINAL RESERVE', f.reserve], ['TAXI', f.taxi], ['착륙 시 예상', f.landing]] as const) {
      const row = el('div', 'prep-row');
      row.append(el('span', 'prep-row__label', label), el('span', 'mono prep-row__value', int(v)));
      panel.append(row);
    }
    return panel;
  }

  private setInputs(patch: Partial<FuelInputs>): void {
    this.inputs = { ...this.inputs, ...patch };
    try { localStorage.setItem(FUEL_KEY, JSON.stringify(this.inputs)); } catch { /* 무시 */ }
    this.render();
  }

  // SimBrief가 없을 때: 승객·화물·대체 공항·추가 연료로 넣을 연료를 계산한다
  private fuelPlanPanel(p: RoutePlan): HTMLElement {
    const panel = el('div', 'panel prep-panel fp');
    const est = p.prep.estimate!;
    panel.append(this.panelHead('FUEL PLAN', `EFB 계산 · ${p.dep.icao}→${p.arr.icao} ${Math.round(p.distance)} NM · ${p.crzAlt ? `FL${Math.round(p.crzAlt / 100)}` : 'FL —'}`));
    const grid = el('div', 'fp-inputs');
    const field = (label: string, key: keyof FuelInputs, step: number, max: number, show: (v: number) => string) => {
      const f = el('div', 'fp-field');
      f.append(el('span', 'fp-field__label', label));
      const row = el('div', 'fp-stepper');
      const dec = el('button', 'fp-btn', '−');
      dec.setAttribute('aria-label', `${label} 줄이기`);
      const inc = el('button', 'fp-btn', '+');
      inc.setAttribute('aria-label', `${label} 늘리기`);
      const v = this.inputs[key];
      dec.disabled = v <= 0;
      inc.disabled = v >= max;
      dec.addEventListener('click', () => this.setInputs({ [key]: Math.max(0, v - step) }));
      inc.addEventListener('click', () => this.setInputs({ [key]: Math.min(max, v + step) }));
      row.append(dec, el('span', 'mono fp-value', show(v)), inc);
      f.append(row);
      grid.append(f);
    };
    field('승객', 'pax', 10, 186, (v) => `${v}명`);
    field('화물', 'cargo', 500, 8000, (v) => `${kg(v)} kg`);
    field('대체 공항 거리', 'altnNm', 50, 500, (v) => (v ? `${v} NM` : '없음'));
    field('추가 연료', 'extra', 100, 6000, (v) => `${kg(v)} kg`);
    const parts = el('div', 'fp-parts');
    for (const [label, v] of [['TRIP', est.trip], ['비상 5%', est.contingency], ['ALTN', est.altn], ['FINAL RES 30분', est.reserve], ['TAXI', est.taxi], ['EXTRA', est.extra]] as const) {
      const r = el('div', 'fp-part');
      r.append(el('span', 'fp-part__label', label), el('span', 'mono', kg(v)));
      parts.append(r);
    }
    const block = el('div', 'fp-block');
    const bl = el('span', 'fp-block__text');
    bl.append(el('span', 'fp-block__label', 'BLOCK'), el('span', 'fp-block__hint', '월드맵 → 무게 및 균형에 넣을 연료'));
    block.append(bl, el('span', 'mono fp-block__value', `${kg(est.block)} kg`));
    const planZfw = A320.oew + this.inputs.pax * A320.paxKg + this.inputs.cargo;
    panel.append(grid, parts, block,
      el('span', 'fp-note', `예상 ZFW ${t1(planZfw)} · TOW ${t1(planZfw + est.block - A320.taxi)} (최대 ${t1(A320.mtow)}) · 근사값`));
    return panel;
  }

  // 시뮬레이터 실제값 (월드맵에서 넣은 무게·연료)
  private simPanel(p: RoutePlan): HTMLElement {
    const panel = el('div', 'panel prep-panel prep-panel--grow');
    const frozen = this.phase !== null && this.phase !== 'preflight' && this.phase !== 'taxi';
    panel.append(this.panelHead('IN SIM', frozen ? '시뮬레이터 실제값 · 이륙 전 값' : '시뮬레이터 실제값 · 1초마다'));
    const s = this.sim;
    if (!s) {
      panel.append(this.empty('시뮬레이터에 연결되면 월드맵에서 넣은 무게와 연료를 읽어 와요.'));
      return panel;
    }
    const plannedBlock = p.prep.fuel?.block ?? null;
    const top = el('div', 'sim-fuel');
    const txt = el('span', 'sim-fuel__text');
    txt.append(el('span', 'prep-mini__label', '탑재 연료'), el('span', 'mono sim-fuel__value', `${kg(s.fuel)} kg`));
    top.append(txt);
    if (plannedBlock) {
      const diff = s.fuel - plannedBlock;
      const ok = Math.abs(diff) <= 100;
      const chip = el('span', 'sim-chip', ok ? '계획과 맞음' : diff < 0 ? `${kg(-diff)} kg 부족` : `${kg(diff)} kg 많음`);
      chip.dataset.kind = ok ? 'ok' : 'warn';
      top.append(chip);
    }
    panel.append(top);
    for (const [label, v, max] of [['ZFW', s.zfw, p.prep.weights?.maxZfw ?? A320.mzfw], ['TOW', s.tow, p.prep.weights?.maxTow ?? A320.mtow]] as const) {
      const row = el('div', 'prep-weight');
      const head = el('div', 'prep-weight__top');
      const val = el('span', 'mono prep-weight__value', t1(v));
      val.append(el('span', 'prep-weight__max', ` / ${t1(max)}`));
      head.append(el('span', 'prep-weight__label', label), val);
      const bar = el('div', 'prep-bar');
      const fill = el('div', 'prep-bar__fill');
      const pct = (v / max) * 100;
      fill.style.width = `${Math.min(100, pct)}%`;
      fill.dataset.level = pct > 100 ? 'over' : pct > 95 ? 'near' : 'ok';
      bar.append(fill);
      row.append(head, bar);
      panel.append(row);
    }
    panel.append(el('span', 'fp-note fp-note--info', p.prep.weightSrc === 'sim' ? 'INIT B(ZFW · BLOCK)와 V속도 근사값은 이 값으로 계산해요' : 'SimBrief 계획과 비교용이에요'));
    return panel;
  }

  private speedPanel(p: RoutePlan | null): HTMLElement {
    const panel = el('div', 'panel prep-speeds');
    const to = p?.prep.takeoff, l = p?.prep.landing;
    const side = (title: string, src: string | undefined, cells: Array<[string, string, boolean]>, note: string) => {
      const box = el('div', 'prep-speed');
      const head = el('div', 'prep-head');
      head.append(el('span', 'prep-head__title', title));
      if (src) {
        const chip = el('span', 'prep-src', src);
        chip.dataset.kind = src === 'SimBrief TLR' ? 'tlr' : 'approx';
        head.append(chip);
      }
      const grid = el('div', 'prep-speed__grid');
      for (const [label, value, accent] of cells) {
        const c = el('div', 'prep-speed__cell');
        const v = el('span', 'mono prep-speed__value', value);
        v.dataset.accent = String(accent);
        c.append(el('span', 'prep-mini__label', label), v);
        grid.append(c);
      }
      box.append(head, grid, el('span', 'mono prep-speed__note', note));
      return box;
    };
    const dep = p?.prep.dep, arr = p?.prep.arr;
    panel.append(
      side(`TAKEOFF${p ? ` · ${p.dep.icao} ${p.dep.rwy ?? ''}` : ''}`, to?.src,
        [['V1', dash(to?.v1), true], ['VR', dash(to?.vr), true], ['V2', dash(to?.v2), true]],
        p ? `FLAPS ${to?.flaps ?? '—'} · FLEX ${dash(to?.flex)} · THR RED/ACC ${dep?.thrRed ?? '—'}` : ''),
      side(`LANDING${p ? ` · ${p.arr.icao} ${p.arr.rwy ?? ''}` : ''}`, l?.src,
        [['VLS', dash(l?.vls), false], ['VAPP', dash(l?.vapp), true], ['CONF', l?.conf ?? '—', false]],
        p ? `QNH ${dash(arr?.qnh)} · ${arr?.wind ?? '—'} · MDA ${arr?.minimum ?? '—'}` : '')
    );
    return panel;
  }

  private setupPanel(p: RoutePlan | null): HTMLElement {
    const panel = el('div', 'panel prep-setup');
    if (!p) {
      panel.append(this.panelHead('입력 순서', ''), this.empty('ROUTE 탭에서 SimBrief OFP를 불러오거나 출발·도착을 계산하면 기체별 입력 순서가 표시됩니다.'));
      return panel;
    }
    let user = '';
    try { user = localStorage.getItem(SIMBRIEF_KEY) ?? ''; } catch { /* 무시 */ }
    const { title, steps } = setupSteps(p, this.kind, user); // p는 render()에서 채운 PREP
    this.step = Math.min(this.step, steps.length - 1);
    const checkedOf = (i: number) => steps[i].items.map((_, j) => this.checked[i]?.[j] === true);
    const total = steps.reduce((a, s) => a + s.items.length, 0);
    const done = steps.reduce((a, _, i) => a + checkedOf(i).filter(Boolean).length, 0);

    const head = el('div', 'prep-head');
    head.append(el('span', 'prep-head__title', `입력 순서 · ${title}`), el('span', 'mono prep-progress', `${done} / ${total}`));

    const chips = el('div', 'prep-steps');
    chips.style.gridTemplateColumns = `repeat(${steps.length}, minmax(0, 1fr))`;
    steps.forEach((s, i) => {
      const b = el('button', 'prep-step');
      b.dataset.state = i === this.step ? 'current' : checkedOf(i).every(Boolean) ? 'done' : 'todo';
      b.setAttribute('aria-pressed', String(i === this.step));
      b.append(el('span', 'mono prep-step__n', String(i + 1)), el('span', 'prep-step__name', s.short));
      b.addEventListener('click', () => { this.step = i; this.render(); });
      chips.append(b);
    });

    const cur = steps[this.step];
    const titles = el('div', 'prep-cur');
    titles.append(el('span', 'prep-cur__title', cur.title), el('span', 'prep-cur__where', cur.where));

    const items = el('div', 'prep-items');
    const c = checkedOf(this.step);
    cur.items.forEach((it, j) => {
      const b = el('button', 'cl-item prep-item');
      b.setAttribute('aria-pressed', String(c[j]));
      const box = el('span', 'cl-item__box');
      if (c[j]) box.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12 L10 17 L19 7"/></svg>';
      const text = el('span', 'prep-item__text');
      text.append(el('span', 'cl-item__challenge', it.label));
      if (it.hint) text.append(el('span', 'prep-item__hint', it.hint));
      const val = el('span', 'mono cl-item__response prep-item__value', it.value ?? '—');
      val.dataset.missing = String(it.value === null);
      b.append(box, text, val);
      b.addEventListener('click', () => {
        const arr = checkedOf(this.step);
        arr[j] = !arr[j];
        this.checked[this.step] = arr;
        this.save();
        this.render();
      });
      items.append(b);
    });

    panel.append(head, chips, titles, items);
    return panel;
  }
}
