// 체크리스트 줄의 ? 를 누르면 뜨는 위치 안내 창.
// 왼쪽: 어느 패널인지(전체 지도), 오른쪽: 그 패널 안에서 어느 스위치인지(세부 그림).
import { A320_LOC, C172_LOC, MAPS, PANELS, SPOTS, type Diagram, type Part, type Spot } from './locator-data';
import { photoFor, SHOTS, type Rect, type Ring, type View } from './locator-photos';
import type { Ac } from './checklists';

export interface LocEntry { name: string; want: string; spot: Spot }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// 줄 이름으로 위치 찾기 (A320 세트만)
export function spotFor(setId: string, name: string, ac: Ac): Spot | null {
  if (setId.startsWith('c172')) return SPOTS[C172_LOC[name]] ?? null;
  if (!setId.startsWith('a320')) return null;
  const v = A320_LOC[name];
  if (!v) return null;
  const id = typeof v === 'string' ? v : v[ac];
  return SPOTS[id] ?? null;
}

function lines(svgText: string[], x: number, y: number, text: string, size: number, fill: string, anchor = 'middle', lh = 1.2): void {
  const ls = text.split('\n');
  const y0 = y - ((ls.length - 1) * size * lh) / 2;
  ls.forEach((l, i) => {
    svgText.push(`<text x="${x}" y="${(y0 + i * size * lh).toFixed(1)}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" dominant-baseline="middle">${esc(l)}</text>`);
  });
}

// 글자 폭 어림 (한글 1em, 그 밖 0.62em) → 칸에 들어가는 글자 크기
function fit(text: string, w: number, size: number): number {
  const em = Math.max(...text.split('\n').map((l) => [...l].reduce((n, c) => n + (/[\u3131-\uD79D]/.test(c) ? 1 : 0.62), 0)), 1);
  return Math.max(8, Math.min(size, (w - 8) / em));
}

