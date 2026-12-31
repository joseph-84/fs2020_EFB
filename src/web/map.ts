import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { TaxiChart, taxiKey } from './taxi-chart';
import type { AtcState, FlightData, MapNavItem, RouteFix, RoutePlan, RouteProgress } from '../shared/protocol';
import { fmtAlt, fmtEte } from './route';

// MAP 탭: 인터넷 지형도 타일(OpenTopoMap) 위에 FS2020 항법 데이터(경로·공항·VOR/NDB)와 내 항공기를 그린다.
// 태블릿이 인터넷에 연결돼 있지 않으면 타일 없이 바탕색 위에 경로만 보인다.

type Base = 'vfr' | 'night';

interface Prefs {
  base: Base;
  apt: boolean;
  nav: boolean;
  labels: boolean;
  follow: boolean;
  trackUp: boolean;
  zoom: number;
}

const PREFS_KEY = 'efb.map';
const DEFAULT_PREFS: Prefs = { base: 'vfr', apt: true, nav: true, labels: true, follow: true, trackUp: false, zoom: 8 };

// 지형도 타일 하나를 쓰고, 야간은 CSS로 색을 뒤집어 어둡게 만든다 (CARTO 다크 타일은 API 키가 필요해졌다)
const TILES = {
  url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
  subdomains: 'abc',
  maxNativeZoom: 17,
  attribution: '© OpenStreetMap contributors, SRTM · © OpenTopoMap (CC-BY-SA)'
};

// 경로 색: 밝은 지형도에서는 진한 자홍, 어두운 지도에서는 밝은 자홍
const ROUTE_COLOR: Record<Base, { todo: string; active: string; done: string }> = {
  vfr: { todo: '#C0189A', active: '#E11DBA', done: '#8A94A6' },
  night: { todo: '#E879F9', active: '#F0ABFC', done: '#8A94A6' }
};

const NAV_MIN_ZOOM = 7;       // 이보다 멀리서 보면 주변 공항·VOR을 그리지 않는다
const NAV_MAX_ITEMS = 200;
const NM = 1852;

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
const fmtZulu = (sec: number) => `${pad2((sec / 3600) % 24)}:${pad2((sec / 60) % 60)}Z`;

