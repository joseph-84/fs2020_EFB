import { mcduSpans, type Command, type McduScreen, type McduState, type RoutePlan } from '../shared/protocol';

// MCDU 탭 (디자인 시안 승인 2026-12-18): 왼쪽 자동 입력, 오른쪽 터치 MCDU 키패드 + 화면(FBW SimBridge)

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// 기능 키 3줄 × 7칸 (실제 MCDU 배치). 빈 칸은 ''
const FKEYS: Array<[string, string]> = [
  ['DIR', 'DIR'], ['PROG', 'PROG'], ['PERF', 'PERF'], ['INIT', 'INIT'], ['DATA', 'DATA'], ['', ''], ['BRT', 'BRT'],
  ['FPLN', 'F-PLN'], ['RAD', 'RAD NAV'], ['FUEL', 'FUEL PRED'], ['SEC', 'SEC F-PLN'], ['ATC', 'ATC COMM'], ['MENU', 'MCDU MENU'], ['DIM', 'DIM'],
  ['AIRPORT', 'AIRPORT'], ['', ''], ['PREVPAGE', '←'], ['UP', '↑'], ['NEXTPAGE', '→'], ['DOWN', '↓'], ['', '']
];
const DIGITS: Array<[string, string]> = [
  ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'], ['6', '6'], ['7', '7'], ['8', '8'], ['9', '9'], ['DOT', '.'], ['0', '0'], ['PLUSMINUS', '+/-']
];
const ALPHA: Array<[string, string]> = [
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c): [string, string] => [c, c]),
  ['DIV', '/'], ['SP', 'SP'], ['OVFY', 'OVFY'], ['CLR', 'CLR']
];

const STATE_LABEL: Record<string, string> = { wait: '대기', live: '입력 중', done: '완료', skip: '건너뜀', manual: '수동', error: '오류' };

export class McduView {
  private state: McduState | null = null;
  private plan: RoutePlan | null = null;
  private readonly els: Record<string, HTMLElement> = {};
  private readonly keyButtons: HTMLButtonElement[] = [];

  constructor(private readonly root: HTMLElement, private readonly send: (c: Command) => void) {
    this.build();
    this.render();
  }

  setPlan(plan: RoutePlan | null): void {
    this.plan = plan;
    this.renderSummary();
  }

  update(state: McduState): void {
    this.state = state;
    this.render();
  }

  private key(k: string): void { this.send({ name: 'mcdu.key', key: k }); }

  private build(): void {
    const r = this.root;
    r.replaceChildren();

    // --- 왼쪽: 자동 입력 ---
    const auto = el('section', 'panel mcdu-auto');
    const head = el('div', 'mcdu-auto__head');
    head.append(el('h2', 'mcdu-auto__title', '자동 입력'));
    const pause = el('label', 'mcdu-pause');
    const box = el('input');
    box.type = 'checkbox';
    box.addEventListener('change', () => this.send({ name: 'mcdu.pauseEach', on: box.checked }));
    pause.append(box, el('span', '', '단계마다 멈추고 확인'));
    head.append(pause);
    this.els.pause = box;

    const summary = el('div', 'mcdu-summary');
    this.els.summary = summary;
    const steps = el('ol', 'mcdu-steps');
    this.els.steps = steps;
    const msg = el('p', 'mcdu-msg');
    this.els.msg = msg;

    const actions = el('div', 'mcdu-actions');
    const b1 = el('button', 'route-btn route-btn--primary mcdu-actions__main');
    const b2 = el('button', 'route-btn mcdu-actions__btn');
    const b3 = el('button', 'route-btn mcdu-actions__btn mcdu-actions__stop', '중지');
    b1.addEventListener('click', () => {
      const s = this.state;
      if (!s) return;
      if (s.waiting) this.send({ name: 'mcdu.run', action: 'continue' });
      else if (!s.running) this.send({ name: 'mcdu.run', action: 'all', step: s.selected });
    });
    b2.addEventListener('click', () => {
      const s = this.state;
      if (!s) return;
      if (s.waiting) this.send({ name: 'mcdu.run', action: 'retry' });
      else if (!s.running) this.send({ name: 'mcdu.run', action: 'step', step: s.selected });
    });
    b3.addEventListener('click', () => this.send({ name: 'mcdu.run', action: 'stop' }));
    actions.append(b1, b2, b3);
    Object.assign(this.els, { b1, b2, b3 });
    auto.append(head, summary, steps, msg, actions);

    // --- 오른쪽: MCDU ---
    const pad = el('section', 'panel mcdu-pad');
    const phead = el('div', 'mcdu-pad__head');
    phead.append(el('h2', 'mcdu-pad__title', 'MCDU'));
    const conn = el('span', 'mcdu-conn');
    this.els.conn = conn;
    phead.append(conn);

    const scrRow = el('div', 'mcdu-scr-row');
    const lsk = (side: 'L' | 'R') => {
      const col = el('div', 'mcdu-lsks');
      for (let i = 1; i <= 6; i++) {
        const b = el('button', 'mcdu-lsk');
        b.setAttribute('aria-label', `${side === 'L' ? '왼쪽' : '오른쪽'} ${i}번 줄 선택 키`);
        b.addEventListener('click', () => this.key(`${side}${i}`));
        this.keyButtons.push(b);
        col.append(b);
      }
      return col;
    };
    const screen = el('div', 'mcdu-screen');
    this.els.screen = screen;
    scrRow.append(lsk('L'), screen, lsk('R'));

    const grid = (cls: string, keys: Array<[string, string]>) => {
      const g = el('div', cls);
      for (const [k, label] of keys) {
        if (!k) { g.append(el('span')); continue; }
        const b = el('button', 'mcdu-key', label);
        if (label.length > 4) b.classList.add('mcdu-key--small');
        if (k === 'CLR') b.classList.add('mcdu-key--clr');
        b.addEventListener('click', () => this.key(k));
        this.keyButtons.push(b);
        g.append(b);
      }
      return g;
    };
    const kb = el('div', 'mcdu-kb');
    kb.append(grid('mcdu-digits', DIGITS), grid('mcdu-alpha', ALPHA));
    pad.append(phead, scrRow, grid('mcdu-fkeys', FKEYS), kb);

    r.append(auto, pad);
  }

