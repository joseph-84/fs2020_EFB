import { FLIGHT_PHASES, type AircraftKind, type FlightPhase } from '../shared/protocol';
import { checklistFor, listItems, type CheckItem, type ChecklistDef, type ChecklistSet, type LiveValues } from './checklists';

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
  private live: LiveValues | null = null;
  private mcduDone: boolean | null = null;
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
    this.kind = kind;
    this.aircraftLabel = label;
    if (next.id !== this.set.id) {
      this.set = next;
      this.current = 0;
      this.autoReason = null;
      this.load();
      if (this.phase) this.autoSelect(this.phase);
    }
    this.latchAndRead();
    this.render();
  }

  setVoice(say: ((text: string) => void) | null): void {
    if (!!say === !!this.say) { this.say = say; return; }
    this.say = say;
    this.render();
  }

  // 서버의 스위치 상태 (null = 시뮬레이터 연결 없음)
  setSwitches(values: LiveValues | null): void {
    this.live = values;
    this.latchAndRead();
    this.render();
  }

  // MCDU 탭 자동 입력이 끝났는지 (null = 단계 없음)
  setMcduDone(done: boolean | null): void {
    if (done === this.mcduDone) return;
    this.mcduDone = done;
    this.latchAndRead();
    this.render();
  }

  private values(): LiveValues | null {
    if (!this.live && this.mcduDone === null) return null;
    const v: LiveValues = { ...(this.live ?? {}) };
    if (this.mcduDone !== null) v.mcduDone = this.mcduDone ? 1 : 0;
    return v;
  }

  // 이 기체에서 자동으로 읽는 항목인지
  private autoOf(it: CheckItem) {
    if (!it.auto) return null;
    if (this.kind === 'fbw-a32nx' && !it.auto.fbw) return null;
    if (this.kind === 'cessna') return null;
    return it.auto;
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

  // 현재 목록에서 아직 체크하지 않은 첫 항목
  private pending(): number {
    return this.checkedOf(this.set.lists[this.current]).indexOf(false);
  }

  readCurrent(): void {
    if (!this.say) return;
    const l = this.set.lists[this.current];
    const i = this.pending();
    const it = listItems(l)[i];
    this.say(i < 0 ? `${l.name} complete` : `${it.name}. ${it.want}`);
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
    return this.checkedOf(l).every(Boolean);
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
      el('span', 'mono cl-voice__item', pending < 0 ? '모두 확인했습니다' : `${it.name} — ${it.want}`)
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

  private itemRow(l: ChecklistDef, it: CheckItem, idx: number, checked: boolean, reading: boolean): HTMLElement {
    const b = el('button', 'cl-item');
    b.setAttribute('aria-pressed', String(checked));
    if (reading) { b.dataset.reading = 'true'; b.dataset.idx = `${l.id}:${idx}`; }
    const box = el('span', 'cl-item__box');
    if (checked) box.innerHTML = CHECK_SVG;
    const text = el('span', 'cl-item__text');
    text.append(el('span', 'cl-item__challenge', it.name));
    if (it.where) text.append(el('span', 'cl-item__where', it.where));
    const chip = this.chip(it);
    const c = el('span', 'cl-chip', chip.text);
    c.dataset.kind = chip.kind;
    b.append(box, text, el('span', 'mono cl-item__response', it.want), c);
    b.addEventListener('click', () => this.toggle(l, idx));
    return b;
  }

  private render(): void {
    const lists = this.set.lists;
    const cur = lists[this.current];
    const curChecked = this.checkedOf(cur);
    const done = curChecked.filter(Boolean).length;
    const all = done === curChecked.length;

    // 왼쪽: 목록
    const side = el('div', 'panel cl-lists');
    const head = el('div', 'cl-lists__head');
    const resetAll = el('button', 'cl-link', '전체 초기화');
    resetAll.addEventListener('click', () => { this.resetAll(); this.latchAndRead(); this.render(); });
    head.append(el('span', 'cl-lists__title', this.set.title), resetAll);
    side.append(head);
    lists.forEach((l, i) => {
      const btn = el('button', 'cl-list');
      const c = this.checkedOf(l);
      const n = c.filter(Boolean).length;
      const listDone = n === c.length;
      btn.dataset.state = i === this.current ? 'current' : listDone ? 'done' : 'todo';
      const st = el('span', 'cl-list__status', listDone ? '완료' : `${n}/${c.length}`);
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
    const progress = el('span', 'mono cl-main__progress', `${done} / ${curChecked.length}`);
    progress.dataset.done = String(all);
    top.append(titles, progress);

    const bar = el('div', 'cl-bar');
    const fill = el('div', 'cl-bar__fill');
    fill.style.width = `${Math.round((done / curChecked.length) * 100)}%`;
    fill.dataset.done = String(all);
    bar.append(fill);

    // 범례 + 남은 것만 보기
    const legend = el('div', 'cl-legend');
    const hasAuto = listItems(cur).some((it) => this.autoOf(it)) && this.values() !== null;
    if (hasAuto) {
      for (const [kind, label, desc] of [['auto', '자동', '스위치가 맞으면 저절로 체크'], ['wait', '지금 OFF', '읽을 수 있는데 아직 안 맞음'], ['manual', '직접', '눌러서 체크']] as const) {
        const s = el('span', 'cl-legend__item');
        const c = el('span', 'cl-chip', label);
        c.dataset.kind = kind;
        s.append(c, document.createTextNode(desc));
        legend.append(s);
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
    const pending = curChecked.indexOf(false);
    type Row = { group: number; item?: { it: CheckItem; idx: number } };
    const rows: Row[] = [];
    let idx = 0;
    cur.groups.forEach((g, gi) => {
      const visible = g.items.map((it) => ({ it, idx: idx++ })).filter(({ idx: k }) => !(this.hideDone && curChecked[k]));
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
          col.append(this.itemRow(cur, it, n, curChecked[n], !!this.say && n === pending));
        });
        itemsBox.append(col);
      });
    }

    const actions = el('div', 'cl-actions');
    const reset = el('button', 'cl-btn', '리셋');
    reset.addEventListener('click', () => this.resetList(cur));
    const nextList = lists[this.current + 1];
    const next = el('button', 'cl-btn cl-btn--next', nextList ? `다음: ${nextList.name} →` : '마지막 목록');
    next.dataset.ready = String(all);
    next.disabled = !nextList;
    if (nextList) next.addEventListener('click', () => this.select(this.current + 1));
    actions.append(reset, next);

    main.append(top, bar, legend);
    if (this.say) main.append(this.voiceBar(cur, pending));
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
  }

  private lastReadIdx: string | undefined;

  private groupHead(name: string, ko: string): HTMLElement {
    const h = el('div', 'cl-group');
    h.append(el('span', 'cl-group__name', name), el('span', 'cl-group__ko', ko));
    return h;
  }
}
