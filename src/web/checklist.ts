import { FLIGHT_PHASES, type AircraftKind, type FlightPhase } from '../shared/protocol';
import { checklistFor, type ChecklistDef, type ChecklistSet } from './checklists';

const STORE_PREFIX = 'efb.checklist.';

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

// 체크 상태는 기기(브라우저)에 저장한다. 서버를 다시 시작해도 진행 중인 비행의 체크가 남는다.
export class ChecklistView {
  private set: ChecklistSet = checklistFor(undefined);
  private checked: Record<string, boolean[]> = {};
  private current = 0;
  private autoReason: string | null = null;
  private phase: FlightPhase | null = null;
  private aircraftLabel = '';
  // 음성 진행: 켜져 있으면 현재 항목을 읽어 주고 조이스틱 버튼으로 다음 항목으로 넘긴다
  private say: ((text: string) => void) | null = null;

  constructor(private readonly root: HTMLElement) {
    this.load();
    this.render();
  }

  setAircraft(kind: AircraftKind | undefined, label: string): void {
    const next = checklistFor(kind);
    this.aircraftLabel = label;
    if (next.id !== this.set.id) {
      this.set = next;
      this.current = 0;
      this.autoReason = null;
      this.load();
      if (this.phase) this.autoSelect(this.phase);
    }
    this.render();
  }

  setVoice(say: ((text: string) => void) | null): void {
    if (!!say === !!this.say) { this.say = say; return; }
    this.say = say;
    this.render();
  }

  // 현재 목록에서 아직 체크하지 않은 첫 항목
  private pending(): number {
    return this.items(this.set.lists[this.current]).indexOf(false);
  }

  readCurrent(): void {
    if (!this.say) return;
    const l = this.set.lists[this.current];
    const i = this.pending();
    this.say(i < 0 ? `${l.name} checklist complete` : `${l.items[i][0]}. ${l.items[i][1]}`);
  }

