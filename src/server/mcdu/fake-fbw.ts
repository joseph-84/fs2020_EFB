import { EventEmitter } from 'node:events';
import type { McduScreen, RoutePlan } from '../../shared/protocol.js';
import type { McduLink, McduLinkEvents } from './simbridge.js';

// 모의 모드(--mock=fbw)용 가짜 FBW MCDU. 자동 입력에 쓰는 페이지만 FBW와 같은 줄 배치·표시로 흉내 낸다
// (INIT A/B, F-PLN, LAT REV, DEPARTURE, ARRIVAL, AIRWAYS, PERF TAKE OFF). 실제 계산·검증은 하지 않는다.

type Page = 'init' | 'initb' | 'rtesel' | 'fpln' | 'latrev' | 'dep' | 'arr' | 'vias' | 'awy' | 'perf' | 'other';
const C = (color: string, t: string) => `{${color}}${t}{end}`;

export class FakeFbwMcdu extends EventEmitter<McduLinkEvents> implements McduLink {
  screen: McduScreen | null = null;
  version = 0;
  readonly serverUp = true;
  readonly addr = '모의 MCDU';
  private page: Page = 'init';
  private scratch = '';
  private msg: string | null = null;
  private v: Record<string, string> = {};
  private fpln: string[] = [];
  private tmpy: string[] | null = null;
  private scroll = 0;
  private revIdx = 0;
  private sidSel = false;
  private starSel = false;
  private sel: { rwy?: string; sid?: string; trans?: string; appr?: string; star?: string; strans?: string; via?: string } = {};
  private awy: Array<[string, string]> = [];
  private pendingVia: string | null = null;

  constructor(private readonly plan: () => RoutePlan | null) {
    super();
    this.draw();
  }

  stop(): void { /* 없음 */ }

  press(key: string): boolean {
    // 실제 FBW처럼 키 처리에 150~200ms, 줄 선택 키 입력 검증에 300~400ms가 걸린다
    const lsk = /^[LR][1-6]$/.test(key);
    setTimeout(() => { this.handle(key); this.draw(); }, lsk ? 350 : 170);
    return true;
  }

  private handle(key: string): void {
    const ch: Record<string, string> = { DIV: '/', DOT: '.', SP: ' ', PLUSMINUS: '-' };
    if (key.length === 1 || ch[key]) {
      this.msg = null;
      this.scratch += ch[key] ?? key;
      return;
    }
    if (key === 'CLR') {
      if (this.msg) this.msg = null;
      else this.scratch = this.scratch.slice(0, -1);
      return;
    }
    const pages: Record<string, Page> = { INIT: 'init', FPLN: 'fpln', PERF: 'perf', DIR: 'other', PROG: 'other', DATA: 'other', RAD: 'other', FUEL: 'other', SEC: 'other', ATC: 'other', MENU: 'other', AIRPORT: 'other' };
    if (pages[key]) { this.page = pages[key]; this.scroll = 0; return; }
    if (key === 'NEXTPAGE' && this.page === 'init') { this.page = 'initb'; return; }
    if (key === 'PREVPAGE' && this.page === 'initb') { this.page = 'init'; return; }
    if (key === 'UP' || key === 'DOWN') { this.scroll = Math.max(0, this.scroll + (key === 'UP' ? 1 : -1)); return; }
    if (/^[LR][1-6]$/.test(key)) this.lsk(key[0] as 'L' | 'R', Number(key[1]));
  }

  private take(): string { const s = this.scratch; this.scratch = ''; return s; }
  private fail(m: string): void { this.msg = m; }
  private p() { return this.plan(); }

