import type { FlightData, RouteInfo, RoutePlan, RouteProgress, RouteRequest } from '../shared/protocol';

const SIMBRIEF_KEY = 'efb.simbrief';
const ETA_MIN_GS = 50; // 이보다 느리면(지상) ETA를 표시하지 않는다

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function setText(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

const pad2 = (n: number) => String(Math.floor(n)).padStart(2, '0');
export const fmtZulu = (sec: number) => `${pad2((sec / 3600) % 24)}:${pad2((sec / 60) % 60)}Z`;
export const fmtEte = (sec: number) => `${pad2(sec / 3600)}:${pad2((sec / 60) % 60)}`;
export const fmtAlt = (ft: number | null) => (ft === null ? '—' : ft >= 18000 ? `FL${Math.round(ft / 100)}` : String(ft));

// 각 지점까지 남은 거리 (NM). 진행 정보가 없으면 출발지부터 누적 거리
export function remaining(plan: RoutePlan, progress: RouteProgress | null): Array<number | null> {
  const out: Array<number | null> = [];
  if (!progress) {
    let acc = 0;
    for (const f of plan.fixes) out.push((acc += f.dist));
    return out;
  }
  let acc = progress.distNext;
  plan.fixes.forEach((f, i) => {
    if (i < progress.next) out.push(null);
    else {
      if (i > progress.next) acc += f.dist;
      out.push(acc);
    }
  });
  return out;
}

export function etaSec(distNm: number, flight: FlightData | null): number | null {
  if (!flight || flight.gs < ETA_MIN_GS) return null;
  return flight.zuluSec + (distNm / flight.gs) * 3600;
}

interface RowEls { tr: HTMLTableRowElement; ident: HTMLElement; tag: HTMLElement; dist: HTMLElement; eta: HTMLElement }

export class RouteView {
  private info: RouteInfo = { plan: null, navdata: null };
  private rows: RowEls[] = [];
  private lastNext = -1;
  private status!: HTMLElement;
  private input!: HTMLInputElement;
  private loadBtn!: HTMLButtonElement;
  private summary!: HTMLElement;
  private tbody!: HTMLTableSectionElement;
  private tableNote!: HTMLElement;
  private tableBox!: HTMLElement;

  constructor(private readonly root: HTMLElement) {
    this.build();
  }

  setInfo(info: RouteInfo): void {
    this.info = info;
    this.renderSummary();
    this.buildRows();
    this.renderStatus();
  }

  update(flight: FlightData | null, progress: RouteProgress | null): void {
    const plan = this.info.plan;
    if (!plan) return;
    const rem = remaining(plan, progress);
    plan.fixes.forEach((_, i) => {
      const r = this.rows[i];
      const passed = progress !== null && i < progress.next;
      const next = progress !== null && i === progress.next;
      const state = passed ? 'passed' : next ? 'next' : 'todo';
      if (r.tr.dataset.state !== state) {
        r.tr.dataset.state = state;
        setText(r.tag, passed ? 'PASSED' : next ? 'NEXT' : '');
      }
      const d = rem[i];
      setText(r.dist, d === null ? '—' : String(Math.round(d)));
      const eta = d === null ? null : etaSec(d, flight);
      setText(r.eta, eta === null ? '—' : fmtZulu(eta));
    });
    setText(this.tableNote, progress ? '현재 위치 기준 자동 갱신' : '거리: 출발지부터 누적');
    // 다음 지점이 바뀌면 그 줄이 보이도록 스크롤 (통과한 줄은 위로 2줄만 남긴다)
    if (progress && progress.next !== this.lastNext) {
      this.lastNext = progress.next;
      const target = this.rows[Math.max(0, progress.next - 2)]?.tr;
      if (target) this.tableBox.scrollTop = target.offsetTop - (this.tbody.rows[0]?.offsetTop ?? 0);
    }
  }

  private build(): void {
    const left = el('div', 'route-left');

    // SimBrief / 직접 입력
    const sb = el('div', 'panel route-load');
    sb.append(el('span', 'panel__label', 'SIMBRIEF'));
    const label = el('label', 'route-load__label', 'SimBrief 사용자명 또는 Pilot ID');
    label.htmlFor = 'sbid';
    this.input = el('input', 'mono route-input');
    this.input.id = 'sbid';
    this.input.autocomplete = 'off';
    this.input.spellcheck = false;
    try { this.input.value = localStorage.getItem(SIMBRIEF_KEY) ?? ''; } catch { /* 무시 */ }
    this.loadBtn = el('button', 'route-btn route-btn--primary', 'OFP 불러오기');
    this.loadBtn.addEventListener('click', () => {
      const id = this.input.value.trim();
      if (!id) return this.showError('SimBrief 사용자명을 입력하세요');
      try { localStorage.setItem(SIMBRIEF_KEY, id); } catch { /* 무시 */ }
      void this.load({ simbrief: id });
    });
    const row = el('div', 'route-load__row');
    row.append(this.input, this.loadBtn);

    const manual = el('div', 'route-load__row route-load__row--manual');
    const dep = el('input', 'mono route-input route-input--icao');
    const arr = el('input', 'mono route-input route-input--icao');
    dep.placeholder = '출발';
    arr.placeholder = '도착';
    dep.setAttribute('aria-label', '출발 공항 ICAO');
    arr.setAttribute('aria-label', '도착 공항 ICAO');
    for (const i of [dep, arr]) { i.maxLength = 4; i.autocomplete = 'off'; i.spellcheck = false; }
    const calc = el('button', 'route-btn', '직접 계산');
    calc.addEventListener('click', () => {
      if (!dep.value.trim() || !arr.value.trim()) return this.showError('출발·도착 ICAO를 입력하세요');
      void this.load({ dep: dep.value, arr: arr.value });
    });
    manual.append(el('span', 'route-load__or', 'SimBrief 없이'), dep, arr, calc);

    this.status = el('span', 'route-load__status');
    sb.append(label, row, manual, this.status);

    this.summary = el('div', 'panel route-summary');
    left.append(sb, this.summary);

    // 비행 계획 표
    const right = el('div', 'panel route-plan');
    const head = el('div', 'route-plan__head');
    this.tableNote = el('span', 'panel__hint', '');
    const clear = el('button', 'cl-link', '경로 지우기');
    clear.addEventListener('click', () => void this.clear());
    const headRight = el('div', 'route-plan__actions');
    headRight.append(this.tableNote, clear);
    head.append(el('span', 'panel__label', 'FLIGHT PLAN'), headRight);
    this.tableBox = el('div', 'route-table-box');
    const table = el('table', 'mono route-table');
    const thead = el('thead');
    const tr = el('tr');
    for (const [h, cls] of [['IDENT', ''], ['VIA', ''], ['ALT', 'num'], ['DIST', 'num'], ['ETA', 'num']]) tr.append(el('th', cls || undefined, h));
    thead.append(tr);
    this.tbody = el('tbody');
    table.append(thead, this.tbody);
    this.tableBox.append(table);
    right.append(head, this.tableBox);

    this.root.replaceChildren(left, right);
    this.renderSummary();
    this.buildRows();
    this.renderStatus();
  }

  private async load(req: RouteRequest): Promise<void> {
    this.loadBtn.disabled = true;
    setText(this.status, '경로 계산 중…');
    this.status.dataset.error = 'false';
    try {
      const res = await fetch('/api/route', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req) });
      const body = (await res.json()) as RouteInfo | { error: string };
      if ('error' in body) throw new Error(body.error);
      this.setInfo(body);
    } catch (e) {
      this.showError((e as Error).message);
    } finally {
      this.loadBtn.disabled = false;
    }
  }

  private async clear(): Promise<void> {
    try {
      const res = await fetch('/api/route', { method: 'DELETE' });
      this.setInfo((await res.json()) as RouteInfo);
    } catch (e) {
      this.showError((e as Error).message);
    }
  }

  private showError(msg: string): void {
    setText(this.status, msg);
    this.status.dataset.error = 'true';
  }

  private renderStatus(): void {
    const { plan, navdata } = this.info;
    this.status.dataset.error = String(!navdata);
    if (!navdata) setText(this.status, 'FS2020 항법 데이터(Little Navmap DB)를 찾지 못했습니다. TESTING.md 12장 참고');
    else if (plan) setText(this.status, `마지막 불러오기 ${fmtZulu(utcSec(new Date(plan.loadedAt)))} · ${plan.source === 'simbrief' ? 'SimBrief' : '직접 입력'} · ID는 기기에 저장`);
    else setText(this.status, `FS2020 항법 데이터 준비됨${navdata.loadedAt ? ` (${navdata.loadedAt.slice(0, 10)} 로드)` : ''}`);
  }

  private renderSummary(): void {
    const p = this.info.plan;
    const s = this.summary;
    s.replaceChildren();
    if (!p) {
      s.append(el('span', 'panel__label', 'ROUTE'), el('span', 'route-empty', 'SimBrief OFP를 불러오거나 출발·도착 공항을 입력하세요.'));
      return;
    }
    const title = el('div', 'route-title');
    title.append(el('span', 'mono route-title__icao', `${p.dep.icao} → ${p.arr.icao}`), el('span', 'route-title__names', `${p.dep.name} → ${p.arr.name} · ${p.distance} NM`));
    const grid = el('div', 'route-grid');
    const small = el('div', 'route-grid route-grid--3');
    const cell = (label: string, value: string, note?: string, into = grid) => {
      const c = el('div', 'route-cell');
      c.append(el('span', 'route-cell__label', label), el('span', 'mono route-cell__value', value));
      if (note) c.append(el('span', 'route-cell__note', note));
      into.append(c);
    };
    cell('DEP RWY / SID', `${p.dep.rwy ?? '—'} ${p.sid ?? ''}${p.sidTrans ? '.' + p.sidTrans : ''}`.trim());
    cell('ARR RWY / STAR', `${p.arr.rwy ?? '—'} ${p.star ?? ''}${p.starTrans ? '.' + p.starTrans : ''}`.trim());
    cell('APPR', p.appr ? `${p.appr.label}${p.via ? ' VIA ' + p.via : ''}` : '—', p.appr?.ilsFreq ? `${p.appr.ils} ${p.appr.ilsFreq}` : undefined);
    cell('CRZ ALT', fmtAlt(p.crzAlt), p.crzNote);
    cell('ALTN', p.altn ?? '—', undefined, small);
    cell('CI', p.costIndex === null ? '—' : String(p.costIndex), undefined, small);
    cell('BLOCK FUEL', p.blockFuel ? `${Math.round(p.blockFuel.value)} ${p.blockFuel.unit}` : '—', undefined, small);

    const routeBox = el('div', 'route-string');
    routeBox.append(el('span', 'route-cell__label', 'ROUTE (FS2020 항법 데이터)'), el('div', 'mono route-string__text', [p.sid, p.route, p.star].filter(Boolean).join(' ')));
    const notes = el('div', 'route-notes');
    notes.append(el('span', undefined, `활주로: ${p.rwyNote}`));
    for (const w of p.warnings) notes.append(el('span', 'route-warn', w));
    s.append(title, grid, small, routeBox, notes);
  }

  private buildRows(): void {
    this.rows = [];
    this.lastNext = -1;
    this.tbody.replaceChildren();
    const p = this.info.plan;
    if (!p) return;
    for (const f of p.fixes) {
      const tr = el('tr');
      const identTd = el('td');
      const wrap = el('div', 'route-ident');
      const ident = el('span', 'route-ident__name', f.ident);
      const tag = el('span', 'route-ident__tag');
      wrap.append(ident, tag);
      identTd.append(wrap);
      const dist = el('td', 'num', '—');
      const eta = el('td', 'num', '—');
      tr.append(identTd, el('td', undefined, f.via || '—'), el('td', 'num', f.alt || '—'), dist, eta);
      this.tbody.append(tr);
      this.rows.push({ tr, ident, tag, dist, eta });
    }
    this.update(null, null);
  }
}

const utcSec = (d: Date) => d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds();