  // 조이스틱 버튼 / "확인 · 다음": 지금 항목을 체크하고 다음 항목을 읽는다
  advance(): void {
    if (!this.say) return;
    const l = this.set.lists[this.current];
    const i = this.pending();
    if (i < 0) {
      // 다 끝난 목록이면 다음 목록으로
      if (this.current + 1 < this.set.lists.length) this.select(this.current + 1);
      return;
    }
    const c = this.items(l);
    c[i] = true;
    this.checked[l.id] = c;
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
    this.render();
    if (this.current !== before) this.readCurrent();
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

  private items(l: ChecklistDef): boolean[] {
    const c = this.checked[l.id];
    return l.items.map((_, i) => c?.[i] === true);
  }

  private isDone(l: ChecklistDef): boolean {
    return this.items(l).every(Boolean);
  }

  private toggle(l: ChecklistDef, i: number): void {
    const c = this.items(l);
    c[i] = !c[i];
    this.checked[l.id] = c;
    this.save();
    this.render();
  }

  private resetList(l: ChecklistDef): void {
    delete this.checked[l.id];
    this.save();
    this.render();
  }

  private resetAll(): void {
    this.checked = {};
    this.current = 0;
    this.save();
  }

  private select(idx: number): void {
    this.current = idx;
    this.autoReason = null;
    this.render();
    this.readCurrent();
  }

  private voiceBar(l: ChecklistDef, pending: number): HTMLElement {
    const box = el('div', 'cl-voice');
    box.innerHTML = '<svg class="cl-voice__icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9 H8 L13 5 V19 L8 15 H4 Z"/><path d="M16 9 C17.5 10.5 17.5 13.5 16 15"/><path d="M19 6.5 C22 9.5 22 14.5 19 17.5"/></svg>';
    const text = el('span', 'cl-voice__text');
    text.append(
      el('span', 'cl-voice__hint', '읽는 중 · 조이스틱 버튼 = 확인하고 다음'),
      el('span', 'mono cl-voice__item', pending < 0 ? '모두 확인했습니다' : `${l.items[pending][0]} — ${l.items[pending][1]}`)
    );
    const again = el('button', 'cl-voice__btn', '다시 읽기');
    again.addEventListener('click', () => this.readCurrent());
    const next = el('button', 'cl-voice__btn cl-voice__btn--next', '확인 · 다음');
    next.addEventListener('click', () => this.advance());
    box.append(text, again, next);
    return box;
  }

  private load(): void {
    try {
      this.checked = JSON.parse(localStorage.getItem(STORE_PREFIX + this.set.id) ?? '{}') as Record<string, boolean[]>;
    } catch {
      this.checked = {};
    }
  }

  private save(): void {
    try { localStorage.setItem(STORE_PREFIX + this.set.id, JSON.stringify(this.checked)); } catch { /* 저장 불가 환경 무시 */ }
  }

  private render(): void {
    const lists = this.set.lists;
    const cur = lists[this.current];
    const curItems = this.items(cur);
    const done = curItems.filter(Boolean).length;
    const all = done === curItems.length;

    // 왼쪽: 목록
    const side = el('div', 'panel cl-lists');
    const head = el('div', 'cl-lists__head');
    const resetAll = el('button', 'cl-link', '전체 초기화');
    resetAll.addEventListener('click', () => { this.resetAll(); this.render(); });
    head.append(el('span', 'cl-lists__title', this.set.title), resetAll);
    side.append(head);
    lists.forEach((l, i) => {
      const btn = el('button', 'cl-list');
      const listDone = this.isDone(l);
      btn.dataset.state = i === this.current ? 'current' : listDone ? 'done' : 'todo';
      const status = listDone ? '완료' : i === this.current ? '진행 중' : '대기';
      const st = el('span', 'cl-list__status', status);
      st.dataset.done = String(listDone);
      btn.append(el('span', undefined, l.name), st);
      btn.addEventListener('click', () => this.select(i));
      side.append(btn);
    });

    // 오른쪽: 현재 목록 항목
    const main = el('div', 'panel cl-main');
    const top = el('div', 'cl-main__head');
    const titles = el('div', 'cl-main__titles');
    titles.append(
      el('span', 'cl-main__name', cur.name),
      el('span', 'cl-main__reason', this.autoReason ?? (this.aircraftLabel || ' '))
    );
    const progress = el('span', 'mono cl-main__progress', `${done} / ${curItems.length}`);
    progress.dataset.done = String(all);
    top.append(titles, progress);

    const bar = el('div', 'cl-bar');
    const fill = el('div', 'cl-bar__fill');
    fill.style.width = `${Math.round((done / curItems.length) * 100)}%`;
    fill.dataset.done = String(all);
    bar.append(fill);

    const pending = curItems.indexOf(false);
    const itemsBox = el('div', 'cl-items');
    cur.items.forEach(([challenge, response], i) => {
      const b = el('button', 'cl-item');
      b.setAttribute('aria-pressed', String(curItems[i]));
      if (this.say && i === pending) b.dataset.reading = 'true';
      const box = el('span', 'cl-item__box');
      if (curItems[i]) box.innerHTML = CHECK_SVG;
      b.append(box, el('span', 'cl-item__challenge', challenge), el('span', 'mono cl-item__response', response));
      b.addEventListener('click', () => this.toggle(cur, i));
      itemsBox.append(b);
    });

    const actions = el('div', 'cl-actions');
    const reset = el('button', 'cl-btn', '리셋');
    reset.addEventListener('click', () => this.resetList(cur));
    const nextList = lists[this.current + 1];
    const next = el('button', 'cl-btn cl-btn--next', nextList ? `다음: ${nextList.name} →` : '마지막 목록');
    next.dataset.ready = String(all);
    next.disabled = !nextList;
    if (nextList) next.addEventListener('click', () => this.select(this.current + 1));
    actions.append(reset, next);

    main.append(top, bar);
    if (this.say) main.append(this.voiceBar(cur, pending));
    main.append(itemsBox, actions);
    this.root.replaceChildren(side, main);
  }
}
