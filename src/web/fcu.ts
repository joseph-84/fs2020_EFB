import type { ApLayout, AutopilotState, Command, FcuTarget, FlightData } from '../shared/protocol';

type Send = (cmd: Command) => void;

interface CardDef {
  target: FcuTarget;
  label: string;
  unit: string;
  step: number;        // 한 번 누를 때 변화량
  fastStep: number;    // 길게 누르고 있을 때 변화량
  pushHint?: string;
  pullHint?: string;
  altStep?: boolean;   // STEP 100/1000 전환
  action?: { label: string; hint: string; cmd: Command };
}

const AIRBUS_CARDS: CardDef[] = [
  { target: 'spd', label: 'SPD', unit: 'KT', step: 1, fastStep: 5, pushHint: '관리 모드', pullHint: '선택 모드' },
  { target: 'hdg', label: 'HDG', unit: 'DEG', step: 1, fastStep: 10, pushHint: 'NAV 관리', pullHint: 'HDG 선택' },
  { target: 'alt', label: 'ALT', unit: 'FT', step: 100, fastStep: 100, pushHint: '관리 상승/강하', pullHint: '선택 상승/강하', altStep: true },
  { target: 'vs', label: 'V/S', unit: 'FPM', step: 100, fastStep: 100, pushHint: '레벨 오프', pullHint: 'V/S 선택' }
];

const GA_CARDS: CardDef[] = [
  { target: 'hdg', label: 'HDG', unit: 'DEG', step: 1, fastStep: 10, action: { label: 'SYNC', hint: '현재 방향으로 맞춤', cmd: { name: 'hdg.sync' } } },
  { target: 'alt', label: 'ALT', unit: 'FT', step: 100, fastStep: 100, altStep: true },
  { target: 'vs', label: 'V/S', unit: 'FPM', step: 100, fastStep: 100, action: { label: 'V/S 0', hint: '수평 유지', cmd: { name: 'fcu.push', target: 'vs' } } }
];

const REPEAT_DELAY_MS = 400;
const REPEAT_MS = 120;
const FAST_AFTER = 8;            // 반복 8회 이후 fastStep 사용
const SHOW_SELECTED_MS = 3000;   // 관리 모드에서 조작하면 선택값을 잠시 보여준다

const pad = (n: number, len: number) => String(Math.round(Math.abs(n))).padStart(len, '0');

// Airbus FCU는 고정 자릿수(ALT 5자리, V/S 4자리), GA는 앞자리 0 없이 표시
function formatValue(layout: ApLayout, target: FcuTarget, v: number | undefined): string {
  if (v === undefined || !Number.isFinite(v)) return '---';
  const airbus = layout === 'airbus';
  switch (target) {
    // 1 미만은 마하 (FBW가 MACH 모드일 때 0.78처럼 준다)
    case 'spd': return v > 0 && v < 1 ? '.' + pad(v * 100, 2) : pad(v, 3);
    case 'hdg': return hdg3(v);
    case 'alt': return pad(v, airbus ? 5 : 1);
    case 'vs': return Math.round(v) === 0 ? '0' : (v > 0 ? '+' : '-') + pad(v, airbus ? 4 : 1);
  }
}

const hdg3 = (deg: number) => { const h = ((Math.round(deg) % 360) + 360) % 360; return pad(h === 0 ? 360 : h, 3); };

