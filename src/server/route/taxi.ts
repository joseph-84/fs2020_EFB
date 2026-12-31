import type { TaxiMap, TaxiRoute } from '../../shared/protocol.js';
import type { LatLon, NavDb } from './navdb.js';

// 공항 유도로 연결(Little Navmap DB)로 주기장 ↔ 활주로 택시 경로를 계산한다.
// 유도로 이름과 연결은 FS2020 기본 공항 데이터 기준이라 실제 차트와 다를 수 있다

const FT = 0.3048;
const UNNAMED = 1.3;          // 이름 없는 길보다 이름 있는 유도로를 고르게
const ENTER_RUNWAY_M = 600;   // 활주로 횡단 한 번을 이만큼 돌아가는 것과 같게 본다
const ON_RUNWAY = 4;          // 활주로 위를 달리는 구간
const START_MAX_M = 250;      // 항공기에서 유도로까지 이보다 멀면 공항 데이터가 맞지 않는 것으로 본다
const GATE_MAX_M = 80;
const BLIP_M = 40;            // 이보다 짧게 스치는 유도로 이름은 부르지 않는다

type XY = [number, number];
interface Edge { to: number; len: number; name: string; enters: number; on: boolean }
interface Strip { ids: [string, string]; a: XY; b: XY; half: number }
export interface ParkingRow { type: string; name: string; number: number; radius: number; lat: number; lon: number }
export interface TaxiRows {
  paths: Array<{ name: string; width: number; a: LatLon; b: LatLon; hold: [boolean, boolean] }>;
  runways: Array<{ ids: [string, string]; a: LatLon; b: LatLon; width: number }>;
  parking: ParkingRow[];
}

export class TaxiNet {
  private readonly nodes: Array<{ xy: XY; pos: LatLon; hold: boolean }> = [];
  private readonly adj: Edge[][] = [];
  private readonly strips: Strip[];
  private readonly k: number;
  private readonly o: LatLon;