  private lsk(side: 'L' | 'R', n: number): void {
    const k = `${side}${n}`;
    const p = this.p();
    switch (this.page) {
      case 'init':
        if (k === 'R1') {
          const s = this.take();
          if (!/^[A-Z]{4}\/[A-Z]{4}$/.test(s)) return this.fail('FORMAT ERROR');
          this.v.fromTo = s; this.fpln = [s.slice(0, 4), s.slice(5)]; this.tmpy = null; this.page = 'rtesel';
        } else if (k === 'L3') this.v.flt = this.take();
        else if (k === 'L5') { const s = this.take(); if (!/^\d{1,3}$/.test(s)) return this.fail('FORMAT ERROR'); this.v.ci = s; }
        else if (k === 'L6') { const s = this.take().replace(/^FL/, ''); if (!/^\d{2,3}$/.test(s)) return this.fail('FORMAT ERROR'); this.v.crz = `FL${s}`; }
        return;
      case 'rtesel':
        if (k === 'L6') this.page = 'init';
        return;
      case 'initb':
        if (k === 'R1') {
          const s = this.take();
          if (s === '') { this.scratch = '61.0/27.5'; return; }
          if (!/^\d+(\.\d)?\/\d+(\.\d)?$/.test(s)) return this.fail('FORMAT ERROR');
          this.v.zfw = s;
        } else if (k === 'R2') { const s = this.take(); if (!/^\d+(\.\d)?$/.test(s)) return this.fail('FORMAT ERROR'); this.v.block = s; }
        return;
      case 'perf': {
        const map: Record<string, string> = { L1: 'v1', L2: 'vr', L3: 'v2', R3: 'flaps', R4: 'flex' };
        if (map[k]) this.v[map[k]] = this.take();
        return;
      }
      case 'fpln': {
        const list = this.tmpy ?? this.fpln;
        if (k === 'R6' && this.tmpy) { this.fpln = this.tmpy; this.tmpy = null; return; }
        if (k === 'L6' && this.tmpy) { this.tmpy = null; return; }
        if (k === 'L6') { this.revIdx = list.length - 1; this.page = 'latrev'; return; }
        const idx = this.scroll + n - 1;
        if (side === 'L' && n <= 5 && list[idx] && !list[idx].startsWith('-')) {
          this.revIdx = idx; this.page = 'latrev';
        }
        return;
      }
      case 'latrev': {
        const list = this.tmpy ?? this.fpln;
        const isOrigin = this.revIdx === 0, isDest = this.revIdx === list.length - 1;
        if (k === 'L1' && isOrigin) { this.page = 'dep'; this.sidSel = false; this.sel = {}; this.scroll = 0; }
        else if (k === 'R1' && isDest) { this.page = 'arr'; this.starSel = false; this.sel = {}; this.scroll = 0; }
        else if (k === 'R3' && !isDest) {
          const s = this.take();
          if (!/^[A-Z0-9]{2,5}$/.test(s)) return this.fail('NOT IN DATABASE');
          const t = [...list]; t.splice(this.revIdx + 1, 0, s); this.tmpy = t; this.page = 'fpln';
        } else if (k === 'R5' && !isDest) { this.page = 'awy'; this.awy = []; this.pendingVia = null; }
        else if (k === 'L6') this.page = 'fpln';
        return;
      }
      case 'dep': {
        const rows = this.depRows();
        if (k === 'R6' && this.sel.rwy) {
          const sidFix = p?.route.split(/\s+/)[0];
          const t = [...this.fpln]; t.splice(1, 0, ...(this.sel.sid && sidFix ? [`${sidFix}`] : []), '-F-PLN DISCONTINUITY-'); this.fpln = t; this.page = 'fpln';
          return;
        }
        if (k === 'L6') { this.page = 'fpln'; return; }
        const r = rows[n - 2 + this.scroll * 4];
        if (n < 2 || n > 5) return;
        if (side === 'L' && r) {
          if (!this.sidSel) { this.sel.rwy = r; this.sidSel = true; this.scroll = 0; }
          else { this.sel.sid = r; this.scroll = 0; }
        } else if (side === 'R' && this.sidSel && this.sel.sid) {
          const tr = this.sidTrans()[n - 2]; if (tr) this.sel.trans = tr;
        }
        return;
      }
      case 'arr': {
        if (k === 'R6' && (this.sel.appr || this.sel.star)) {
          const starFix = p?.route.split(/\s+/).at(-1);
          const t = [...this.fpln]; t.splice(t.length - 1, 0, '-F-PLN DISCONTINUITY-', ...(this.sel.star && starFix ? [starFix] : [])); this.fpln = t; this.page = 'fpln';
          return;
        }
        if (k === 'L6') { this.page = 'fpln'; return; }
        if (k === 'L2' && this.sel.appr) { this.page = 'vias'; return; }
        if (n < 3 || n > 5) return;
        const rows = this.arrRows();
        if (side === 'L') {
          const r = rows[n - 3 + this.scroll * 3]; if (!r) return;
          if (!this.starSel) { this.sel.appr = r; this.starSel = true; this.scroll = 0; }
          else { this.sel.star = r; }
        } else if (this.starSel && this.sel.star) {
          const tr = ['NO TRANS', ...this.starTrans()][n - 3]; if (tr) this.sel.strans = tr;
        }
        return;
      }
      case 'vias': {
        if (k === 'L6') { this.page = 'arr'; return; }
        const vias = ['NO VIA', ...(p?.via ? [p.via, 'XYZ'] : ['ABC'])];
        const r = vias[n - 1]; if (side === 'L' && r) { this.sel.via = r; this.page = 'arr'; }
        return;
      }
      case 'awy': {
        const row = this.awy.length + 1;
        if (k === 'R6') {
          const list = [...(this.tmpy ?? this.fpln)];
          list.splice(this.revIdx + 1, 0, ...this.awy.map((a) => a[1]));
          this.fpln = list; this.tmpy = null; this.page = 'fpln';
          return;
        }
        if (k === 'L6') { this.page = 'fpln'; return; }
        if (side === 'L' && n === row && !this.pendingVia) {
          const s = this.take(); if (!/^[A-Z]{1,2}\d{1,4}[A-Z]?$/.test(s)) { this.scratch = s; return this.fail('AWY/WPT MISMATCH'); }
          this.pendingVia = s;
        } else if (side === 'R' && n === row && this.pendingVia) {
          const s = this.take(); if (!/^[A-Z0-9]{2,5}$/.test(s)) { this.scratch = s; return this.fail('AWY/WPT MISMATCH'); }
          this.awy.push([this.pendingVia, s]); this.pendingVia = null;
        }
        return;
      }
      default:
    }
  }

