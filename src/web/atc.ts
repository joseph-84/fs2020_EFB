import type { AtcRequestItem, AtcRequestKind, AtcState, Command, FlightData } from '../shared/protocol';

type Send = (cmd: Command) => void;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function setText(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}
function button(cls: string, text: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

interface ValueRow { root: HTMLElement; label: HTMLElement; value: HTMLElement; note: HTMLElement }
const PAST = 2;   // 지금 지시 위에 보여 줄 지난 교신 수

// ATC 탭 (버튼 응답형 IFR 관제)과 다른 탭 위에 뜨는 호출 띠. 진행은 모두 서버(AtcService)가 맡는다
export class AtcView {
  private state: AtcState | null = null;
  private flight: FlightData | null = null;
  private visible = false;
  private menu = false;
  private picking: AtcRequestKind | null = null;

  private readonly stages = el('div', 'panel atc-stages');
  private readonly station = el('div', 'atc-station__name');
  private readonly freq = el('div', 'mono atc-station__freq');
  private readonly com = el('span', 'atc-com');
  private readonly next = el('div', 'atc-station__next');
  private readonly tune: HTMLButtonElement;
  private readonly rows: Record<'rwy' | 'proc' | 'cleared' | 'alt' | 'squawk' | 'qnh', ValueRow>;
  private readonly log = el('section', 'panel atc-log');
  private readonly past = el('div', 'atc-past');
  private readonly now = el('div', 'atc-now');
  private readonly who = el('span', 'atc-now__who');
  private readonly en = el('div', 'atc-now__en');
  private readonly ko = el('div', 'atc-now__ko');
  private readonly main: HTMLButtonElement;
  private readonly mainLabel = el('span', 'atc-main__label');
  private readonly mainSay = el('span', 'atc-main__say');
  private readonly repeat: HTMLButtonElement;
  private readonly unable: HTMLButtonElement;
  private readonly more: HTMLButtonElement;
  private readonly panel = el('section', 'atc-menu');
  private readonly body = el('div', 'atc-body');
  private readonly empty = el('div', 'placeholder');
  private readonly emptyText = el('span');

  private readonly callWho = el('span', 'atc-call__who');
  private readonly callText = el('span', 'atc-call__text');
  private readonly callReply: HTMLButtonElement;

  constructor(root: HTMLElement, private readonly strip: HTMLElement, private readonly badge: HTMLElement, private readonly send: Send, openTab: () => void) {
    // --- 왼쪽: 교신 중인 관제석, 지시값 ---
    const left = el('div', 'atc-left');
    const st = el('section', 'panel atc-station');
    const head = el('div', 'atc-station__head');
    head.append(el('span', undefined, '지금 교신 중'), this.com);
    this.tune = button('atc-tune', 'COM1 · 스쿼크 다시 맞추기', () => this.send({ name: 'atc.tune' }));
    st.append(head, this.station, this.freq, this.next, this.tune);
    const vals = el('section', 'panel atc-values');
    vals.append(el('div', 'atc-values__title', '관제 지시값'));
    const row = (label: string): ValueRow => {
      const r = { root: el('div', 'atc-value'), label: el('span', 'atc-value__label', label), value: el('span', 'mono atc-value__value', '—'), note: el('span', 'atc-value__note') };
      r.root.append(r.label, r.value, r.note);
      vals.append(r.root);
      return r;
    };
    this.rows = { rwy: row('활주로'), proc: row('출발 절차'), cleared: row('허가 고도'), alt: row('현재 고도'), squawk: row('스쿼크'), qnh: row('QNH') };
    left.append(st, vals);

    // --- 오른쪽: 교신, 응답 ---
    const right = el('div', 'atc-right');
    this.log.setAttribute('aria-label', '교신 기록');
    this.en.lang = 'en';
    this.now.append(this.who, this.en, this.ko);
    this.log.append(this.past, this.now);
    const answer = el('section', 'panel atc-answer');
    answer.setAttribute('aria-label', '내 응답');
    this.main = button('atc-main', '', () => this.reply());
    this.mainSay.lang = 'en';
    this.main.append(this.mainLabel, this.mainSay);
    const sub = el('div', 'atc-sub');
    this.repeat = button('atc-btn', '다시 듣기', () => this.send({ name: 'atc.repeat' }));
    this.unable = button('atc-btn', '따를 수 없음 (UNABLE)', () => { const b = this.state?.button; if (b) this.send({ name: 'atc.unable', id: b.id }); });
    this.more = button('atc-btn atc-btn--more', '다른 요청', () => { this.menu = !this.menu; this.picking = null; this.renderMenu(); });
    sub.append(this.repeat, this.unable, this.more);
    answer.append(this.main, sub);
    this.panel.setAttribute('aria-label', '다른 요청');
    right.append(this.log, answer, this.panel);
    this.body.append(left, right);
    this.empty.append(el('span', 'placeholder__title', 'ATC'), this.emptyText);
    root.append(this.stages, this.body, this.empty);

    // --- 다른 탭 위의 호출 띠 ---
    const text = el('button', 'atc-call__main');
    text.type = 'button';
    text.setAttribute('aria-label', 'ATC 탭 열기');
    text.addEventListener('click', openTab);
    this.callText.lang = 'en';
    text.append(this.callWho, this.callText);
    this.callReply = button('atc-call__reply', '복창하기', () => this.reply());
    strip.append(text, this.callReply, button('atc-btn atc-call__repeat', '다시 듣기', () => this.send({ name: 'atc.repeat' })));
    this.render();
  }

  update(state: AtcState): void {
    this.state = state;
    this.render();
  }

  setFlight(d: FlightData | null): void {
    this.flight = d;
    if (this.visible) this.renderAltitude();
  }

  setVisible(on: boolean): void {
    this.visible = on;
    this.menu = false;
    this.render();
  }

  private reply(): void {
    const b = this.state?.button;
    if (b) this.send({ name: 'atc.reply', id: b.id });
  }

  private altText(ft: number): string {
    return this.state && ft >= this.state.transAlt ? `FL${String(Math.round(ft / 100)).padStart(3, '0')}` : String(Math.round(ft));
  }

  private setRow(key: keyof AtcView['rows'], value: string, note = '', kind = ''): void {
    const r = this.rows[key];
    setText(r.value, value);
    setText(r.note, note);
    r.note.dataset.kind = kind;
  }

  private renderAltitude(): void {
    const s = this.state, d = this.flight;
    if (!s || !d) return this.setRow('alt', '—');
    const off = s.call?.warn && s.values.altitude !== null ? Math.round((d.alt - s.values.altitude) / 100) * 100 : 0;
    this.setRow('alt', this.altText(Math.round(d.alt / 10) * 10), off ? `${Math.abs(off)} ft ${off > 0 ? '높음' : '낮음'}` : '', 'bad');
    this.rows.alt.root.dataset.warn = String(!!off);
  }

  private render(): void {
    const s = this.state;
    const ready = !!s?.ready;
    // 호출 띠와 탭 표시: 관제 지시가 응답을 기다릴 때만
    const calling = ready && !!s.call;
    this.badge.hidden = !calling;
    this.strip.hidden = !calling || this.visible;
    this.strip.dataset.warn = String(!!s?.call?.warn);
    if (calling) {
      setText(this.callWho, `${s.station} ${s.freq}`);
      setText(this.callText, s.call!.en);
    }
    if (!this.visible) return;

    this.stages.hidden = this.body.hidden = !ready;
    this.empty.hidden = ready;
    if (!s || !ready) {
      setText(this.emptyText, s?.message ?? '브리지 서버에 연결하는 중…');
      return;
    }

    const cur = s.stations.findIndex((x) => x.role === s.role);
    this.stages.replaceChildren(...s.stations.map((x, i) => {
      const e = el('div', 'atc-stage');
      e.dataset.state = i < cur ? 'past' : i === cur ? 'current' : 'future';
      e.append(el('span', 'atc-stage__bar'), el('span', 'atc-stage__label', x.label), el('span', 'mono atc-stage__freq', x.freq));
      return e;
    }));

    setText(this.station, s.station);
    setText(this.freq, s.freq);
    setText(this.next, s.next ? `다음 ${s.next}` : '마지막 관제석');
    setText(this.com, s.radio.com === null ? '' : s.radio.com ? 'COM1 맞춤' : 'COM1 다름');
    this.com.dataset.kind = s.radio.com ? 'ok' : 'warn';
    // 교신을 시작한 뒤 실제 무전기 값이 다를 때만 다시 맞추기를 보여 준다
    const started = s.log.length > 0;
    if (!started) setText(this.com, '');
    this.tune.hidden = !started || (s.radio.com !== false && s.radio.squawk !== false);

    const v = s.values;
    this.setRow('rwy', v.runway, v.airport);
    setText(this.rows.proc.label, v.arrival ? '도착 · 접근' : '출발 절차');
    this.setRow('proc', v.procedure);
    this.setRow('cleared', v.altitude !== null ? this.altText(v.altitude) : v.altitudeText || '—');
    this.renderAltitude();
    this.setRow('squawk', v.squawk ?? '—', v.squawk === null || s.radio.squawk === null ? '' : s.radio.squawk ? '설정됨' : '직접 맞추기', s.radio.squawk ? 'ok' : 'warn');
    // 전이 고도 위에서는 고도계를 STD(1013)로 두는 것이 맞다
    const std = !!this.flight && this.flight.alt >= s.transAlt && s.radio.qnh !== null && Math.abs(s.radio.qnh - 1013) <= 1;
    const qnhOk = v.qnh !== null && s.radio.qnh !== null && Math.abs(v.qnh - s.radio.qnh) <= 1;
    this.setRow('qnh', v.qnh === null ? '—' : String(v.qnh), v.qnh === null || s.radio.qnh === null ? '' : std ? '지금 STD' : qnhOk ? '맞음' : `지금 ${s.radio.qnh}`, std || qnhOk ? 'ok' : 'warn');

    // 지금 지시는 아래에 크게 보여 주므로 지난 교신에서는 뺀다
    const past = s.call && !s.log.at(-1)?.mine ? s.log.slice(0, -1) : s.log;
    this.past.replaceChildren(...past.slice(-PAST).map((l) => {
      const e = el('div', 'atc-line');
      e.dataset.mine = String(l.mine);
      e.append(el('span', 'atc-line__who', l.who), el('span', 'atc-line__text', l.text));
      return e;
    }));
    this.log.dataset.warn = String(!!s.call?.warn);
    this.who.hidden = !s.call;
    setText(this.who, s.call ? `${s.station} · ${s.call.warn ? '고도 이탈' : '응답을 기다리는 중'}` : '');
    setText(this.en, s.call?.en ?? s.idle?.title ?? '');
    setText(this.ko, s.message ?? s.call?.ko ?? s.idle?.note ?? '');
    this.ko.dataset.kind = s.message ? 'warn' : '';

    this.main.disabled = !s.button;
    setText(this.mainLabel, s.button?.label ?? '지금은 응답할 것이 없어요');
    setText(this.mainSay, s.button?.say ?? '관제가 부르면 여기에 응답 버튼이 나옵니다.');
    this.repeat.disabled = !s.call;
    this.unable.disabled = !s.canUnable;
    this.more.disabled = !s.requests.some((r) => r.enabled);
    if (this.more.disabled) this.menu = false;
    this.renderMenu();
  }

  private menuKey = '';
  private renderMenu(): void {
    const s = this.state;
    this.panel.hidden = !this.menu || !s;
    this.more.setAttribute('aria-expanded', String(this.menu));
    if (this.panel.hidden || !s) { this.menuKey = ''; return; }
    const item = s.requests.find((r) => r.kind === this.picking && r.enabled) ?? null;
    // 내용이 그대로면 다시 그리지 않는다 (누르는 중에 버튼이 바뀌지 않게)
    const key = JSON.stringify([item?.kind, item ? item.options : s.requests.map((r) => r.enabled)]);
    if (key === this.menuKey) return;
    this.menuKey = key;
    const head = el('div', 'atc-menu__head');
    const close = button('atc-menu__close', item ? '뒤로' : '닫기', () => { if (item) this.picking = null; else this.menu = false; this.renderMenu(); });
    head.append(el('span', 'atc-menu__title', item ? item.title : '관제에 요청하기'), close);
    const grid = el('div', 'atc-menu__grid');
    if (item) for (const o of item.options) grid.append(button('atc-menu__item mono', o.label, () => this.request(item, o.value)));
    else for (const r of s.requests) {
      const b = button('atc-menu__item', '', () => { if (r.options.length) { this.picking = r.kind; this.renderMenu(); } else this.request(r); });
      b.disabled = !r.enabled;
      b.append(el('span', 'atc-menu__name', r.title), el('span', 'atc-menu__note', r.note));
      grid.append(b);
    }
    this.panel.replaceChildren(head, grid);
  }

  private request(item: AtcRequestItem, value?: string): void {
    this.send({ name: 'atc.request', kind: item.kind, value });
    this.menu = false;
    this.picking = null;
    this.renderMenu();
  }
}