  constructor(readonly icao: string, private readonly rows: TaxiRows) {
    this.o = rows.paths[0].a;
    this.k = Math.cos((this.o.lat * Math.PI) / 180);
    this.strips = rows.runways.map((r) => ({ ids: r.ids, a: this.xy(r.a), b: this.xy(r.b), half: (r.width * FT) / 2 }));
    const ids = new Map<string, number>();
    const node = (p: LatLon, hold: boolean) => {
      const key = `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
      let i = ids.get(key);
      if (i === undefined) { i = this.nodes.length; ids.set(key, i); this.nodes.push({ xy: this.xy(p), pos: p, hold: false }); this.adj.push([]); }
      if (hold) this.nodes[i].hold = true;
      return i;
    };
    for (const p of rows.paths) {
      const a = node(p.a, p.hold[0]), b = node(p.b, p.hold[1]);
      if (a === b) continue;
      const len = dist(this.nodes[a].xy, this.nodes[b].xy);
      const on = this.strips.some((s) => inside(s, this.nodes[a].xy) && inside(s, this.nodes[b].xy));
      this.adj[a].push({ to: b, len, name: p.name, on, enters: this.entered(a, b).length });
      this.adj[b].push({ to: a, len, name: p.name, on, enters: this.entered(b, a).length });
    }
  }

  // 화면에 그릴 유도로·활주로
  map(): TaxiMap {
    const r = (p: LatLon): [number, number] => [Number(p.lat.toFixed(6)), Number(p.lon.toFixed(6))];
    return {
      icao: this.icao,
      paths: this.rows.paths.map((p) => [...r(p.a), ...r(p.b)]),
      runways: this.rows.runways.map((x) => ({ ids: x.ids, a: r(x.a), b: r(x.b), width: Math.round(x.width * FT) }))
    };
  }

  onRunway(pos: LatLon): boolean {
    const p = this.xy(pos);
    return this.strips.some((s) => inside(s, p, 15));
  }

  // 지금 위치 → 활주로 정지 위치. 활주로를 건너지 않는 쪽의 정지 위치를 먼저 고른다
  toRunway(pos: LatLon, rwy: string): TaxiRoute | null {
    const strip = this.strips.find((s) => s.ids.includes(rwy));
    if (!strip) return null;
    const end = strip.ids[0] === rwy ? strip.a : strip.b;
    const holds = this.nodes.map((n, i) => ({ i, n })).filter(({ n }) => n.hold && this.nearestStrip(n.xy) === strip && offset(strip, n.xy) < 250)
      .map(({ i, n }) => ({ i, d: dist(n.xy, end) })).filter((h) => h.d < 900).sort((a, b) => a.d - b.d);
    const near = holds.filter((h) => h.d < holds[0].d + 150).map((h) => h.i);
    return this.best(pos, near, `활주로 ${rwy}`, 'runway') ?? this.best(pos, holds.map((h) => h.i), `활주로 ${rwy}`, 'runway');
  }

  // 지금 위치 → 가까운 빈 주기장 (여객기는 게이트, GA는 램프)
  toParking(pos: LatLon, ga: boolean): TaxiRoute | null {
    const fit = this.rows.parking.filter((p) => (ga ? /^R/.test(p.type) : /^G/.test(p.type) && p.radius >= 55));
    const list = fit.length ? fit : this.rows.parking.filter((p) => p.type !== 'FUEL' && p.radius >= (ga ? 16 : 55));
    const by = new Map<number, ParkingRow>();
    for (const p of list) { const i = this.nearest(this.xy(p), GATE_MAX_M)[0]; if (i !== undefined && !by.has(i)) by.set(i, p); }
    return this.best(pos, [...by.keys()], (i) => parkingName(by.get(i)!), 'parking');
  }

  // 비행기가 서 있는 주기장 이름
  parkingAt(pos: LatLon): string | null {
    const p = this.xy(pos);
    let best: ParkingRow | null = null, bd = 60;
    for (const x of this.rows.parking) { const d = dist(p, this.xy(x)); if (d < bd) { bd = d; best = x; } }
    return best && parkingName(best);
  }

  // 여객기 게이트 하나 (모의 비행 출발 위치)
  gate(): LatLon | null { return this.rows.parking.filter((p) => /^G/.test(p.type) && p.radius >= 55).at(-1) ?? null; }

  // 활주로를 벗어나 처음 만나는 정지 위치 (모의 비행용)
  exit(pos: LatLon): LatLon | null {
    const p = this.xy(pos);
    const h = this.nodes.filter((n) => n.hold).sort((a, b) => dist(a.xy, p) - dist(b.xy, p))[0];
    return h?.pos ?? null;
  }

  // 경로에서 지금 어디쯤인지: 출발점부터의 거리와 경로에서 벗어난 거리 (m)
  progress(route: TaxiRoute, pos: LatLon): { along: number; off: number } {
    const p = this.xy(pos), pts = route.pts.map(([lat, lon]) => this.xy({ lat, lon }));
    let sum = 0, best = { along: 0, off: Infinity };
    for (let i = 1; i < pts.length; i++) {
      const len = dist(pts[i - 1], pts[i]), t = clamp(param(pts[i - 1], pts[i], p));
      const off = dist(p, mix(pts[i - 1], pts[i], t));
      if (off < best.off) best = { along: sum + len * t, off };
      sum += len;
    }
    return best;
  }

  // ---------- 계산 ----------
  private xy(p: LatLon): XY { return [(p.lon - this.o.lon) * 60 * 1852 * this.k, (p.lat - this.o.lat) * 60 * 1852]; }

  private nearest(p: XY, max: number, count = 1): number[] {
    return this.nodes.map((n, i) => ({ i, d: dist(n.xy, p) })).filter((x) => x.d <= max).sort((a, b) => a.d - b.d).slice(0, count).map((x) => x.i);
  }

  private nearestStrip(p: XY): Strip | undefined {
    return [...this.strips].sort((a, b) => segDist(a, p) - segDist(b, p))[0];
  }

  // 이 구간에서 새로 들어서는 활주로
  private entered(a: number, b: number): Strip[] {
    const p = this.nodes[a].xy, q = this.nodes[b].xy;
    return this.strips.filter((s) => !inside(s, p) && (inside(s, q) || crosses(s, p, q)));
  }

  private best(pos: LatLon, goals: number[], label: string | ((i: number) => string), kind: TaxiRoute['kind']): TaxiRoute | null {
    const p = this.xy(pos);
    const dists = new Map<number, number>(), prev = new Map<number, { from: number; e: Edge }>();
    const heap: Array<[number, number]> = [];
    // 가까운 지점 몇 개에서 함께 시작한다 (가장 가까운 점이 끊긴 길일 수 있다)
    for (const i of this.nearest(p, START_MAX_M, 4)) { const d = dist(p, this.nodes[i].xy) * 3; dists.set(i, d); push(heap, [d, i]); }
    const left = new Set(goals);
    let goal = -1;
    while (heap.length) {
      const [d, u] = pop(heap);
      if (d > dists.get(u)!) continue;
      if (left.has(u)) { goal = u; break; }
      for (const e of this.adj[u]) {
        const nd = d + e.len * (e.on ? ON_RUNWAY : e.name ? 1 : UNNAMED) + e.enters * ENTER_RUNWAY_M;
        if (nd < (dists.get(e.to) ?? Infinity)) { dists.set(e.to, nd); prev.set(e.to, { from: u, e }); push(heap, [nd, e.to]); }
      }
    }
    if (goal < 0) return null;

    const chain: number[] = [goal], edges: Edge[] = [];
    for (let u = goal; prev.has(u);) { const x = prev.get(u)!; edges.unshift(x.e); chain.unshift(x.from); u = x.from; }
    // 유도로 이름과 표지 위치
    const runs: Array<{ name: string; from: number; to: number; len: number }> = [];
    let sum = 0;
    for (const e of edges) {
      const last = runs.at(-1);
      if (last && last.name === e.name) { last.to = sum + e.len; last.len += e.len; } else runs.push({ name: e.name, from: sum, to: sum + e.len, len: e.len });
      sum += e.len;
    }
    const named: typeof runs = [];
    for (const r of runs.filter((x) => x.name && x.len >= BLIP_M)) {
      const last = named.at(-1);
      if (last?.name === r.name) { last.to = r.to; last.len += r.len; } else named.push({ ...r });
    }
    // 활주로를 건너기 전 정지 위치
    const holds: TaxiRoute['holds'] = [];
    let along = 0;
    const alongs = chain.map((_, i) => (i ? (along += edges[i - 1].len) : 0));
    for (let i = 1; i < chain.length; i++) {
      for (const s of this.entered(chain[i - 1], chain[i])) {
        let h = i - 1;
        while (h > 0 && !this.nodes[chain[h]].hold && alongs[i] - alongs[h] < 250) h--;
        // 정지 위치 표시가 없으면 건너기 전 마지막 지점에서 멈춘다
        if (!this.nodes[chain[h]].hold) h = i - 1;
        holds.push({ runway: s.ids[0], ends: s.ids, at: alongs[h], pos: [this.nodes[chain[h]].pos.lat, this.nodes[chain[h]].pos.lon] });
      }
    }
    return {
      icao: this.icao, kind, from: this.parkingAt(pos), to: typeof label === 'string' ? label : label(goal),
      via: named.map((r) => ({ name: r.name, from: r.from, to: r.to })),
      pts: chain.map((i) => [this.nodes[i].pos.lat, this.nodes[i].pos.lon]),
      dist: sum, holds
    };
  }
}

// G + 28 → G28, GA + 12 → A12, 그 밖은 번호만
export function parkingName(p: ParkingRow): string {
  if (/^G[A-Z]$/.test(p.name)) return `${p.name[1]}${p.number}`;
  return /^G/.test(p.type) || p.name === 'G' ? `G${p.number}` : `P${p.number}`;
}

const cache = new WeakMap<NavDb, Map<string, TaxiNet | null>>();
export function taxiNet(nav: NavDb | null, icao: string): TaxiNet | null {
  if (!nav) return null;
  let m = cache.get(nav);
  if (!m) cache.set(nav, (m = new Map()));
  if (!m.has(icao)) {
    const rows = nav.taxi(icao);
    m.set(icao, rows.paths.length ? new TaxiNet(icao, rows) : null);
  }
  return m.get(icao)!;
}

const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clamp = (t: number) => Math.min(1, Math.max(0, t));
const mix = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
function param(a: XY, b: XY, p: XY): number {
  const x = b[0] - a[0], y = b[1] - a[1], l = x * x + y * y;
  return l ? ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / l : 0;
}
const cross = (a: XY, b: XY, p: XY) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
const segDist = (s: Strip, p: XY) => dist(p, mix(s.a, s.b, clamp(param(s.a, s.b, p))));
const offset = (s: Strip, p: XY) => Math.abs(cross(s.a, s.b, p)) / dist(s.a, s.b);
function inside(s: Strip, p: XY, margin = 0): boolean {
  const t = param(s.a, s.b, p);
  return t >= 0 && t <= 1 && offset(s, p) <= s.half + margin;
}
const crosses = (s: Strip, p: XY, q: XY) => cross(s.a, s.b, p) * cross(s.a, s.b, q) < 0 && cross(p, q, s.a) * cross(p, q, s.b) < 0;

function push(a: Array<[number, number]>, v: [number, number]): void {
  a.push(v);
  let i = a.length - 1;
  while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
}
function pop(a: Array<[number, number]>): [number, number] {
  const top = a[0], last = a.pop()!;
  if (a.length) {
    a[0] = last;
    for (let i = 0; ;) {
      let m = i;
      for (const c of [2 * i + 1, 2 * i + 2]) if (c < a.length && a[c][0] < a[m][0]) m = c;
      if (m === i) break;
      [a[m], a[i]] = [a[i], a[m]]; i = m;
    }
  }
  return top;
}