// 카드 아래 '현재' 줄: 실제 비행 값 [값, 보조 설명]
const ACTUAL: Record<FcuTarget, (d: FlightData) => [string, string]> = {
  spd: (d) => [String(Math.round(d.ias)), `IAS · M${d.mach.toFixed(2).replace(/^0/, '')}`],
  hdg: (d) => [hdg3(d.hdg), `HDG · TRK ${hdg3(d.trk)}`],
  alt: (d) => [String(Math.round(d.alt / 10) * 10), 'FT'],
  vs: (d) => { const v = Math.round(d.vs / 10) * 10; return [(v > 0 ? '+' : '') + v, 'FPM']; }
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function setText(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

// 길게 누르면 반복 (터치/마우스 공통, pointer 이벤트만 사용)
function holdRepeat(btn: HTMLButtonElement, fire: (fast: boolean) => void): void {
  let delay: number | undefined;
  let timer: number | undefined;
  let count = 0;
  const stop = () => {
    clearTimeout(delay);
    clearInterval(timer);
    delay = timer = undefined;
  };
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    btn.setPointerCapture(e.pointerId);
    stop();
    count = 0;
    fire(false);
    delay = window.setTimeout(() => {
      timer = window.setInterval(() => fire(++count > FAST_AFTER), REPEAT_MS);
    }, REPEAT_DELAY_MS);
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) btn.addEventListener(ev, stop);
}

function tap(btn: HTMLButtonElement, fn: () => void): void {
  btn.addEventListener('click', fn);
}

interface CardEls {
  def: CardDef;
  pill: HTMLElement;
  value: HTMLElement;
  dot: HTMLElement;
  actual: HTMLElement;
  actualSub: HTMLElement;
  step100?: HTMLButtonElement;
  step1000?: HTMLButtonElement;
}

export class FcuView {
  private layout: ApLayout | null = null;
  private cards: CardEls[] = [];
  private modeBtns = new Map<string, { btn: HTMLButtonElement; led: HTMLElement; state: HTMLElement }>();
  private altStep = 100;
  private lastAdjust: Partial<Record<FcuTarget, number>> = {};
  private state: AutopilotState | null = null;
  private flight: FlightData | null = null;

  constructor(private readonly root: HTMLElement, private readonly send: Send) {
    this.showMessage('오토파일럿 정보를 기다리는 중…');
  }

  setUnavailable(reason: string | null): void {
    if (reason) {
      this.layout = null;
      this.showMessage(reason);
    }
  }

  update(state: AutopilotState | null): void {
    this.state = state;
    if (!state) return;
    if (state.layout !== this.layout) this.build(state);
    this.render();
  }

  // 실제 비행 값 ('현재' 줄). null이면 연결이 끊긴 것
  setFlight(d: FlightData | null): void {
    this.flight = d;
    for (const c of this.cards) {
      const [v, sub] = d ? ACTUAL[c.def.target](d) : ['—', ''];
      setText(c.actual, v);
      setText(c.actualSub, sub);
    }
  }

  private showMessage(text: string): void {
    this.root.replaceChildren();
    const box = el('div', 'placeholder');
    box.append(el('span', 'placeholder__title', 'FCU'), el('span', undefined, text));
    this.root.append(box);
  }

  private build(state: AutopilotState): void {
    this.layout = state.layout;
    this.cards = [];
    this.modeBtns.clear();
    this.root.replaceChildren();

    const defs = state.layout === 'airbus' ? AIRBUS_CARDS : GA_CARDS;
    const grid = el('div', `fcu-cards fcu-cards--${defs.length}`);
    for (const def of defs) grid.append(this.buildCard(def));

    const modes = el('div', 'fcu-modes');
    for (const m of state.modes) {
      const btn = el('button', 'mode-btn');
      const led = el('span', 'mode-btn__led');
      const label = el('span', 'mode-btn__label', m.label);
      const st = el('span', 'mode-btn__state');
      btn.append(led, label, st);
      tap(btn, () => this.send({ name: 'mode.toggle', mode: m.key }));
      this.modeBtns.set(m.key, { btn, led, state: st });
      modes.append(btn);
    }
    this.root.append(grid, modes);
    this.setFlight(this.flight);
  }

  private buildCard(def: CardDef): HTMLElement {
    const card = el('div', 'panel fcu-card');
    const head = el('div', 'fcu-card__head');
    const pill = el('span', 'fcu-pill');
    head.append(el('span', 'fcu-card__label', def.label), pill);

    const screen = el('div', 'fcu-screen');
    const value = el('span', 'mono fcu-screen__value', '---');
    const dot = el('span', 'fcu-screen__dot');
    screen.append(value, dot, el('span', 'fcu-screen__unit', def.unit));

    const pm = el('div', 'fcu-row');
    const dec = el('button', 'fcu-btn fcu-btn--big', '−');
    const inc = el('button', 'fcu-btn fcu-btn--big', '+');
    dec.setAttribute('aria-label', `${def.label} 감소`);
    inc.setAttribute('aria-label', `${def.label} 증가`);
    holdRepeat(dec, (fast) => this.adjust(def, -1, fast));
    holdRepeat(inc, (fast) => this.adjust(def, +1, fast));
    pm.append(dec, inc);
    const now = el('div', 'fcu-actual');
    const actual = el('span', 'mono fcu-actual__value', '—');
    const actualSub = el('span', 'mono fcu-actual__sub');
    const nums = el('div', 'fcu-actual__nums');
    nums.append(actual, actualSub);
    now.append(el('span', 'fcu-actual__label', '현재'), nums);
    card.append(head, screen, now, pm);

    const els: CardEls = { def, pill, value, dot, actual, actualSub };

    if (def.pushHint) {
      const pp = el('div', 'fcu-row');
      const push = this.twoLineBtn('PUSH', def.pushHint);
      const pull = this.twoLineBtn('PULL', def.pullHint ?? '');
      tap(push, () => this.send({ name: 'fcu.push', target: def.target }));
      tap(pull, () => this.send({ name: 'fcu.pull', target: def.target }));
      pp.append(push, pull);
      card.append(pp);
    }

    if (def.altStep) {
      const seg = el('div', 'fcu-seg');
      els.step100 = el('button', 'fcu-seg__btn', 'STEP 100');
      els.step1000 = el('button', 'fcu-seg__btn', 'STEP 1000');
      tap(els.step100, () => { this.altStep = 100; this.render(); });
      tap(els.step1000, () => { this.altStep = 1000; this.render(); });
      seg.append(els.step100, els.step1000);
      card.append(seg);
    } else if (def.action) {
      const action = def.action;
      const btn = el('button', 'fcu-btn fcu-btn--action');
      btn.append(el('span', 'fcu-btn__main', action.label), el('span', 'fcu-btn__hint', action.hint));
      tap(btn, () => this.send(action.cmd));
      card.append(btn);
    } else {
      card.append(el('div', 'fcu-hint', '길게 누르면 빠르게 변경'));
    }

    this.cards.push(els);
    return card;
  }

  private twoLineBtn(main: string, hint: string): HTMLButtonElement {
    const b = el('button', 'fcu-btn fcu-btn--pp');
    b.append(el('span', 'fcu-btn__main', main), el('span', 'fcu-btn__hint', hint));
    return b;
  }

  private adjust(def: CardDef, dir: 1 | -1, fast: boolean): void {
    const step = def.altStep ? this.altStep : fast ? def.fastStep : def.step;
    this.lastAdjust[def.target] = Date.now();
    this.send({ name: 'fcu.adjust', target: def.target, delta: dir * step });
  }

  private render(): void {
    const s = this.state;
    if (!s) return;
    const now = Date.now();
    for (const c of this.cards) {
      const t = c.def.target;
      const managed = s.managed[t];
      const recentlyAdjusted = now - (this.lastAdjust[t] ?? 0) < SHOW_SELECTED_MS;
      // Airbus: 관리 모드에서는 SPD/HDG 값을 '---'로 표시 (ALT는 항상 표시)
      const dashes = managed === true && (t === 'spd' || t === 'hdg' || t === 'vs') && !recentlyAdjusted;
      setText(c.value, dashes ? (t === 'vs' ? '-----' : '---') : formatValue(s.layout, t, s.values[t]));
      c.value.dataset.mode = managed ? 'managed' : 'selected';
      c.dot.hidden = managed !== true;
      c.pill.hidden = managed === undefined || managed === null;
      setText(c.pill, managed ? 'MANAGED' : 'SELECTED');
      c.pill.dataset.mode = managed ? 'managed' : 'selected';
      if (c.step100 && c.step1000) {
        c.step100.setAttribute('aria-pressed', String(this.altStep === 100));
        c.step1000.setAttribute('aria-pressed', String(this.altStep === 1000));
      }
    }
    for (const m of s.modes) {
      const b = this.modeBtns.get(m.key);
      if (!b) continue;
      b.btn.disabled = m.on === null;
      b.btn.setAttribute('aria-pressed', String(m.on === true));
      setText(b.state, m.on === null ? 'N/A' : m.on ? 'ON' : 'OFF');
    }
  }
}
