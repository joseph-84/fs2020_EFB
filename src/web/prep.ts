import type { AircraftKind, FlightPhase, RoutePlan } from '../shared/protocol';
import { setupSteps, tons, type SetupStep } from './setup';

const STORE_KEY = 'efb.prep';
const SIMBRIEF_KEY = 'efb.simbrief';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const dash = (v: number | string | null | undefined) => (v === null || v === undefined || v === '' ? '—' : String(v));
const int = (v: number | null | undefined) => (v === null || v === undefined ? '—' : String(Math.round(v)));

// PREP 탭: 무게·연료, 이륙·착륙 속도, 기체별 입력 순서. 체크 상태는 경로(불러온 시각)별로 기기에 저장한다
export class PrepView {
  private plan: RoutePlan | null = null;
  private kind: AircraftKind | undefined;
  private label = '';
  private step = 0;
  private checked: Record<number, boolean[]> = {};

  constructor(private readonly root: HTMLElement) {
    this.render();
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
    return setupSteps(this.plan, this.kind, user).steps;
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
    const p = this.plan;
    const left = el('div', 'prep-left');
    const right = el('div', 'prep-right');
    left.append(this.weightPanel(p), this.fuelPanel(p));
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
    const { title, steps } = setupSteps(p, this.kind, user);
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
