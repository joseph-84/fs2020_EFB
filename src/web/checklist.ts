import { FLIGHT_PHASES, type AircraftKind, type FlightPhase, type McduStepState, type SwitchValues } from '../shared/protocol';
import { checklistFor, listItems, type Ac, type CardKind, type CheckItem, type ChecklistDef, type ChecklistSet, type LiveValues, type PlanText } from './checklists';
import { Locator, spotFor, type LocEntry } from './locator';

const STORE_PREFIX = 'efb.checklist.';
const HIDE_KEY = 'efb.checklist.hideDone';

export const PHASE_LABEL: Record<FlightPhase, string> = {
  preflight: 'PREFLIGHT',
  taxi: 'TAXI',
  takeoff: 'TAKEOFF',
  climb: 'CLIMB',
  cruise: 'CRUISE',
  descent: 'DESCENT',
  approach: 'APPROACH',
  landed: 'LANDED'
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12 L10 17 L19 7"/></svg>';

// 항목 하나의 저장 상태: true = 체크(손으로 또는 자동으로 잡아 둠), false = 손으로 풂(자동 체크 안 함), null = 아직 없음
type Mark = boolean | null;

type Chip = { kind: 'auto' | 'wait' | 'manual'; text: string };

// 체크 상태는 기기(브라우저)에 저장한다. 서버를 다시 시작해도 진행 중인 비행의 체크가 남는다.
// 자동 체크: 지금 보고 있는 목록에서 스위치가 맞으면 체크해 두고(잡아 둠), 나중에 스위치가 바뀌어도 풀지 않는다.
export class ChecklistView {
  private set: ChecklistSet = checklistFor(undefined);
  private kind: AircraftKind | undefined;
  private marks: Record<string, Mark[]> = {};
  private current = 0;
  private autoReason: string | null = null;
  private phase: FlightPhase | null = null;
  private aircraftLabel = '';
  private live: SwitchValues | null = null;
  private flight: { ias: number; onGround: boolean } | null = null;
  private mcdu: Partial<Record<string, McduStepState>> | null = null;
  private planVals: Pick<LiveValues, 'fuelOk' | 'towOk' | 'v1' | 'vr'> = {};
  private text: PlanText = {};
  // 항목 위 카드 (연료 계획, MCDU 상태, V속도). main.ts가 PREP 카드 모듈을 연결한다
  private cardFor: ((kind: CardKind) => HTMLElement | null) | null = null;
  private hideDone = false;
  // 음성 진행: 켜져 있으면 현재 항목을 읽어 주고 조이스틱 버튼으로 다음 항목으로 넘긴다
  private say: ((text: string) => void) | null = null;

  constructor(private readonly root: HTMLElement) {
    try { this.hideDone = localStorage.getItem(HIDE_KEY) === '1'; } catch { /* 무시 */ }
    this.load();
    this.render();
  }

  setAircraft(kind: AircraftKind | undefined, label: string): void {
    const next = checklistFor(kind);
    const changed = kind !== this.kind;
    this.kind = kind;
    this.aircraftLabel = label;
    if (next.id !== this.set.id) {
      this.set = next;
      this.current = 0;
      this.autoReason = null;
      this.load();
      if (this.phase) this.autoSelect(this.phase);
    }
    if (!changed && next.id === this.set.id && label === this.aircraftLabel) return;
    this.latchAndRead();
    this.render();
  }

  setVoice(say: ((text: string) => void) | null): void {
    if (!!say === !!this.say) { this.say = say; return; }
    this.say = say;
    this.render();
  }

  // 서버의 스위치 상태 (null = 시뮬레이터 연결 없음)
  setSwitches(values: SwitchValues | null): void {
    this.live = values;
    this.latchAndRead();
    this.render();
  }

  // 비행 데이터 중 자동 체크에 쓰는 값 (이륙 속도, 지상 여부). 10Hz로 오므로 다시 그리는 것은 바뀔 때만
  setFlight(ias: number | null, onGround: boolean | null): void {
    const next = ias === null || onGround === null ? null : { ias, onGround };
    const before = this.flight;
    this.flight = next;
    const cur = this.set.lists[this.current];
    // 이륙 목록을 보고 있을 때만 속도 변화로 다시 확인한다
    if (cur.card === 'speeds' || before?.onGround !== next?.onGround) {
      const n = this.pending();
      this.latchAndRead();
      if (this.pending() !== n || before?.onGround !== next?.onGround) this.render();
    }
  }

  // MCDU 탭 자동 입력 단계 상태 (null = 단계 없음)
  setMcdu(states: Partial<Record<string, McduStepState>> | null): void {
    if (JSON.stringify(states) === JSON.stringify(this.mcdu)) return;
    this.mcdu = states;
    this.latchAndRead();
    this.render();
  }

  // 계획 값: 줄에 보여 줄 글자와 자동 체크에 쓰는 숫자 (연료 맞음, V1 등)
  setPlan(text: PlanText, vals: Pick<LiveValues, 'fuelOk' | 'towOk' | 'v1' | 'vr'>): void {
    if (JSON.stringify([text, vals]) === JSON.stringify([this.text, this.planVals])) return;
    this.text = text;
    this.planVals = vals;
    this.latchAndRead();
    this.render();
  }

  setCards(cardFor: (kind: CardKind) => HTMLElement | null): void {
    this.cardFor = cardFor;
    this.render();
  }

  // 카드 안 값이 바뀌어 다시 그려야 할 때 (연료 입력 등)
  refresh(): void {
    this.render();
  }

  private ac(): Ac | null {
    return this.kind === 'fbw-a32nx' ? 'fbw' : this.kind === 'cessna' ? null : 'asobo';
  }

  // 이 기체에서 보이는 줄인지
  private shows(it: CheckItem): boolean {
    return !it.only || it.only === this.ac();
  }

  // 기본 기체에서 흐리게 '생략 가능'인 줄 (진행 숫자에서 빠짐)
  private skipped(it: CheckItem): boolean {
    return !!it.asoboSkip && this.ac() === 'asobo';
  }

  // 진행에 세는 줄
  private counts(it: CheckItem): boolean {
    return this.shows(it) && !this.skipped(it);
  }

  private values(): LiveValues | null {
    if (!this.live && !this.mcdu && !this.flight) return null;
    const v: LiveValues = { ...(this.live ?? {}), ...this.planVals };
    if (this.live) {
      // 시뮬레이터 연결 중일 때만 계획 비교 값을 쓴다
    } else {
      delete v.fuelOk;
      delete v.towOk;
    }
    if (this.mcdu) v.mcdu = this.mcdu;
    if (this.flight) { v.ias = this.flight.ias; v.onGround = this.flight.onGround ? 1 : 0; }
    return v;
  }

  // 이 기체에서 자동으로 읽는 항목인지
  private autoOf(it: CheckItem) {
    const ac = this.ac();
    return ac ? it.auto?.[ac] ?? null : null;
  }

  // 값 글자의 {block} 같은 자리에 계획 값을 넣는다
  private fill(t: string): string {
    return t.replace(/\{(\w+)\}/g, (_, k: keyof PlanText) => this.text[k] ?? '—');
  }

  private liveOf(it: CheckItem): boolean | null {
    const a = this.autoOf(it);
    const v = this.values();
    return a && v ? a.test(v) : null;
  }

  private chip(it: CheckItem): Chip {
    const a = this.autoOf(it);
    if (!a) return { kind: 'manual', text: '직접' };
    const ok = this.liveOf(it);
    if (ok === null) return { kind: 'manual', text: '직접' };
    if (ok) return { kind: 'auto', text: '자동' };
    return { kind: 'wait', text: `지금 ${a.now(this.values()!)}` };
  }

  private marksOf(l: ChecklistDef): Mark[] {
    const m = this.marks[l.id];
    return listItems(l).map((_, i) => (m?.[i] === true ? true : m?.[i] === false ? false : null));
  }

  private checkedOf(l: ChecklistDef): boolean[] {
    return this.marksOf(l).map((m) => m === true);
  }

  // 현재 목록의 자동 항목 중 맞는 것을 체크해 둔다. 음성 진행 중이면 읽던 항목이 끝났을 때 다음 항목을 읽는다
  private latchAndRead(): void {
    const l = this.set.lists[this.current];
    const before = this.pending();
    const m = this.marksOf(l);
    let changed = false;
    listItems(l).forEach((it, i) => {
      if (m[i] === null && this.liveOf(it) === true) { m[i] = true; changed = true; }
    });
    if (!changed) return;
    this.marks[l.id] = m;
    this.save();
    if (this.say && this.pending() !== before) this.readCurrent();
  }

  // 현재 목록에서 아직 체크하지 않은 첫 항목 (보이지 않거나 생략 가능한 줄은 건너뜀)
  private pending(l: ChecklistDef = this.set.lists[this.current]): number {
    const items = listItems(l);
    const c = this.checkedOf(l);
    return c.findIndex((ok, i) => !ok && this.counts(items[i]));
  }

  private progress(l: ChecklistDef): { done: number; total: number } {
    const items = listItems(l);
    const c = this.checkedOf(l);
    let done = 0, total = 0;
    items.forEach((it, i) => { if (this.counts(it)) { total++; if (c[i]) done++; } });
    return { done, total };
  }

  readCurrent(): void {
    if (!this.say) return;
    const l = this.set.lists[this.current];
    const i = this.pending();
    const it = listItems(l)[i];
    this.say(i < 0 ? `${l.name} complete` : `${it.name}. ${this.fill(it.want)}`);
  }

  // 조이스틱 버튼 / "체크하고 다음": 지금 항목을 체크하고 다음 항목을 읽는다
  advance(): void {
    if (!this.say) return;
    const l = this.set.lists[this.current];
    const i = this.pending();
    if (i < 0) {
      // 다 끝난 목록이면 다음 목록으로
      if (this.current + 1 < this.set.lists.length) this.select(this.current + 1);
      return;
    }
    const m = this.marksOf(l);
    m[i] = true;
    this.marks[l.id] = m;
    this.save();
    this.render();
    this.readCurrent();
  }

  setPhase(phase: FlightPhase): void {
    if (phase === this.phase) return;
    const prev = this.phase;
    this.phase = phase;
    // 착륙 후 오래 정지해 다음 비행 준비로 넘어가면 체크를 비운다
    if (prev === 'landed' && phase === 'preflight') this.resetAll();
    const before = this.current;
    this.autoSelect(phase);
    if (this.current !== before) {
      this.latchAndRead();
      this.render();
      this.readCurrent();
    } else {
      this.render();
    }
  }

  // 감지된 단계에 해당하는 목록 중 아직 끝나지 않은 첫 목록을 고른다.
  // 그 단계의 목록이 없으면(예: A320의 TAKEOFF, CRUISE) 바로 앞 단계의 목록을 본다.
  private autoSelect(phase: FlightPhase): void {
    for (let p = FLIGHT_PHASES.indexOf(phase); p >= 0; p--) {
      const forPhase = this.set.lists.filter((l) => l.phase === FLIGHT_PHASES[p]);
      if (forPhase.length === 0) continue;
      const pick = forPhase.find((l) => !this.isDone(l));
      const idx = pick ? this.set.lists.indexOf(pick) : -1;
      if (idx >= 0 && idx !== this.current) {
        this.current = idx;
        this.autoReason = `${PHASE_LABEL[phase]} 감지 → 자동 선택됨`;
      }
      return;
    }
  }

  private isDone(l: ChecklistDef): boolean {
    return this.pending(l) < 0;
  }

  private toggle(l: ChecklistDef, i: number): void {
    const m = this.marksOf(l);
    m[i] = m[i] === true ? false : true;
    this.marks[l.id] = m;
    this.save();
    this.render();
  }

  private resetList(l: ChecklistDef): void {
    delete this.marks[l.id];
    this.save();
    this.latchAndRead();
    this.render();
  }

  private resetAll(): void {
    this.marks = {};
    this.current = 0;
    this.save();
  }

  private select(idx: number): void {
    this.current = idx;
    this.autoReason = null;
    this.latchAndRead();
    this.render();
    this.readCurrent();
  }

  private voiceBar(l: ChecklistDef, pending: number): HTMLElement {
    const box = el('div', 'cl-voice');
    box.innerHTML = '<svg class="cl-voice__icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9 H8 L13 5 V19 L8 15 H4 Z"/><path d="M16 9 C17.5 10.5 17.5 13.5 16 15"/><path d="M19 6.5 C22 9.5 22 14.5 19 17.5"/></svg>';
    const text = el('span', 'cl-voice__text');
    const it = listItems(l)[pending];
    text.append(
      el('span', 'cl-voice__hint', '읽는 중 · 조이스틱 버튼 = 체크하고 다음 · 자동 체크되면 저절로 넘어감'),
      el('span', 'mono cl-voice__item', pending < 0 ? '모두 확인했습니다' : `${it.name} — ${this.fill(it.want)}`)
    );
    const again = el('button', 'cl-voice__btn', '다시 읽기');
    again.addEventListener('click', () => this.readCurrent());
    const next = el('button', 'cl-voice__btn cl-voice__btn--next', '체크하고 다음');
    next.addEventListener('click', () => this.advance());
    box.append(text, again, next);
    return box;
  }

  private load(): void {
    try {
      this.marks = JSON.parse(localStorage.getItem(STORE_PREFIX + this.set.id) ?? '{}') as Record<string, Mark[]>;
    } catch {
      this.marks = {};
    }
  }

  private save(): void {
    try { localStorage.setItem(STORE_PREFIX + this.set.id, JSON.stringify(this.marks)); } catch { /* 저장 불가 환경 무시 */ }
  }

  // ? 위치 안내: 지금 목록에서 보이는 줄 중 위치가 있는 것만 넘겨 본다
  private locator: Locator | null = null;
  private locEntries(l: ChecklistDef): { it: CheckItem; entry: LocEntry }[] {
    const ac = this.ac() ?? 'asobo';
    return listItems(l).filter((it) => this.shows(it)).flatMap((it) => {
      const spot = spotFor(this.set.id, it.name, ac);
      return spot ? [{ it, entry: { name: it.name, want: this.fill(it.want), spot } }] : [];
    });
  }
  private openLoc(l: ChecklistDef, it: CheckItem): void {
    const list = this.locEntries(l);
    const k = list.findIndex((x) => x.it === it);
    if (k < 0) return;
    this.locator ??= new Locator();
    this.locator.open(list.map((x) => x.entry), k);
  }

  private itemRow(l: ChecklistDef, it: CheckItem, idx: number, checked: boolean, reading: boolean, next: boolean): HTMLElement {
    const row = el('div', 'cl-row');
    const b = el('button', 'cl-item');
    b.setAttribute('aria-pressed', String(checked));
    if (reading) { b.dataset.reading = 'true'; b.dataset.idx = `${l.id}:${idx}`; }
    if (next) b.dataset.next = 'true';
    const skip = this.skipped(it);
    if (skip) b.dataset.skip = 'true';
    const box = el('span', 'cl-item__box');
    if (checked) box.innerHTML = CHECK_SVG;
    const text = el('span', 'cl-item__text');
    text.append(el('span', 'cl-item__challenge', it.name));
    if (it.where) text.append(el('span', 'cl-item__where', this.fill(it.where)));
    const right = el('span', 'cl-item__right');
    const tags = el('span', 'cl-item__tags');
    const tag = skip ? '기본 기체 · 생략 가능' : it.only === 'fbw' ? 'FBW' : it.only === 'asobo' ? '기본 기체' : '';
    if (tag) tags.append(el('span', 'cl-tag', tag));
    if (!skip) {
      const chip = this.chip(it);
      const c = el('span', 'cl-chip', checked && chip.kind === 'wait' ? '체크' : chip.text);
      c.dataset.kind = checked && chip.kind !== 'auto' ? 'manual' : chip.kind;
      tags.append(c);
    }
    right.append(el('span', 'mono cl-item__response', this.fill(it.want)), tags);
    b.append(box, text, right);
    b.addEventListener('click', () => this.toggle(l, idx));
    row.append(b);
    if (spotFor(this.set.id, it.name, this.ac() ?? 'asobo')) {
      const q = el('button', 'cl-loc', '?');
      q.setAttribute('aria-label', `${it.name} 위치 보기`);
      q.addEventListener('click', () => this.openLoc(l, it));
      row.append(q);
    }
    return row;
  }

  private render(): void {
    const lists = this.set.lists;
    const cur = lists[this.current];
    const curChecked = this.checkedOf(cur);
    const curItems = listItems(cur);
    const { done, total } = this.progress(cur);
    const all = done === total;

    // 왼쪽: 목록 (묶음 제목: 지상 준비, 시동 · 택시 …)
    const side = el('div', 'panel cl-lists');
    const head = el('div', 'cl-lists__head');
    const resetAll = el('button', 'cl-link', '전체 초기화');
    resetAll.addEventListener('click', () => { this.resetAll(); this.latchAndRead(); this.render(); });
    head.append(el('span', 'cl-lists__title', this.set.title), resetAll);
    side.append(head);
    let section: string | undefined;
    lists.forEach((l, i) => {
      if (l.section && l.section !== section) {
        section = l.section;
        side.append(el('span', 'cl-lists__section', l.section));
      }
      const btn = el('button', 'cl-list');
      const p = this.progress(l);
      const listDone = p.done === p.total;
      btn.dataset.state = i === this.current ? 'current' : listDone ? 'done' : p.done ? 'part' : 'todo';
      const st = el('span', 'cl-list__status', listDone ? '완료' : `${p.done}/${p.total}`);
      st.dataset.done = String(listDone);
      const names = el('span', 'cl-list__names');
      names.append(el('span', 'cl-list__name', l.name));
      if (l.ko) names.append(el('span', 'cl-list__ko', l.ko));
      btn.append(el('span', 'mono cl-list__no', String(i + 1).padStart(2, '0')), names, st);
      btn.addEventListener('click', () => this.select(i));
      side.append(btn);
    });

    // 오른쪽: 현재 목록 항목
    const main = el('div', 'panel cl-main');
    const top = el('div', 'cl-main__head');
    const titles = el('div', 'cl-main__titles');
    titles.append(
      el('span', 'cl-main__name', cur.name),
      el('span', 'cl-main__reason', [this.autoReason, cur.ko].filter(Boolean).join(' · ') || this.aircraftLabel || ' ')
    );
    const progress = el('span', 'mono cl-main__progress', `${done} / ${total}`);
    progress.dataset.done = String(all);
    top.append(titles, progress);

    const bar = el('div', 'cl-bar');
    const fill = el('div', 'cl-bar__fill');
    fill.style.width = `${total ? Math.round((done / total) * 100) : 100}%`;
    fill.dataset.done = String(all);
    bar.append(fill);

    // 범례 + 남은 것만 보기
    const legend = el('div', 'cl-legend');
    const hasAuto = curItems.some((it) => this.shows(it) && this.autoOf(it)) && this.values() !== null;
    if (hasAuto) {
      for (const [kind, label, desc] of [['auto', '자동', '스위치가 맞으면 저절로 체크'], ['wait', '지금 OFF', '읽을 수 있는데 아직 안 맞음'], ['manual', '직접', '눌러서 체크']] as const) {
        const sp = el('span', 'cl-legend__item');
        const c = el('span', 'cl-chip', label);
        c.dataset.kind = kind;
        sp.append(c, document.createTextNode(desc));
        legend.append(sp);
      }
    } else {
      legend.append(el('span', 'cl-legend__item', this.values() === null ? '시뮬레이터에 연결되면 스위치를 읽어 자동으로 체크해요' : '이 목록은 눌러서 체크해요'));
    }
    legend.append(el('span', 'cl-legend__gap'));
    const hide = el('button', 'cl-btn cl-btn--small', '남은 것만 보기');
    hide.setAttribute('aria-pressed', String(this.hideDone));
    hide.addEventListener('click', () => {
      this.hideDone = !this.hideDone;
      try { localStorage.setItem(HIDE_KEY, this.hideDone ? '1' : '0'); } catch { /* 무시 */ }
      this.render();
    });
    legend.append(hide);

    // 항목: 위치별 묶음을 두 칸으로 나눈다 (묶음이 칸을 넘어가면 이어지는 칸에 제목을 다시 붙인다)
    const pending = this.pending();
    type Row = { group: number; item?: { it: CheckItem; idx: number } };
    const rows: Row[] = [];
    let idx = 0;
    cur.groups.forEach((g, gi) => {
      const visible = g.items.map((it) => ({ it, idx: idx++ }))
        .filter(({ it, idx: k }) => this.shows(it) && !(this.hideDone && (curChecked[k] || this.skipped(it))));
      if (visible.length === 0) return;
      if (g.name) rows.push({ group: gi });
      for (const item of visible) rows.push({ group: gi, item });
    });
    const itemsBox = el('div', 'cl-items');
    const itemCount = rows.filter((r) => r.item).length;
    if (itemCount === 0) {
      itemsBox.append(el('div', 'cl-items__empty', '모두 체크했어요'));
    } else {
      let split = rows.length;
      if (itemCount > 5) {
        let seen = 0;
        split = rows.findIndex((r) => r.item && ++seen > Math.ceil(itemCount / 2));
        // 묶음 제목이 칸 끝에 홀로 남지 않게
        while (split > 0 && !rows[split - 1].item) split--;
      }
      if (split < 0) split = rows.length;
      [rows.slice(0, split), rows.slice(split)].forEach((part, pi) => {
        if (part.length === 0) return;
        const col = el('div', 'cl-col');
        part.forEach((r, k) => {
          const g = cur.groups[r.group];
          if (!r.item) { col.append(this.groupHead(g.name, g.ko)); return; }
          if (pi === 1 && k === 0 && g.name) col.append(this.groupHead(g.name, `${g.ko} (계속)`));
          const { it, idx: n } = r.item;
          col.append(this.itemRow(cur, it, n, curChecked[n], !!this.say && n === pending, n === pending));
        });
        itemsBox.append(col);
      });
    }

    // 아래: 지금 할 것 + 리셋 + 다음
    const actions = el('div', 'cl-actions');
    const p = curItems[pending];
    const now = el('span', 'cl-now');
    if (p) {
      now.append(el('span', 'cl-now__label', '지금 할 것'), el('span', 'cl-now__text', `${p.name} → ${this.fill(p.want)}`));
    } else {
      now.append(el('span', 'cl-now__text cl-now__text--done', '이 단계 끝 · 다음 단계로 넘어가세요'));
    }
    const reset = el('button', 'cl-btn', '리셋');
    reset.addEventListener('click', () => this.resetList(cur));
    const nextList = lists[this.current + 1];
    const next = el('button', 'cl-btn cl-btn--next', nextList ? `다음: ${nextList.name} →` : '마지막 목록');
    next.dataset.ready = String(all);
    next.disabled = !nextList;
    if (nextList) next.addEventListener('click', () => this.select(this.current + 1));
    actions.append(now, reset, next);

    main.append(top, bar, legend);
    if (this.say) main.append(this.voiceBar(cur, pending));
    const card = cur.card && this.cardFor ? this.cardFor(cur.card) : null;
    if (card) main.append(card);
    main.append(itemsBox, actions);
    // 스위치 값이 1초마다 와서 다시 그리므로 스크롤 위치를 지킨다
    const prevItems = this.root.querySelector<HTMLElement>('.cl-items');
    const prevList = prevItems?.dataset.list;
    const prevTop = prevItems?.scrollTop ?? 0;
    const prevSide = this.root.querySelector<HTMLElement>('.cl-lists')?.scrollTop ?? 0;
    itemsBox.dataset.list = cur.id;
    this.root.replaceChildren(side, main);
    side.scrollTop = prevSide;
    if (prevList === cur.id) itemsBox.scrollTop = prevTop;
    // 음성 진행 중이면 읽는 줄이 보이게
    const reading = itemsBox.querySelector<HTMLElement>('[data-reading="true"]');
    if (reading && reading.dataset.idx !== this.lastReadIdx) {
      reading.scrollIntoView({ block: 'nearest' });
    }
    this.lastReadIdx = reading?.dataset.idx;
    // 목록을 바꾸면 고른 목록이 왼쪽에서 보이게
    if (this.lastListId !== cur.id) {
      side.querySelector<HTMLElement>('[data-state="current"]')?.scrollIntoView({ block: 'nearest' });
      this.lastListId = cur.id;
    }
  }

  private lastListId: string | undefined;
  private lastReadIdx: string | undefined;

  private groupHead(name: string, ko: string): HTMLElement {
    const h = el('div', 'cl-group');
    h.append(el('span', 'cl-group__name', name), el('span', 'cl-group__ko', ko));
    return h;
  }
}