function loadPrefs(): Prefs {
  try {
    return { ...DEFAULT_PREFS, ...(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<Prefs>) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

// 목적지에서 거꾸로 distNm만큼 떨어진 경로 위의 점 (T/D 표시용)
function pointFromEnd(fixes: RouteFix[], distNm: number): L.LatLng | null {
  let left = distNm;
  for (let i = fixes.length - 1; i > 0; i--) {
    const leg = fixes[i].dist;
    if (leg >= left && leg > 0) {
      const k = left / leg, a = fixes[i], b = fixes[i - 1];
      return L.latLng(a.lat + (b.lat - a.lat) * k, a.lon + (b.lon - a.lon) * k);
    }
    left -= leg;
  }
  return null;
}

const AIRCRAFT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 L13.4 9 L21 13 V15 L13.4 12.8 L13 18.5 L15.5 20.5 V22 L12 21 L8.5 22 V20.5 L11 18.5 L10.6 12.8 L3 15 V13 L10.6 9 Z"/></svg>';

export class MapView {
  private prefs = loadPrefs();
  private map: L.Map | null = null;
  private tiles: L.TileLayer | null = null;
  private visible = false;

  private flight: FlightData | null = null;
  private plan: RoutePlan | null = null;
  private progress: RouteProgress | null = null;
  private todFromDest: number | null = null;

  private readonly canvas: HTMLElement;
  private readonly card: Record<'title' | 'via' | 'gs' | 'alt' | 'trk' | 'next' | 'nextDist' | 'nextEte' | 'tod' | 'dest', HTMLElement>;
  private readonly tools: Record<'follow' | 'fit' | 'north' | 'layers', HTMLButtonElement>;
  private readonly layersPanel: HTMLElement;
  private readonly scaleText: HTMLElement;
  private readonly scaleBar: HTMLElement;

  private routeLayer = L.layerGroup();
  private navLayer = L.layerGroup();
  private done = L.polyline([], { weight: 4, dashArray: '10 8', interactive: false });
  private todo = L.polyline([], { weight: 5, interactive: false });
  private active = L.polyline([], { weight: 7, interactive: false });
  private fixMarkers: L.Marker[] = [];
  private todMarker: L.Marker | null = null;
  private aircraft = L.marker([0, 0], {
    icon: L.divIcon({ className: 'map-ac', html: `<span class="map-ac__icon">${AIRCRAFT_SVG}</span>`, iconSize: [44, 44] }),
    interactive: false,
    keyboard: false,
    zIndexOffset: 1000
  });
  private navFetched: L.LatLngBounds | null = null;
  private navTimer: number | undefined;
  private rotation = 0;

  // 지상 택시 지도 (관제가 택시 경로를 주면 지도 위에 덮는다)
  private taxi: AtcState['taxi'] = null;
  private taxiHidden = '';                 // 일반 지도로 바꿔 본 택시 경로
  private readonly taxiBox = el('div', 'map-taxi');
  private readonly taxiCard = el('section', 'map-taxi__card');
  private readonly taxiChart = new TaxiChart('v', { l: 350, t: 70, r: 130, b: 90 });
  private readonly taxiFollow: HTMLButtonElement;
  private readonly taxiOpen: HTMLButtonElement;
  private taxiCardKey = '';

  constructor(private readonly root: HTMLElement) {
    root.classList.add('map', `map--${this.prefs.base}`);
    // 화면 크기가 바뀌면 (태블릿 회전 등) 진행 방향 위 지도의 크기도 다시 맞춘다
    window.addEventListener('resize', () => { if (this.visible && this.map) this.layout(); });
    root.classList.toggle('map--nolabels', !this.prefs.labels);
    this.canvas = el('div', 'map-canvas');

    // 왼쪽 위 비행 정보 카드
    const card = el('div', 'map-card');
    const head = el('div', 'map-card__head');
    const title = el('span', 'mono map-card__title', '경로 없음');
    const via = el('span', 'map-card__via');
    head.append(title, via);
    const stat = (label: string) => {
      const box = el('div', 'map-stat');
      const v = el('span', 'mono map-stat__value', '—');
      box.append(el('span', 'map-stat__label', label), v);
      return [box, v] as const;
    };
    const [gsBox, gs] = stat('GS');
    const [altBox, alt] = stat('ALT');
    const [trkBox, trk] = stat('TRK');
    const stats = el('div', 'map-card__stats');
    stats.append(gsBox, altBox, trkBox);
    const nextRow = el('div', 'map-card__row');
    const nextBox = el('div', 'map-stat');
    const next = el('span', 'mono map-card__next', '—');
    nextBox.append(el('span', 'map-stat__label', 'NEXT'), next);
    const nextRight = el('div', 'map-card__right');
    const nextDist = el('span', 'mono', '');
    const nextEte = el('span', 'mono map-card__muted', '');
    nextRight.append(nextDist, nextEte);
    nextRow.append(nextBox, nextRight);
    const todRow = el('div', 'map-card__row');
    const todBox = el('div', 'map-stat');
    const tod = el('span', 'mono map-card__tod', '—');
    todBox.append(el('span', 'map-stat__label', 'T/D'), tod);
    const destBox = el('div', 'map-stat map-stat--right');
    const dest = el('span', 'mono map-card__dest', '—');
    destBox.append(el('span', 'map-stat__label', 'DEST'), dest);
    todRow.append(todBox, destBox);
    card.append(head, stats, el('div', 'map-card__rule'), nextRow, todRow);
    this.card = { title, via, gs, alt, trk, next, nextDist, nextEte, tod, dest };

    // 오른쪽 버튼
    const side = el('div', 'map-tools');
    const zoomBtn = (text: string, label: string, dz: number) => {
      const b = el('button', 'map-tool map-tool--zoom', text);
      b.setAttribute('aria-label', label);
      b.addEventListener('click', () => this.map?.setZoom(this.map.getZoom() + dz));
      return b;
    };
    const tool = (icon: string, label: string, fn: () => void) => {
      const b = el('button', 'map-tool');
      b.append(el('span', 'map-tool__icon', icon), el('span', 'map-tool__label', label));
      b.addEventListener('click', fn);
      return b;
    };
    this.tools = {
      follow: tool('◎', '따라가기', () => this.setPrefs({ follow: !this.prefs.follow, trackUp: this.prefs.follow ? false : this.prefs.trackUp })),
      fit: tool('⤢', '경로 전체', () => this.fitRoute()),
      north: tool('N', '북쪽 위', () => this.setPrefs({ trackUp: !this.prefs.trackUp, follow: true })),
      layers: tool('▤', '레이어', () => { this.layersPanel.hidden = !this.layersPanel.hidden; this.renderTools(); })
    };
    side.append(zoomBtn('+', '확대', 1), zoomBtn('−', '축소', -1), el('span', 'map-tools__gap'),
      this.tools.follow, this.tools.fit, this.tools.north, this.tools.layers);

    // 레이어 패널
    this.layersPanel = el('div', 'map-layers');
    this.layersPanel.hidden = true;

    // 축척
    const scale = el('div', 'map-scale');
    this.scaleText = el('span', 'mono map-scale__text', '');
    this.scaleBar = el('span', 'map-scale__bar');
    scale.append(this.scaleText, this.scaleBar);

    // 택시 지도
    const taxiSide = el('div', 'map-tools');
    const zoomTaxi = (text: string, label: string, f: number) => {
      const b = el('button', 'map-tool map-tool--zoom', text);
      b.setAttribute('aria-label', label);
      b.addEventListener('click', () => { this.taxiChart.zoom(f); this.renderTaxi(); });
      return b;
    };
    this.taxiFollow = tool('◎', '따라가기', () => { if (this.taxiChart.following) this.taxiChart.fit(); else this.taxiChart.follow(); this.renderTaxi(); });
    taxiSide.append(zoomTaxi('+', '확대', 1.4), zoomTaxi('−', '축소', 1 / 1.4), el('span', 'map-tools__gap'), this.taxiFollow,
      tool('⤢', '경로 전체', () => { this.taxiChart.fit(); this.renderTaxi(); }),
      tool('▤', '일반 지도', () => { this.taxiHidden = taxiKey(this.taxi); this.renderTaxi(); }));
    this.taxiCard.setAttribute('aria-label', '택시 안내');
    this.taxiChart.onUserMove = () => this.renderTaxi();
    this.taxiBox.append(this.taxiChart.root, this.taxiCard, taxiSide);
    this.taxiBox.hidden = true;
    this.taxiOpen = tool('⇄', '택시 지도', () => { this.taxiHidden = ''; this.renderTaxi(); });
    this.taxiOpen.hidden = true;
    side.append(this.taxiOpen);

    root.append(this.canvas, card, side, this.layersPanel, scale, this.taxiBox);
    this.renderLayersPanel();
    this.renderTools();
  }

  // 탭이 보일 때 처음 지도를 만든다 (Leaflet은 크기가 있는 상자에서만 만들 수 있다)
  setVisible(on: boolean): void {
    this.visible = on;
    if (!on) return;
    if (!this.map) this.create();
    this.layout();
    this.map!.invalidateSize();
    this.redrawRoute();
    this.updateAircraft(true);
  }

  setFlight(d: FlightData | null): void {
    this.flight = d;
    this.renderCard();
    if (this.visible && this.taxi) { this.taxiChart.setFlight(d); this.renderTaxi(); }
    if (this.visible) this.updateAircraft(false);
  }

  setTaxi(taxi: AtcState['taxi']): void {
    this.taxi = taxi;
    this.taxiChart.setTaxi(taxi);
    this.taxiChart.setFlight(this.flight);
    this.renderTaxi();
  }

  private renderTaxi(): void {
    const t = this.taxi, on = !!t && this.taxiHidden !== taxiKey(t);
    this.taxiBox.hidden = !on;
    this.taxiOpen.hidden = !t || on;
    if (!t || !on) return;
    this.taxiFollow.setAttribute('aria-pressed', String(this.taxiChart.following));
    const along = this.taxiChart.along, r = t.route;
    const left = Math.max(0, r.dist - along), dist = left >= 1000 ? `${(left / 1000).toFixed(1)} km` : `${Math.round(left / 50) * 50} m`;
    const cur = r.via.findIndex((v) => along < v.to);
    const key = `${taxiKey(t)}|${t.crossed}|${cur}|${dist}`;
    if (key === this.taxiCardKey) return;
    this.taxiCardKey = key;
    const chips = el('div', 'mono map-taxi__via');
    const chip = (text: string, state: string) => { const c = el('span', 'map-taxi__chip', text); c.dataset.state = state; chips.append(c); };
    r.via.forEach((v, i) => chip(v.name, cur < 0 || i < cur ? 'past' : i === cur ? 'now' : 'next'));
    chip(r.kind === 'runway' ? r.to.replace('활주로 ', '') : r.to, r.kind);
    const note = el('div', 'map-taxi__note');
    if (t.runway) note.append(el('span', 'map-taxi__hold', `활주로 ${t.runway} 앞에서 정지`), el('span', undefined, '횡단 허가를 복창한 뒤 건너세요.'));
    else note.append(el('span', undefined, `남은 거리 ${dist}`));
    this.taxiCard.replaceChildren(el('span', 'map-taxi__title', `${r.from ?? '지금 위치'} → ${r.to}`), chips, note);
  }

  setPlan(plan: RoutePlan | null): void {
    this.plan = plan;
    this.progress = null;
    const crz = plan?.crzAlt;
    // 3도 강하 근사: 1000ft당 3NM
    this.todFromDest = plan && crz ? ((crz - plan.prep.arr.elev) / 1000) * 3 : null;
    this.buildFixMarkers();
    this.renderCard();
    if (this.visible) {
      this.redrawRoute();
      if (!this.prefs.follow) this.fitRoute();
    }
  }

  setProgress(progress: RouteProgress | null): void {
    const changed = progress?.next !== this.progress?.next;
    this.progress = progress;
    if (changed) this.styleFixMarkers();
    this.renderCard();
    if (this.visible) this.redrawRoute();
  }

  // ---------- 지도 ----------
  private create(): void {
    const map = L.map(this.canvas, {
      zoomControl: false,
      attributionControl: true,
      preferCanvas: true,
      center: this.flight ? [this.flight.lat, this.flight.lon] : [36.5, 127.5],
      zoom: this.prefs.zoom,
      minZoom: 4,
      maxZoom: 15,
      zoomSnap: 1,
      inertia: false
    });
    map.attributionControl.setPrefix(false);
    this.map = map;
    this.setBase(this.prefs.base);
    this.routeLayer.addTo(map);
    this.navLayer.addTo(map);
    this.done.addTo(this.routeLayer);
    this.todo.addTo(this.routeLayer);
    this.active.addTo(this.routeLayer);
    for (const m of this.fixMarkers) m.addTo(this.routeLayer);
    this.styleRoute();
    // 손으로 지도를 끌면 따라가기를 끈다
    map.on('dragstart', () => { if (this.prefs.follow) this.setPrefs({ follow: false }); });
    map.on('zoomend', () => {
      if (map.getZoom() !== this.prefs.zoom) this.savePrefs({ zoom: map.getZoom() });
      if (this.prefs.trackUp || this.prefs.follow) this.updateAircraft(true);
    });
    map.on('moveend zoomend', () => {
      this.updateScale();
      this.scheduleNav();
    });
    this.updateScale();
    if (!this.prefs.follow && !this.prefs.trackUp && this.plan) this.fitRoute();
  }

  private setBase(base: Base): void {
    if (!this.map) return;
    if (!this.tiles) {
      const t = TILES;
      this.tiles = L.tileLayer(t.url, { subdomains: t.subdomains, maxNativeZoom: t.maxNativeZoom, maxZoom: 15, attribution: t.attribution }).addTo(this.map);
    }
    this.root.classList.toggle('map--vfr', base === 'vfr');
    this.root.classList.toggle('map--night', base === 'night');
    this.styleRoute();
  }

  // 진행 방향 위: 지도 상자를 대각선 크기로 키워 돌린다 (모서리가 비지 않도록). 이때는 손으로 끌 수 없다.
  private layout(): void {
    if (!this.map) return;
    const up = this.prefs.trackUp;
    const w = this.root.clientWidth, h = this.root.clientHeight;
    const size = up ? Math.ceil(Math.hypot(w, h)) : 0;
    Object.assign(this.canvas.style, up
      ? { width: `${size}px`, height: `${size}px`, left: `${(w - size) / 2}px`, top: `${(h - size) / 2}px` }
      : { width: '', height: '', left: '', top: '', transform: '' });
    this.root.classList.toggle('map--trackup', up);
    if (up) this.map.dragging.disable(); else this.map.dragging.enable();
    this.map.invalidateSize({ pan: false });
    this.rotation = NaN;
  }

  private updateAircraft(force: boolean): void {
    const map = this.map, d = this.flight;
    if (!map) return;
    if (!d) { this.aircraft.remove(); return; }
    const pos = L.latLng(d.lat, d.lon);
    this.aircraft.setLatLng(pos);
    if (!map.hasLayer(this.aircraft)) this.aircraft.addTo(map);
    const trk = d.trkTrue;
    const iconEl = this.aircraft.getElement()?.querySelector<HTMLElement>('.map-ac__icon');
    if (iconEl) iconEl.style.transform = `rotate(${Math.round(trk)}deg)`;

    if (this.prefs.trackUp) {
      // 1도 넘게 바뀔 때만 돌린다 (저사양 태블릿)
      if (force || !(Math.abs(trk - this.rotation) < 1)) {
        this.rotation = trk;
        this.canvas.style.transform = `rotate(${-Math.round(trk)}deg)`;
        this.root.style.setProperty('--map-rot', `${Math.round(trk)}deg`);
      }
      // 항공기를 화면 아래쪽(68%)에 두고 앞쪽을 넓게 본다
      const ahead = this.root.clientHeight * 0.18;
      const r = (trk * Math.PI) / 180;
      const p = map.project(pos, map.getZoom()).add(L.point(Math.sin(r) * ahead, -Math.cos(r) * ahead));
      map.setView(map.unproject(p, map.getZoom()), map.getZoom(), { animate: false });
    } else {
      this.root.style.setProperty('--map-rot', '0deg');
      if (this.prefs.follow) map.setView(pos, map.getZoom(), { animate: false });
    }
    this.redrawActive();
  }

  // ---------- 경로 ----------
  private buildFixMarkers(): void {
    for (const m of this.fixMarkers) m.remove();
    this.todMarker?.remove();
    this.fixMarkers = [];
    this.todMarker = null;
    const plan = this.plan;
    if (!plan) return;
    plan.fixes.forEach((f, i) => {
      const apt = f.kind === 'apt' && (i === 0 || i === plan.fixes.length - 1);
      const icon = L.divIcon({
        className: `map-fix ${apt ? 'map-fix--apt' : 'map-fix--wpt'}`,
        html: `<span class="map-fix__sym"></span><span class="mono map-fix__label"></span>`,
        iconSize: [0, 0]
      });
      const m = L.marker([f.lat, f.lon], { icon, interactive: false, keyboard: false });
      m.on('add', () => {
        const label = m.getElement()?.querySelector<HTMLElement>('.map-fix__label');
        if (label) label.textContent = f.ident;
        this.styleFixMarkers();
      });
      this.fixMarkers.push(m);
      if (this.map) m.addTo(this.routeLayer);
    });
    const tod = this.todFromDest ? pointFromEnd(plan.fixes, this.todFromDest) : null;
    if (tod) {
      this.todMarker = L.marker(tod, {
        icon: L.divIcon({ className: 'map-fix map-fix--tod', html: '<span class="map-fix__sym"></span><span class="mono map-fix__label">T/D</span>', iconSize: [0, 0] }),
        interactive: false,
        keyboard: false
      });
      if (this.map) this.todMarker.addTo(this.routeLayer);
    }
  }

  private styleFixMarkers(): void {
    const next = this.progress?.next ?? -1;
    this.fixMarkers.forEach((m, i) => {
      const e = m.getElement();
      if (!e) return;
      const state = !this.progress ? '' : i < next ? 'passed' : i === next ? 'next' : '';
      if (e.dataset.state !== state) e.dataset.state = state;
    });
  }

  private styleRoute(): void {
    const c = ROUTE_COLOR[this.prefs.base];
    this.done.setStyle({ color: c.done });
    this.todo.setStyle({ color: c.todo });
    this.active.setStyle({ color: c.active });
  }

  private redrawRoute(): void {
    const plan = this.plan;
    if (!plan) {
      for (const l of [this.done, this.todo, this.active]) l.setLatLngs([]);
      return;
    }
    const pts = plan.fixes.map((f) => L.latLng(f.lat, f.lon));
    const next = this.progress?.next;
    if (next === undefined || !this.flight) {
      this.done.setLatLngs([]);
      this.todo.setLatLngs(pts);
      this.active.setLatLngs([]);
      return;
    }
    const ac = L.latLng(this.flight.lat, this.flight.lon);
    this.done.setLatLngs([...pts.slice(0, next), ac]);
    this.todo.setLatLngs(pts.slice(next));
    this.active.setLatLngs([ac, pts[next]]);
  }

  // 항공기가 움직일 때는 지나온 선과 다음 지점까지의 선만 다시 그린다
  private redrawActive(): void {
    const plan = this.plan, next = this.progress?.next;
    if (!plan || next === undefined || !this.flight) return;
    const ac = L.latLng(this.flight.lat, this.flight.lon);
    const done = this.done.getLatLngs() as L.LatLng[];
    if (done.length) { done[done.length - 1] = ac; this.done.setLatLngs(done); }
    this.active.setLatLngs([ac, L.latLng(plan.fixes[next].lat, plan.fixes[next].lon)]);
  }

  private fitRoute(): void {
    if (!this.map || !this.plan) return;
    this.setPrefs({ follow: false, trackUp: false });
    const b = L.latLngBounds(this.plan.fixes.map((f) => [f.lat, f.lon] as [number, number]));
    // 왼쪽 위 카드와 오른쪽 버튼을 피해서 맞춘다
    this.map.fitBounds(b, { paddingTopLeft: [400, 40], paddingBottomRight: [120, 60], animate: false });
  }

  // ---------- 주변 공항 / VOR / NDB ----------
  private scheduleNav(): void {
    clearTimeout(this.navTimer);
    this.navTimer = window.setTimeout(() => void this.loadNav(), 400);
  }

  private async loadNav(): Promise<void> {
    const map = this.map;
    if (!map) return;
    if ((!this.prefs.apt && !this.prefs.nav) || map.getZoom() < NAV_MIN_ZOOM) {
      this.navLayer.clearLayers();
      this.navFetched = null;
      return;
    }
    const view = map.getBounds();
    if (this.navFetched?.contains(view)) return;
    const b = view.pad(0.3);
    const q = `s=${b.getSouth().toFixed(2)}&w=${b.getWest().toFixed(2)}&n=${b.getNorth().toFixed(2)}&e=${b.getEast().toFixed(2)}`;
    try {
      const res = await fetch(`/api/map/nav?${q}`);
      if (!res.ok) return;
      const items = (await res.json()) as MapNavItem[];
      this.navFetched = b;
      this.drawNav(items);
    } catch { /* 서버 연결 끊김: 다음 이동 때 다시 시도 */ }
  }

  private navItems: MapNavItem[] = [];

  private drawNav(items: MapNavItem[]): void {
    this.navItems = items;
    this.navLayer.clearLayers();
    // 경로 위 지점과 같은 이름은 경로 표시가 우선
    const onRoute = new Set(this.plan?.fixes.map((f) => f.ident) ?? []);
    let n = 0;
    for (const it of items) {
      if (n >= NAV_MAX_ITEMS) break;
      if (it.kind === 'apt' ? !this.prefs.apt : !this.prefs.nav) continue;
      if (onRoute.has(it.ident)) continue;
      const label = this.prefs.labels ? `<span class="mono map-nav__label">${it.ident.replace(/[^A-Z0-9]/gi, '')}</span>` : '';
      L.marker([it.lat, it.lon], {
        icon: L.divIcon({ className: `map-nav map-nav--${it.kind}`, html: `<span class="map-nav__sym"></span>${label}`, iconSize: [0, 0] }),
        interactive: false,
        keyboard: false
      }).addTo(this.navLayer);
      n++;
    }
  }

  // ---------- 화면 요소 ----------
  private updateScale(): void {
    const map = this.map;
    if (!map) return;
    const lat = map.getCenter().lat;
    const mPerPx = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / 2 ** (map.getZoom() + 8);
    const nmPerPx = mPerPx / NM;
    const nice = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((v) => v / nmPerPx >= 80) ?? 500;
    setText(this.scaleText, `${nice} NM`);
    this.scaleBar.style.width = `${Math.round(nice / nmPerPx)}px`;
  }

  private renderCard(): void {
    const c = this.card, d = this.flight, plan = this.plan, pr = this.progress;
    setText(c.title, plan ? `${plan.dep.icao} → ${plan.arr.icao}` : '경로 없음');
    setText(c.via, plan ? (plan.via ?? plan.route.split(' ').find((t) => /\d/.test(t)) ?? '') : 'ROUTE 탭에서 불러오기');
    setText(c.gs, d ? String(Math.round(d.gs)) : '—');
    setText(c.alt, d ? fmtAlt(Math.round(d.alt / 100) * 100) : '—');
    setText(c.trk, d ? `${String(Math.round(d.trk) % 360 || 360).padStart(3, '0')}°` : '—');
    const nextFix = plan && pr ? plan.fixes[pr.next] : null;
    setText(c.next, nextFix?.ident ?? '—');
    setText(c.nextDist, pr ? `${Math.round(pr.distNext)} NM` : '');
    setText(c.nextEte, pr && d && d.gs >= 50 ? fmtEte((pr.distNext / d.gs) * 3600) : '');
    const toTod = pr && this.todFromDest !== null ? pr.distDest - this.todFromDest : null;
    setText(c.tod, toTod === null ? '—' : toTod > 0 ? `${Math.round(toTod)} NM 앞` : '지남');
    const destDist = pr?.distDest ?? plan?.distance ?? null;
    const eta = destDist !== null && d && d.gs >= 50 ? d.zuluSec + (destDist / d.gs) * 3600 : null;
    setText(c.dest, destDist === null ? '—' : `${Math.round(destDist)} NM${eta === null ? '' : ` · ${fmtZulu(eta)}`}`);
  }

  private renderTools(): void {
    const p = this.prefs;
    const on = (b: HTMLButtonElement, v: boolean) => b.setAttribute('aria-pressed', String(v));
    on(this.tools.follow, p.follow || p.trackUp);
    on(this.tools.fit, false);
    on(this.tools.north, p.trackUp);
    on(this.tools.layers, !this.layersPanel.hidden);
    setText(this.tools.north.querySelector<HTMLElement>('.map-tool__icon')!, p.trackUp ? 'TRK' : 'N');
    setText(this.tools.north.querySelector<HTMLElement>('.map-tool__label')!, p.trackUp ? '진행 방향' : '북쪽 위');
  }

  private renderLayersPanel(): void {
    const p = this.prefs;
    const panel = this.layersPanel;
    panel.replaceChildren();
    panel.append(el('span', 'map-layers__title', '배경 지도'));
    const seg = el('div', 'map-seg');
    for (const [base, label] of [['vfr', 'VFR 지형'], ['night', '야간']] as const) {
      const b = el('button', 'map-seg__btn', label);
      b.setAttribute('aria-pressed', String(p.base === base));
      b.addEventListener('click', () => this.setPrefs({ base }));
      seg.append(b);
    }
    panel.append(seg, el('span', 'map-layers__title', '표시'));
    for (const [key, label] of [['apt', '공항'], ['nav', 'VOR · NDB'], ['labels', '지점 이름']] as const) {
      const b = el('button', 'map-toggle');
      b.setAttribute('aria-pressed', String(p[key]));
      const sw = el('span', 'map-toggle__switch');
      sw.append(el('span', 'map-toggle__knob'));
      b.append(el('span', undefined, label), sw);
      b.addEventListener('click', () => this.setPrefs({ [key]: !p[key] }));
      panel.append(b);
    }
    panel.append(el('span', 'map-layers__note', `공항·VOR은 확대 ${NAV_MIN_ZOOM} 이상에서 보입니다`));
  }

  private savePrefs(patch: Partial<Prefs>): void {
    this.prefs = { ...this.prefs, ...patch };
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs)); } catch { /* 저장 불가 환경 무시 */ }
  }

  private setPrefs(patch: Partial<Prefs>): void {
    const before = this.prefs;
    this.savePrefs(patch);
    const p = this.prefs;
    if (p.base !== before.base) this.setBase(p.base);
    if (p.trackUp !== before.trackUp) this.layout();
    if (p.apt !== before.apt || p.nav !== before.nav || p.labels !== before.labels) {
      if (this.navFetched) this.drawNav(this.navItems);
      else this.scheduleNav();
    }
    this.root.classList.toggle('map--nolabels', !p.labels);
    this.renderLayersPanel();
    this.renderTools();
    if (p.follow || p.trackUp) this.updateAircraft(true);
  }
}