function drawPart(out: string[], p: Part, small: boolean): void {
  const [, kind, x, y, w, h, label = '', sub = ''] = p;
  const cx = x + w / 2, cy = y + h / 2;
  const fs = small ? 11 : 13;
  switch (kind) {
    case 'box':
      out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#1B212C" stroke="#3A4352"/>`);
      lines(out, cx, cy - (sub ? 8 : 0), label, fs, '#C9CFDA');
      if (sub) lines(out, cx, cy + 12, sub, fs - 2, '#97A0B0');
      break;
    case 'screen':
      out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="#05070A" stroke="#3A4352"/>`);
      if (label) lines(out, cx, cy, label, fs - 1, small ? '#C9CFDA' : '#7FD9A0');
      break;
    case 'tab':
      out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="#1B212C" stroke="#3A4352"/>`);
      lines(out, cx, cy, label, fit(label, w, Math.min(fs, h - 10)), '#E7EAF0');
      break;
    case 'btn':
      out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="#10141B" stroke="#5D6778"/>`);
      lines(out, cx, cy, label, fit(label, w, 12), '#E7EAF0');
      if (sub) lines(out, cx, y + h + 14, sub, 11, '#97A0B0');
      break;
    case 'knob': {
      const r = Math.min(w, h) / 2;
      out.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="#10141B" stroke="#5D6778"/>`);
      out.push(`<line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - r + 6}" stroke="#E7EAF0" stroke-width="4" stroke-linecap="round"/>`);
      lines(out, cx, y - 12, label, 12, '#C9CFDA');
      if (sub) lines(out, cx, y + h + 14, sub, 11, '#97A0B0');
      break;
    }
    case 'sw': {
      const sw = Math.min(22, w);
      out.push(`<rect x="${cx - sw / 2}" y="${y}" width="${sw}" height="${h}" rx="${sw / 2}" fill="#10141B" stroke="#5D6778"/>`);
      out.push(`<circle cx="${cx}" cy="${y + 12}" r="8" fill="#E7EAF0"/>`);
      lines(out, cx, y - 14, label, 11, '#C9CFDA');
      if (sub) {
        const n = sub.split('\n').length;
        lines(out, cx, y + h + 10 + (n - 1) * 6.6, sub, 11, '#97A0B0');
      }
      break;
    }
    case 'lever':
      out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="#10141B" stroke="#5D6778"/>`);
      out.push(`<rect x="${x - 4}" y="${y + 10}" width="${w + 8}" height="14" rx="4" fill="#3A4352"/>`);
      lines(out, cx, y + h + 14, label, 12, '#C9CFDA');
      if (sub) lines(out, cx, y + h + 30, sub, 11, '#97A0B0');
      break;
    case 'text':
      lines(out, x, y, label, 12, '#97A0B0');
      break;
  }
}

// 강조 테두리: 부품 + 위아래 글자까지 감싼다. 떨어져 있는 부품은 테두리를 따로 그린다.
type Box = [number, number, number, number];
function partBox(p: Part): Box {
  const [, kind, x, y, w, h, , sub] = p;
  const top = kind === 'knob' || kind === 'sw' ? y - 24 : y;
  const subLines = sub ? sub.split('\n').length : 0;
  const bottom = y + h + (kind === 'lever' ? 18 + (sub ? 16 : 0) : subLines ? 8 + subLines * 13 : 0);
  return [x, top, x + w, bottom];
}
function boxes(parts: Part[], ids: string[]): Box[] {
  const list = parts.filter((p) => ids.includes(p[0])).map(partBox);
  // 가로세로 40 이내로 붙어 있으면 한 테두리로 묶는다
  const near = (a: Box, b: Box) => a[0] - 40 <= b[2] && b[0] - 40 <= a[2] && a[1] - 40 <= b[3] && b[1] - 40 <= a[3];
  const out: Box[] = [];
  for (const b of list) {
    let cur: Box = [...b];
    for (let i = out.length - 1; i >= 0; i--) {
      if (near(out[i], cur)) {
        const o = out.splice(i, 1)[0];
        cur = [Math.min(o[0], cur[0]), Math.min(o[1], cur[1]), Math.max(o[2], cur[2]), Math.max(o[3], cur[3])];
      }
    }
    out.push(cur);
  }
  const pad = 8;
  return out.map(([x0, y0, x1, y1]) => [x0 - pad, y0 - pad, x1 - x0 + pad * 2, y1 - y0 + pad * 2]);
}

function svg(d: Diagram, w: number, h: number, hl: string[], hl2: string[], label: string, small: boolean): string {
  const out: string[] = [];
  out.push(`<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}" preserveAspectRatio="xMidYMid meet">`);
  for (const p of d.parts) drawPart(out, p, small);
  if (d.caption) lines(out, w / 2, h - 10, d.caption, 12, '#97A0B0');
  const b2 = hl2.length ? boxes(d.parts, hl2) : [];
  for (const b of b2) out.push(`<rect class="loc-hl loc-hl--2" x="${b[0]}" y="${b[1]}" width="${b[2]}" height="${b[3]}" rx="8"/>`);
  const b1 = boxes(d.parts, hl);
  for (const b of b1) out.push(`<rect class="loc-hl" x="${b[0]}" y="${b[1]}" width="${b[2]}" height="${b[3]}" rx="8"/>`);
  if (b1.length && b2.length) {
    // 1 → 2 순서 번호
    const num = (b: Box, n: number, cls: string) => `<circle cx="${b[0] + b[2]}" cy="${b[1]}" r="12" class="${cls}"/><text x="${b[0] + b[2]}" y="${b[1]}" class="loc-num__t" text-anchor="middle" dominant-baseline="middle">${n}</text>`;
    out.push(num(b1[0], 1, 'loc-num'), num(b2[0], 2, 'loc-num loc-num--2'));
  }
  out.push('</svg>');
  return out.join('');
}