  // 목록: 계획한 값 앞뒤에 다른 값을 섞어 위치 찾기·넘기기를 시험한다
  private depRows(): string[] {
    const p = this.p();
    if (!this.sidSel) return ['07', '14L', '14R', '25', '32L', p?.dep.rwy ?? '32R'].filter((x, i, a) => a.indexOf(x) === i);
    return ['NO SID', 'AAAA1A', 'BBBB2B', 'CCCC3C', ...(p?.sid ? [p.sid] : []), 'DDDD4D'];
  }
  private sidTrans(): string[] { const t = this.p()?.sidTrans; return t ? ['ZZZ', t] : []; }
  private arrRows(): string[] {
    const p = this.p();
    if (!this.starSel) return ['RNV25-Y', 'VOR07', `ILS${p?.arr.rwy ?? '07'}`, 'RNV07-Z', '25', '07'];
    return ['NO STAR', 'QQQQ1A', ...(p?.star ? [p.star] : []), 'WWWW2B'];
  }
  private starTrans(): string[] { const t = this.p()?.starTrans; return t ? ['YYY', t] : []; }

  private draw(): void {
    const L = (l = '', r = '', c = '') => [l, r, c];
    const lines: string[][] = Array.from({ length: 12 }, () => L());
    let title = '';
    let arrows = [false, false, false, false];
    const blue = (v: string | undefined, empty: string) => (v ? C('cyan', v) : C('amber', empty));
    switch (this.page) {
      case 'init':
        title = 'INIT';
        lines[0] = L(' CO RTE', 'FROM/TO  '); lines[1] = L(C('amber', '__________'), blue(this.v.fromTo, '____|____'));
        lines[2] = L('ALTN/CO RTE'); lines[3] = L(C('cyan', '----/----------'));
        lines[4] = L('FLT NBR'); lines[5] = L(blue(this.v.flt, '________'));
        lines[8] = L('COST INDEX'); lines[9] = L(blue(this.v.ci, '___'));
        lines[10] = L('CRZ FL/TEMP'); lines[11] = L(blue(this.v.crz, '_____|___'));
        arrows = [false, false, true, true];
        break;
      case 'rtesel':
        title = `${this.v.fromTo ?? ''}`; lines[1] = L('', '', 'NONE'); lines[11] = L('<RETURN');
        break;
      case 'initb':
        title = 'INIT {small}FUEL PREDICTION{end}';
        lines[0] = L('TAXI', 'ZFW/ZFWCG'); lines[1] = L(C('cyan', '0.2'), blue(this.v.zfw, '__._|__._'));
        lines[2] = L('TRIP/TIME', 'BLOCK'); lines[3] = L('---.-/----', blue(this.v.block, '__._'));
        arrows = [false, false, true, true];
        break;
      case 'perf':
        title = '{green}TAKE OFF{end}';
        lines[0] = L('V1', 'RWY'); lines[1] = L(blue(this.v.v1, '___'), C('green', 'RWY'));
        lines[2] = L('VR'); lines[3] = L(blue(this.v.vr, '___'));
        lines[4] = L('V2', 'FLAPS/THS'); lines[5] = L(blue(this.v.v2, '___'), blue(this.v.flaps, '[]/[   ]'));
        lines[6] = L('TRANS ALT', 'FLEX TO TEMP'); lines[7] = L(C('cyan', '{small}5000{end}'), blue(this.v.flex, '[  ]°'));
        lines[8] = L('THR RED/ACC'); lines[9] = L(C('cyan', '{small}1500/1500{end}'));
        break;
      case 'fpln': {
        const list = this.tmpy ?? this.fpln;
        title = this.tmpy ? '{yellow}TMPY{end}' : '';
        for (let i = 0; i < 5; i++) {
          const w = list[this.scroll + i];
          if (!w) continue;
          lines[i * 2] = L(i === 0 ? ' FROM' : '');
          lines[i * 2 + 1] = L(w.startsWith('-') ? `{white}${w}{end}` : C(this.tmpy ? 'yellow' : 'green', w));
        }
        lines[10] = L(' DEST'); lines[11] = this.tmpy ? L('{amber}{ERASE{end}', '{amber}INSERT*{end}') : L(C('green', list.at(-1) ?? ''));
        arrows = [this.scroll + 5 < list.length, this.scroll > 0, false, false];
        break;
      }
      case 'latrev': {
        const list = this.tmpy ?? this.fpln;
        const isOrigin = this.revIdx === 0, isDest = this.revIdx === list.length - 1;
        title = `LAT REV {small}FROM{end} {green}${list[this.revIdx]}{end}`;
        lines[1] = L(isOrigin ? '<DEPARTURE' : '', isDest ? 'ARRIVAL>' : 'FIX INFO>');
        if (!isDest) { lines[4] = L('', 'NEXT WPT '); lines[5] = L('', C('amber', '[      ]')); lines[9] = L('', 'AIRWAYS>'); }
        lines[11] = L('<RETURN');
        break;
      }
      case 'dep': {
        title = `DEPARTURES {small}FROM{end} {green}${this.fpln[0]}{end}`;
        lines[0] = L(' RWY', 'TRANS ', '   SID');
        lines[1] = L(C('cyan', this.sel.rwy ?? '---'), C('cyan', this.sel.trans ?? '------'), C('cyan', this.sel.sid ?? '------'));
        lines[2] = this.sidSel ? L('SIDS', 'TRANS', 'AVAILABLE ') : L('', '', 'AVAILABLE RUNWAYS ');
        const rows = this.depRows().slice(this.scroll * 4, this.scroll * 4 + 4);
        rows.forEach((r, i) => { lines[3 + i * 2] = L(C('cyan', `{${r}${this.sidSel ? '' : '{sp}{sp}{sp}3200{small}M{end}'}`)); });
        if (this.sidSel && this.sel.sid) this.sidTrans().forEach((t, i) => { if (lines[3 + i * 2]) lines[3 + i * 2][1] = C('cyan', `${t}}`); });
        lines[11] = this.sel.rwy ? L('{amber}{ERASE{end}', '{amber}INSERT*{end}') : L('{RETURN');
        arrows = [this.depRows().length > (this.scroll + 1) * 4, this.scroll > 0, false, false];
        break;
      }
      case 'arr': {
        title = `ARRIVAL {small}TO{end} {green}${this.fpln.at(-1)}{end}`;
        lines[0] = L(' APPR', 'STAR ', ' VIA');
        lines[1] = L(C('cyan', `${(this.sel.appr ?? '------').padEnd(10)}${this.sel.via ?? '------'}`), C('cyan', this.sel.star ?? '------'));
        lines[2] = L(this.sel.appr ? ' APPR' : '', 'TRANS '); lines[3] = L(this.sel.appr ? '<VIAS' : '', C('cyan', this.sel.strans ?? '------'));
        lines[4] = L(`{big}${this.starSel ? 'STARS' : 'APPR '}{end}  AVAILABLE`, this.starSel ? '{big}TRANS{end}' : '');
        const rows = this.arrRows().slice(this.scroll * 3, this.scroll * 3 + 3);
        rows.forEach((r, i) => { lines[5 + i * 2] = L(C('cyan', `{${r}`)); });
        if (this.starSel && this.sel.star) ['NO TRANS', ...this.starTrans()].forEach((t, i) => { if (lines[5 + i * 2]) lines[5 + i * 2][1] = C('cyan', `${t}}`); });
        lines[11] = this.sel.appr || this.sel.star ? L('{amber}{ERASE{end}', '{amber}INSERT*{end}') : L('<RETURN');
        arrows = [this.arrRows().length > (this.scroll + 1) * 3, this.scroll > 0, false, false];
        break;
      }
      case 'vias': {
        title = 'APPROACH VIAS ';
        const p = this.p();
        ['NO VIA', ...(p?.via ? [p.via, 'XYZ'] : ['ABC'])].forEach((v, i) => { lines[i * 2 + 1] = L(C('cyan', `{${v}`)); });
        lines[11] = L('<RETURN');
        break;
      }
      case 'awy': {
        const list = this.tmpy ?? this.fpln;
        title = `AIRWAYS {small}FROM{end} {green}${list[this.revIdx]}{end}`;
        this.awy.forEach(([v, t], i) => { lines[i * 2] = L(' VIA', 'TO '); lines[i * 2 + 1] = L(C('cyan', v), C('cyan', t)); });
        const i = this.awy.length;
        if (i < 5) {
          lines[i * 2] = L(' VIA', this.pendingVia ? 'TO ' : '');
          lines[i * 2 + 1] = this.pendingVia ? L(C('cyan', this.pendingVia), C('amber', '[   ]')) : L(C('amber', '[   ]'));
        }
        lines[11] = L('<RETURN', this.awy.length ? '{amber}INSERT*{end}' : '');
        break;
      }
      default:
        title = 'MCDU MENU';
    }
    this.screen = {
      title, page: '', lines, arrows,
      scratchpad: this.msg ? `{white}${this.msg}{end}` : `{white}${this.scratch}{end}`
    };
    this.version++;
    this.emit('change');
  }
}
