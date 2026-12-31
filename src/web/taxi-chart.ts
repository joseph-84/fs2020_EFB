import type { AtcState, FlightData, TaxiMap } from '../shared/protocol';

// 공항 유도로 지도. ATC 탭(가로)과 MAP 탭(세로)이 함께 쓴다.
// 이착륙 활주로 방향에 맞춰 돌려 그리고, 배경은 한 번만 그린 뒤 변환만 바꾼다 (저사양 태블릿)

const NS = 'http://www.w3.org/2000/svg';
type XY = [number, number];
type Taxi = NonNullable<AtcState['taxi']>;
export interface TaxiPad { l: number; t: number; r: number; b: number }

const cache = new Map<string, Promise<TaxiMap | null>>();
function load(icao: string): Promise<TaxiMap | null> {
  let p = cache.get(icao);
  if (!p) {
    p = fetch(`/api/map/taxi?icao=${encodeURIComponent(icao)}`).then((r) => (r.ok ? (r.json() as Promise<TaxiMap>) : null)).catch(() => null);
    cache.set(icao, p);
    void p.then((v) => { if (!v) cache.delete(icao); });
  }
  return p;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

export const taxiKey = (t: Taxi | null) => (t ? `${t.route.icao}|${t.route.kind}|${t.route.to}|${t.route.dist}` : '');

export class TaxiChart {
  readonly root = svg('svg', { class: 'taxi-chart', role: 'img' });
  onUserMove: (() => void) | null = null;
  along = 0;                         // 경로에서 지금까지 온 거리 (m)

  private readonly base = svg('g');
  private readonly ways = svg('path', { class: 'taxi-way' });
  private readonly strips = svg('g');
  private readonly done = svg('path', { class: 'taxi-route taxi-route--done' });
  private readonly todo = svg('path', { class: 'taxi-route' });
  private readonly tags = svg('g');
  private readonly plane = svg('path', { class: 'taxi-plane', d: 'M0 -17 L12 15 L0 8 L-12 15 Z' });
  private marks: Array<{ e: SVGGElement; at: XY; dx: number; dy: number }> = [];

  private taxi: Taxi | null = null;
  private map: TaxiMap | null = null;
  private o: XY = [0, 0];            // 원점 (위도, 경도)
  private k = 1;
  private rot = 0;
  private pts: XY[] = [];
  private pos: { xy: XY; hdg: number } | null = null;
  private w = 0;
  private h = 0;
  private s = 0.3;
  private t: XY = [0, 0];
  private mode: 'fit' | 'follow' | 'free' = 'fit';

  constructor(private readonly dir: 'h' | 'v', private readonly pad: TaxiPad) {
    this.base.append(this.ways, this.strips, this.done, this.todo);
    this.root.append(this.base, this.tags, this.plane);
    new ResizeObserver(() => this.resize()).observe(this.root);
    if (dir === 'v') this.drag();
  }

  setTaxi(t: Taxi | null): void {
    const fresh = taxiKey(t) !== taxiKey(this.taxi);
    const crossed = t?.crossed !== this.taxi?.crossed;
    this.taxi = t;
    if (!t) return;
    if (fresh) {
      this.mode = 'fit';
      this.root.setAttribute('aria-label', `${t.route.icao} 유도로 지도. ${t.route.from ?? '지금 위치'}에서 ${t.route.to}까지`);
      this.o = t.route.pts[0];
      this.k = Math.cos((this.o[0] * Math.PI) / 180);
      this.map = null;
      this.pts = t.route.pts.map((p) => this.xy(p));
      const key = taxiKey(t);
      void load(t.route.icao).then((m) => { if (m && taxiKey(this.taxi) === key) { this.map = m; this.build(); } });
      this.build();
    } else if (crossed) this.buildTags();
    if (crossed || fresh) this.view();
  }

  setFlight(d: FlightData | null): void {
    this.plane.style.display = d ? '' : 'none';
    if (!d || !this.taxi) return;
    this.pos = { xy: this.xy([d.lat, d.lon]), hdg: d.hdg + (d.trkTrue - d.trk) };
    this.split();
    if (this.mode === 'follow') this.view(); else this.placePlane();
  }

  get following(): boolean { return this.mode === 'follow'; }
  fit(): void { this.mode = 'fit'; this.view(); }
  follow(): void { this.mode = 'follow'; this.s = Math.max(this.s, 0.45); this.view(); }
  zoom(f: number): void {
    const s = Math.min(3, Math.max(0.05, this.s * f)), k = s / this.s;
    // 보이는 곳의 가운데를 기준으로 키운다
    const c: XY = [(this.pad.l + this.w - this.pad.r) / 2, (this.pad.t + this.h - this.pad.b) / 2];
    this.t = [c[0] - (c[0] - this.t[0]) * k, c[1] - (c[1] - this.t[1]) * k];
    this.s = s;
    if (this.mode === 'fit') this.mode = 'free';
    this.view();
  }

  // ---------- 그리기 ----------
  // 원점에서 동쪽·남쪽으로 몇 m
  private xy(p: [number, number]): XY { return [(p[1] - this.o[1]) * 111120 * this.k, -(p[0] - this.o[0]) * 111120]; }

  private turn(p: XY): XY {
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
  }
  private screen(p: XY): XY { const q = this.turn(p); return [q[0] * this.s + this.t[0], q[1] * this.s + this.t[1]]; }

  private build(): void {
    const m = this.map, r = this.taxi!.route;
    this.ways.setAttribute('d', m ? m.paths.map((p) => { const a = this.xy([p[0], p[1]]), b = this.xy([p[2], p[3]]); return `M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}`; }).join('') : '');
    this.strips.replaceChildren();
    if (m?.runways.length) {
      const id = /(\d{1,2}[LRC]?)$/.exec(r.to)?.[1];
      const main = m.runways.find((x) => r.kind === 'runway' && x.ids.includes(id ?? '')) ?? m.runways[0];
      const [a, b] = main.ids[1] === id ? [main.b, main.a] : [main.a, main.b];
      const p = this.xy(a), q = this.xy(b);
      // 이륙 방향이 위(세로) 또는 왼쪽(가로)을 보게 돌린다
      this.rot = (this.dir === 'v' ? -Math.PI / 2 : Math.PI) - Math.atan2(q[1] - p[1], q[0] - p[0]);
      for (const x of m.runways) {
        const u = this.xy(x.a), v = this.xy(x.b), d = `M${u[0]} ${u[1]}L${v[0]} ${v[1]}`;
        this.strips.append(svg('path', { class: 'taxi-strip', d, 'data-w': x.width }), svg('path', { class: 'taxi-center', d }));
      }
    }
    this.split();
    this.buildTags();
    this.view();
  }

  private tag(at: XY, text: string, cls: string, dx = 0, dy = 0): void {
    const w = text.length * 11 + 16, e = svg('g', { class: `taxi-tag ${cls}` });
    const label = svg('text', { y: 6, 'text-anchor': 'middle' });
    label.textContent = text;
    e.append(svg('rect', { x: -w / 2, y: -14, width: w, height: 28, rx: 5 }), label);
    this.tags.append(e);
    this.marks.push({ e, at, dx, dy });
  }

  private buildTags(): void {
    const t = this.taxi!, r = t.route;
    this.tags.replaceChildren();
    this.marks = [];
    for (const x of this.map?.runways ?? []) {
      const a = this.xy(x.a), b = this.xy(x.b), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const u = this.turn([(b[0] - a[0]) / l, (b[1] - a[1]) / l]);
      this.tag(a, x.ids[0], 'taxi-tag--rwy', -u[0] * 38, -u[1] * 28);
      this.tag(b, x.ids[1], 'taxi-tag--rwy', u[0] * 38, u[1] * 28);
    }
    for (const v of r.via) {
      const mid = (v.from + v.to) / 2, p = this.at(mid), a = this.turn(this.at(mid - 15)), b = this.turn(this.at(mid + 15));
      const vert = Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]);
      this.tag(p, v.name, 'taxi-tag--way', vert ? -30 : 0, vert ? 0 : -26);
    }
    this.tag(this.pts[0], r.from ?? '출발', 'taxi-tag--gate', 52, 0);
    if (r.kind === 'parking') this.tag(this.pts.at(-1)!, r.to, 'taxi-tag--goal', 0, -28);
    // 멈출 곳: 다음에 건널 활주로 앞, 없으면 활주로 정지 위치
    const hold = r.holds[t.crossed];
    if (hold || r.kind === 'runway') {
      const e = svg('g');
      e.append(svg('circle', { r: 12, class: 'taxi-hold' }));
      this.tags.append(e);
      this.marks.push({ e, at: hold ? this.xy(hold.pos) : this.pts.at(-1)!, dx: 0, dy: 0 });
    }
  }

  // 경로의 시작에서 m만큼 간 곳
  private at(m: number): XY {
    let left = Math.max(0, m);
    for (let i = 1; i < this.pts.length; i++) {
      const a = this.pts[i - 1], b = this.pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (left <= l && l > 0) return [a[0] + ((b[0] - a[0]) * left) / l, a[1] + ((b[1] - a[1]) * left) / l];
      left -= l;
    }
    return this.pts.at(-1)!;
  }

  // 지나온 길과 남은 길
  private split(): void {
    const p = this.pos?.xy, pts = this.pts;
    let best = { d: Infinity, i: 1, at: pts[0], along: 0 }, sum = 0;
    if (p) for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], x = b[0] - a[0], y = b[1] - a[1], l2 = x * x + y * y, l = Math.sqrt(l2);
      const f = l2 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / l2)) : 0;
      const q: XY = [a[0] + x * f, a[1] + y * f], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d < best.d) best = { d, i, at: q, along: sum + l * f };
      sum += l;
    }
    this.along = best.along;
    const line = (ps: XY[]) => (ps.length > 1 ? 'M' + ps.map((q) => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join('L') : '');
    this.done.setAttribute('d', line([...pts.slice(0, best.i), best.at]));
    this.todo.setAttribute('d', line([best.at, ...pts.slice(best.i)]));
  }

  // ---------- 보기 ----------
  private resize(): void {
    const w = this.root.clientWidth, h = this.root.clientHeight;
    if (!w || !h || (w === this.w && h === this.h)) return;
    this.w = w; this.h = h;
    this.view();
  }

  private view(): void {
    if (!this.w || !this.pts.length) return;
    const { l, t, r, b } = this.pad, w = Math.max(40, this.w - l - r), h = Math.max(30, this.h - t - b);
    if (this.mode === 'fit') {
      const q = this.pts.map((p) => this.turn(p));
      const x0 = Math.min(...q.map((p) => p[0])), x1 = Math.max(...q.map((p) => p[0])), y0 = Math.min(...q.map((p) => p[1])), y1 = Math.max(...q.map((p) => p[1]));
      this.s = Math.min(1.2, w / Math.max(1, x1 - x0), h / Math.max(1, y1 - y0));
      this.t = [l + w / 2 - ((x0 + x1) / 2) * this.s, t + h / 2 - ((y0 + y1) / 2) * this.s];
    } else if (this.mode === 'follow' && this.pos) {
      const q = this.turn(this.pos.xy);
      this.t = [l + w / 2 - q[0] * this.s, t + h / 2 - q[1] * this.s];
    }
    const c = Math.cos(this.rot) * this.s, n = Math.sin(this.rot) * this.s;
    this.base.setAttribute('transform', `matrix(${c} ${n} ${-n} ${c} ${this.t[0]} ${this.t[1]})`);
    this.ways.style.strokeWidth = String(Math.max(20, 5 / this.s));
    for (const e of this.strips.querySelectorAll<SVGPathElement>('.taxi-strip')) e.style.strokeWidth = String(Math.max(Number(e.dataset.w), 12 / this.s));
    for (const m of this.marks) { const p = this.screen(m.at); m.e.setAttribute('transform', `translate(${(p[0] + m.dx).toFixed(1)} ${(p[1] + m.dy).toFixed(1)})`); }
    this.placePlane();
  }

  private placePlane(): void {
    if (!this.pos) return;
    const p = this.screen(this.pos.xy);
    this.plane.setAttribute('transform', `translate(${p[0].toFixed(1)} ${p[1].toFixed(1)}) rotate(${(this.pos.hdg + (this.rot * 180) / Math.PI).toFixed(0)})`);
  }

  private drag(): void {
    let from: XY | null = null;
    this.root.addEventListener('pointerdown', (e) => { from = [e.clientX, e.clientY]; this.root.setPointerCapture(e.pointerId); });
    this.root.addEventListener('pointermove', (e) => {
      if (!from) return;
      // 화면이 축소돼 보일 수 있으므로 (fitScreen) 실제 크기 비율로 나눈다
      const k = this.root.getBoundingClientRect().width / this.w || 1, d: XY = [(e.clientX - from[0]) / k, (e.clientY - from[1]) / k];
      if (this.mode !== 'free' && Math.hypot(d[0], d[1]) < 8) return;
      from = [e.clientX, e.clientY];
      this.t = [this.t[0] + d[0], this.t[1] + d[1]];
      if (this.mode !== 'free') { this.mode = 'free'; this.onUserMove?.(); }
      this.view();
    });
    for (const n of ['pointerup', 'pointercancel'] as const) this.root.addEventListener(n, () => { from = null; });
  }
}