// 지도에서 칠할 칸: 강조한 부품의 칸(없으면 패널 기본 칸)
function mapAreas(spot: Spot): string[] {
  const panel = PANELS[spot.p];
  const parts = [...panel.parts, ...(spot.extra ?? [])];
  const areas = new Set<string>();
  for (const id of spot.on) {
    const p = parts.find((x) => x[0] === id);
    areas.add(p?.[8] ?? panel.area);
  }
  return [...areas];
}

// --- FS2020 화면 버전 (locator-photos.ts에 있는 위치만) ---
const shotUrl = (file: string) => `shots/${file}`;

// 너무 납작한 확대 부분은 위아래로 넓혀 보기 좋게 (화면 밖으로는 안 나감)
function roomy([x, y, w, h]: Rect, iw: number, ih: number): Rect {
  const minH = Math.min(ih, Math.round(w * 0.38));
  if (h >= minH) return [x, y, w, h];
  const ny = Math.max(0, Math.min(ih - minH, Math.round(y + h / 2 - minH / 2)));
  return [x, ny, w, minH];
}

function ellipse([cx, cy, w, h]: Ring, cls: string): string {
  return `<ellipse class="${cls}" cx="${cx}" cy="${cy}" rx="${w / 2 + 6}" ry="${h / 2 + 6}" vector-effect="non-scaling-stroke"/>`;
}

function renderPhoto(view: View, r: Ring[], r2: Ring[], name: string): { map: string; detail: string; title: string } {
  const O = SHOTS[view.ov], Z = SHOTS[view.zi];
  const [bx, by, bw, bh] = view.box;
  const map = `<svg viewBox="0 0 ${O.w} ${O.h}" role="img" aria-label="${esc(`${O.title} · ${name}`)}" preserveAspectRatio="xMidYMid meet">`
    + `<image href="${shotUrl(O.file)}" x="0" y="0" width="${O.w}" height="${O.h}"/>`
    + `<path d="M0 0H${O.w}V${O.h}H0Z M${bx} ${by}v${bh}h${bw}v${-bh}Z" fill="rgba(5,7,10,0.5)" fill-rule="evenodd"/>`
    + `<rect class="loc-hl" x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="${Math.round(Math.min(bw, bh) * 0.04)}" vector-effect="non-scaling-stroke"/>`
    + '</svg>';
  const [zx, zy, zw, zh] = roomy(view.zoom, Z.w, Z.h);
  const out: string[] = [];
  out.push(`<svg viewBox="${zx} ${zy} ${zw} ${zh}" role="img" aria-label="${esc(`${Z.title} 확대 · ${name}`)}" preserveAspectRatio="xMidYMid meet">`);
  out.push(`<image href="${shotUrl(Z.file)}" x="0" y="0" width="${Z.w}" height="${Z.h}"/>`);
  for (const g of r2) out.push(ellipse(g, 'loc-hl loc-hl--2'));
  for (const g of r) out.push(ellipse(g, 'loc-hl'));
  if (r.length && r2.length) {
    // 1 → 2 순서 번호 (화면 크기에 맞춘 크기)
    const rad = Math.max(zw, zh) * 0.022;
    const num = ([cx, cy, w, h]: Ring, n: number, cls: string) => {
      const x = cx + w / 2 + 2, y = cy - h / 2 - 2;
      return `<circle cx="${x}" cy="${y}" r="${rad}" class="${cls}"/><text x="${x}" y="${y}" class="loc-num__t" style="font-size:${(rad * 1.3).toFixed(1)}px" text-anchor="middle" dominant-baseline="middle">${n}</text>`;
    };
    out.push(num(r[0], 1, 'loc-num'), num(r2[0], 2, 'loc-num loc-num--2'));
  }
  out.push('</svg>');
  return { map, detail: out.join(''), title: Z.title };
}