  private renderSummary(): void {
    const p = this.plan, box = this.els.summary;
    box.replaceChildren();
    if (!p) { box.hidden = true; return; }
    box.hidden = false;
    const item = (label: string, value: string, wide = false) => {
      const d = el('div', wide ? 'mcdu-summary__item mcdu-summary__item--wide' : 'mcdu-summary__item');
      d.append(el('span', 'mcdu-summary__label', label), el('span', `mono mcdu-summary__value${wide ? ' mcdu-summary__value--route' : ''}`, value));
      box.append(d);
    };
    const flv = p.crzAlt === null ? '—' : `FL${String(Math.round(p.crzAlt / 100)).padStart(3, '0')}`;
    item('출발', `${p.dep.icao} ${p.dep.rwy ?? ''}`.trim());
    item('도착', `${p.arr.icao} ${p.arr.rwy ?? ''}`.trim());
    item('순항 / CI', `${flv} / ${p.costIndex ?? '—'}`);
    item('접근', p.appr?.label ?? '—');
    item('경로', [p.sid, p.route, p.star].filter(Boolean).join(' · ') || '—', true);
  }

  private render(): void {
    const s = this.state;
    this.root.dataset.supported = String(!!s?.supported);
    this.renderSteps(s);
    this.renderButtons(s);
    this.renderConn(s);
    this.renderScreen(s);
    (this.els.pause as HTMLInputElement).checked = s?.pauseEach ?? true;
    const busy = !!s?.running && !s.waiting;
    const noKeys = !s?.supported || !s.keys;
    for (const b of this.keyButtons) b.disabled = busy || noKeys;
  }

  private renderSteps(s: McduState | null): void {
    const list = this.els.steps;
    list.replaceChildren();
    const msg = this.els.msg;
    if (!s?.supported) {
      msg.textContent = 'MCDU 탭은 A320 (FBW A32NX / 기본 A320neo)에서 써요.';
      msg.dataset.kind = 'info';
      return;
    }
    s.steps.forEach((st, i) => {
      const li = el('li', 'mcdu-step');
      li.dataset.state = st.state;
      if (i === s.selected) li.dataset.selected = 'true';
      const btn = el('button', 'mcdu-step__btn');
      btn.disabled = s.running;
      btn.addEventListener('click', () => this.send({ name: 'mcdu.select', step: i }));
      const dot = el('span', 'mcdu-step__no', String(i + 1));
      const body = el('div', 'mcdu-step__body');
      const top = el('div', 'mcdu-step__top');
      top.append(el('span', 'mcdu-step__title', st.title), el('span', 'mcdu-step__page', st.page));
      body.append(top);
      // 건너뛰는 단계는 값 대신 이유만 보여 준다 (수동 단계는 키패드로 넣을 값이 필요하다)
      if (st.state !== 'skip') body.append(el('div', 'mono mcdu-step__values', st.values));
      if (st.state === 'live') {
        const live = el('div', 'mcdu-step__live');
        const bar = el('div', 'mcdu-step__bar');
        const fill = el('div', 'mcdu-step__fill');
        fill.style.width = `${Math.round(s.progress * 100)}%`;
        bar.append(fill);
        live.append(bar, el('span', 'mono mcdu-step__act', s.activity ?? ''));
        body.append(live);
      } else if (st.note) {
        body.append(el('div', 'mcdu-step__note', st.note));
      }
      btn.append(dot, body, el('span', 'mcdu-step__state', STATE_LABEL[st.state]));
      li.append(btn);
      list.append(li);
    });
    msg.textContent = s.message ?? '';
    msg.dataset.kind = s.steps.some((x) => x.state === 'error') && s.waiting ? 'error' : 'info';
  }

