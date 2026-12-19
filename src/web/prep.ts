import type { AircraftKind, FlightPhase, McduStep, PrepInfo, RoutePlan } from '../shared/protocol';
import { A320, DEFAULT_FUEL_INPUTS, effectivePrep, type FuelInputs, type SimLoad } from '../shared/fuel';
import { tons } from './setup';
import type { CardKind, LiveValues, PlanText } from './checklists';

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

// 체크리스트 카드: 연료·무게(FUEL & LOAD), MCDU 입력 상태(FMS PREP), V속도(TAKEOFF).
// 예전 PREP 탭 내용을 체크리스트 단계 위로 옮겼다 (체크리스트 v3 시안 2026-12-19)
export class PrepCards {
  private plan: RoutePlan | null = null;
  private kind: AircraftKind | undefined;
  private label = '';
  private mcduSteps: McduStep[] = [];
  private inputs: FuelInputs = { ...DEFAULT_FUEL_INPUTS };
  private sim: SimLoad | null = null;
  private phase: FlightPhase | null = null;

  // 값이 바뀌면 체크리스트를 다시 그린다 (main.ts가 연결)
  constructor(private readonly onChange: () => void, private readonly openMcdu: () => void) {
    try {
      const saved = JSON.parse(localStorage.getItem(FUEL_KEY) ?? 'null') as Partial<FuelInputs> | null;
      if (saved) this.inputs = { ...this.inputs, ...saved };
    } catch { /* 무시 */ }
  }

  private render(): void {
    this.onChange();
  }

  setMcdu(steps: McduStep[]): void {
    this.mcduSteps = steps;
  }

  // 체크리스트 카드
  card(kind: CardKind): HTMLElement | null {
    const raw = this.plan;
    const p = raw ? { ...raw, prep: this.prep(raw) } : null;
    const box = el('div', `cl-card cl-card--${kind}`);
    if (kind === 'speeds') {
      box.append(this.speedPanel(p));
    } else if (kind === 'mcdu') {
      box.append(this.mcduPanel(p));
    } else {
      if (!p || this.ga()) box.append(this.weightPanel(p), this.fuelPanel(p));
      else if (p.prep.weightSrc === 'simbrief') box.append(this.fuelPanel(p), this.simPanel(p));
      else box.append(this.fuelPlanPanel(p), this.simPanel(p));
    }
    return box;
  }

  // 체크리스트 줄에 넣는 계획 값과 자동 체크용 숫자
  planInfo(): { text: PlanText; vals: Pick<LiveValues, 'fuelOk' | 'towOk' | 'v1' | 'vr'> } {
    const raw = this.plan;
    if (!raw) return { text: {}, vals: {} };
    const pr = this.prep(raw);
    const n = (v: number | null | undefined, unit = '') => (v === null || v === undefined ? undefined : `${Math.round(v).toLocaleString('en-US')}${unit}`);
    const block = pr.fuel?.block ?? null;
    const w = pr.weights;
    const pax = w?.pax ?? this.inputs.pax, cargo = w?.cargo ?? this.inputs.cargo;
    const zfw = pr.sim?.zfw ?? w?.zfw ?? null;
    const t = pr.takeoff;
    const text: PlanText = {
      block: n(block, ' kg'),
      load: `${pax}명 · ${Math.round(cargo).toLocaleString('en-US')} kg`,
      v1: n(t?.v1), vr: n(t?.vr), v2: n(t?.v2),
      toFlaps: t?.flaps ?? undefined, flex: n(t?.flex),
      thrRed: n(pr.dep.thrRed, ' ft'),
      depQnh: n(pr.dep.qnh), arrQnh: n(pr.arr.qnh),
      mda: n(pr.arr.minimum, ' ft'),
      transAlt: n(pr.dep.transAlt, ' ft'),
      pln: raw.plnPath ?? undefined,
      fcuAlt: n(pr.sidTopAlt, ' ft'),
      appr: raw.appr?.label ?? undefined,
      ils: raw.appr?.ils ? `${raw.appr.ils}${raw.appr.ilsFreq ? ` ${raw.appr.ilsFreq}` : ''}` : undefined,
      ldgAbrk: pr.arr.rwyLength ? (pr.arr.rwyLength >= 9800 ? 'LO' : 'MED') : 'LO 또는 MED',
      initb: zfw && block ? `ZFW ${(zfw / 1000).toFixed(1)} · BLOCK ${(block / 1000).toFixed(1)}` : undefined
    };
    const s = pr.sim;
    const maxTow = w?.maxTow ?? A320.mtow;
    const vals = {
      fuelOk: s && block ? (Math.abs(s.fuel - block) <= 100 ? 1 : 0) : undefined,
      towOk: s ? (s.tow <= maxTow ? 1 : 0) : undefined,
      v1: t?.v1 ?? undefined, vr: t?.vr ?? undefined
    };
    return { text, vals };
  }

  // MCDU 탭 자동 입력 상태 (FMS PREP 카드)
  private mcduPanel(p: RoutePlan | null): HTMLElement {
    const panel = el('div', 'panel prep-panel cl-mcdu');
    const head = el('div', 'cl-mcdu__text');
    head.append(el('span', 'prep-head__note', 'MCDU 탭 자동 입력 · ROUTE와 연료 값으로'));
    const steps = el('span', 'cl-mcdu__steps');
    if (!p) steps.append(el('span', 'prep-empty', 'ROUTE 탭에서 경로를 불러오면 입력할 값이 준비돼요.'));
    for (const st of this.mcduSteps) {
      const c = el('span', 'cl-mcdu__step', `${st.title} ${st.state === 'done' ? '✓' : st.state === 'skip' ? '–' : st.state === 'error' ? '!' : '…'}`);
      c.dataset.state = st.state;
      steps.append(c);
    }
    const t = p?.prep.takeoff;
    head.append(steps);
    if (t) head.append(el('span', 'mono cl-mcdu__perf', `V1 ${dash(t.v1)} · VR ${dash(t.vr)} · V2 ${dash(t.v2)} · FLAPS ${t.flaps ?? '—'} · FLEX ${dash(t.flex)}`));
    const go = el('button', 'cl-btn cl-mcdu__go', 'MCDU 탭에서 입력 →');
    go.addEventListener('click', () => this.openMcdu());
    panel.append(head, go);
    return panel;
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
    this.plan = plan;
    this.render();
  }

  setAircraft(kind: AircraftKind | undefined, label: string): void {
    if (kind === this.kind && label === this.label) return;
    this.kind = kind;
    this.label = label;
    this.render();
  }

  setPhase(phase: FlightPhase): void {
    if (phase === this.phase) return;
    this.phase = phase;
    this.render();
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
    bl.append(el('span', 'fp-block__label', 'BLOCK'), el('span', 'fp-block__hint', this.kind === 'fbw-a32nx' ? 'flyPad → Fuel에 넣을 연료' : '툴바 → 무게 및 균형에 넣을 연료'));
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
      panel.append(this.empty('시뮬레이터에 연결되면 넣은 무게와 연료를 읽어 와요.'));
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
}