export function renderSpot(spot: Spot, name = ''): { map: string; detail: string; title: string; photo: boolean } {
  const ph = photoFor(spot.id);
  const panel = PANELS[spot.p];
  if (ph) {
    const r = renderPhoto(ph.view, ph.spot.r, ph.spot.r2 ?? [], name);
    // flyPad는 화면 이름(Ground › Fuel 등), 조종석은 패널 이름
    return { ...r, title: ph.view.zi.startsWith('fp') ? r.title : panel.title, photo: true };
  }
  const m = MAPS[panel.map];
  const detail: Diagram = { title: panel.title, parts: [...panel.parts, ...(spot.extra ?? [])], caption: panel.caption };
  return {
    map: svg(m, 340, 440, mapAreas(spot), [], `${m.title} 전체`, true),
    detail: svg(detail, 600, 360, spot.on, spot.on2 ?? [], `${panel.title} 세부`, false),
    title: panel.title,
    photo: false
  };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// 떠 있는 창 (한 개만 만들어 다시 쓴다)
export class Locator {
  private root: HTMLDivElement;
  private entries: LocEntry[] = [];
  private idx = 0;
  private lastFocus: HTMLElement | null = null;

  constructor() {
    this.root = el('div', 'loc');
    this.root.hidden = true;
    this.root.addEventListener('click', (e) => { if (e.target === this.root) this.close(); });
    document.addEventListener('keydown', (e) => {
      if (this.root.hidden) return;
      if (e.key === 'Escape') this.close();
      else if (e.key === 'ArrowLeft') this.step(-1);
      else if (e.key === 'ArrowRight') this.step(1);
    });
    document.body.append(this.root);
  }

  open(entries: LocEntry[], idx: number): void {
    if (entries.length === 0) return;
    this.lastFocus = document.activeElement as HTMLElement | null;
    this.entries = entries;
    this.idx = Math.max(0, Math.min(idx, entries.length - 1));
    this.root.hidden = false;
    this.render();
    this.root.querySelector<HTMLButtonElement>('.loc__close')?.focus();
  }

  close(): void {
    this.root.hidden = true;
    this.root.replaceChildren();
    this.lastFocus?.focus?.();
  }

  get isOpen(): boolean { return !this.root.hidden; }

  private step(d: number): void {
    const n = this.entries.length;
    this.idx = (this.idx + d + n) % n;
    this.render();
  }

  private render(): void {
    const e = this.entries[this.idx];
    const { map, detail, title, photo } = renderSpot(e.spot, e.name);
    const dlg = el('div', 'loc__dlg');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', `${e.name} 위치`);

    const head = el('div', 'loc__head');
    const titles = el('div', 'loc__titles');
    const t = el('span', 'loc__title', e.name);
    t.append(el('span', 'mono loc__want', ` → ${e.want}`));
    titles.append(t, el('span', 'loc__where', e.spot.where));
    const close = el('button', 'loc__close', '✕');
    close.setAttribute('aria-label', '닫기');
    close.addEventListener('click', () => this.close());
    head.append(titles, el('span', 'mono loc__count', `${this.idx + 1} / ${this.entries.length}`), close);

    const body = el('div', 'loc__body');
    const m = el('figure', `loc__fig loc__fig--map${photo ? ' loc__fig--photo' : ''}`);
    m.append(el('figcaption', 'loc__cap', photo ? '① 어느 패널 · FS2020 화면' : '① 어느 패널'));
    m.insertAdjacentHTML('beforeend', map);
    const d = el('figure', `loc__fig loc__fig--detail${photo ? ' loc__fig--photo' : ''}`);
    d.append(el('figcaption', 'loc__cap', `② 그 안에서 · ${title}`));
    d.insertAdjacentHTML('beforeend', detail);
    body.append(m, d);

    const foot = el('div', 'loc__foot');
    const prev = el('button', 'cl-btn', '◀ 이전 줄');
    prev.addEventListener('click', () => this.step(-1));
    const next = el('button', 'cl-btn', '다음 줄 ▶');
    next.addEventListener('click', () => this.step(1));
    foot.append(el('span', 'loc__how', e.spot.how), prev, next);

    dlg.append(head, body, foot);
    this.root.replaceChildren(dlg);
  }
}