  private renderButtons(s: McduState | null): void {
    const b1 = this.els.b1 as HTMLButtonElement, b2 = this.els.b2 as HTMLButtonElement, b3 = this.els.b3 as HTMLButtonElement;
    const ok = !!s?.supported && s.steps.length > 0;
    if (s?.waiting) {
      b1.textContent = '계속';
      b2.textContent = '다시';
      b1.disabled = b2.disabled = false;
    } else if (s?.running) {
      b1.textContent = '입력 중…';
      b2.textContent = '이 단계만';
      b1.disabled = b2.disabled = true;
    } else {
      b1.textContent = s && s.selected > 0 ? `${s.selected + 1}단계부터 자동 입력` : '전체 자동 입력';
      b2.textContent = '이 단계만';
      b1.disabled = b2.disabled = !ok || !s?.keys;
    }
    b3.disabled = !s?.running;
  }

  private renderConn(s: McduState | null): void {
    const c = this.els.conn;
    let text = '', kind = 'muted';
    if (!s?.supported) text = '';
    else if (s.keys === 'simbridge') { text = '화면 연결됨 (SimBridge)'; kind = 'ok'; }
    else if (s.aircraft === 'fbw' && s.simbridgeServer && s.keys === 'mobiflight') text = '키패드만 · SimBridge 접속됨, 기체 화면 대기';
    else if (s.keys === 'mobiflight') text = '키패드만 (MobiFlight)';
    else if (s.wasm === 'missing') { text = 'MobiFlight WASM 모듈 없음'; kind = 'error'; }
    else if (s.wasm === 'checking') text = 'MobiFlight WASM 확인 중…';
    else text = '시뮬레이터 연결 대기';
    c.textContent = text;
    c.dataset.kind = kind;
  }

  private renderScreen(s: McduState | null): void {
    const box = this.els.screen;
    box.replaceChildren();
    if (s?.screen) { this.drawScreen(box, s.screen); return; }
    const note = el('div', 'mcdu-screen__none');
    note.append(el('span', 'mcdu-screen__none-title', '화면은 콕핏 MCDU를 보세요'));
    let why = '';
    if (!s?.supported) why = '';
    else if (s.wasm === 'missing' && !s.keys) why = 'MobiFlight WASM 모듈이 없어요. Community 폴더에 mobiflight-event-module이 있는지 확인하세요 (MobiFlight Connector → Extras에서 설치).';
    else if (s.aircraft !== 'fbw') why = '기본 A320은 MCDU 화면을 밖에서 읽을 수 없어요. 키 입력만 보냅니다. (SimBridge는 FBW 전용이라 필요 없어요)';
    else if (s.simbridgeServer) why = 'SimBridge에는 접속했는데 기체 MCDU가 아직 화면을 보내지 않아요. 콕핏에 들어간 상태인지, flyPad 설정 → SimBridge가 Enabled(또는 Auto)인지 확인하세요. 기체가 붙으면 화면에 "MCDU CONNECTED" 알림이 떠요.';
    else why = `SimBridge 프로그램에 접속할 수 없어요 (${s.simbridgeAddr ?? '127.0.0.1:8380'}). 브리지가 자동으로 켜 보는 중이에요. 1~2분 지나도 그대로면 FlyByWire Installer → SimBridge에서 Start를 누르세요 (브리지 콘솔의 [simbridge] 줄도 확인).`;
    if (why) note.append(el('span', '', why));
    box.append(note);
  }

  // FBW 화면: 제목 1줄 + 라벨/값 12줄 + 스크래치패드. 줄마다 왼쪽·가운데·오른쪽 칸을 24글자 폭에 겹쳐 놓는다
  private drawScreen(box: HTMLElement, scr: McduScreen): void {
    const line = (cells: string[], cls: string) => {
      const row = el('div', `mcdu-line ${cls}`);
      ['left', 'center', 'right'].forEach((pos, i) => {
        const cell = el('span', `mcdu-cell mcdu-cell--${pos}`);
        // 서버 값은 표시 조각으로만 나눠 textContent로 넣는다 (HTML로 해석하지 않음)
        for (const sp of mcduSpans(cells[i === 0 ? 0 : i === 1 ? 2 : 1])) {
          const t = el('span', `c-${sp.color}${sp.small ? ' s' : ''}`, sp.text);
          cell.append(t);
        }
        row.append(cell);
      });
      return row;
    };
    // FBW 순서: [왼쪽, 오른쪽, 가운데] → 제목은 가운데, 페이지 번호(1/2)는 오른쪽
    box.append(line(['', scr.page, scr.title], 'mcdu-line--title'));
    for (let i = 0; i < 12; i++) box.append(line(scr.lines[i] ?? ['', '', ''], i % 2 === 0 ? 'mcdu-line--label' : ''));
    const arrows = `${scr.arrows[1] ? '↓' : ' '}${scr.arrows[0] ? '↑' : ' '}`;
    box.append(line([scr.scratchpad, arrows, ''], 'mcdu-line--scratch'));
  }
}
