import type { FlightData, RoutePlan } from '../../shared/protocol.js';
import type { AtcPilot } from '../atc/service.js';
import { distNm } from '../route/navdb.js';

// 관제(ATC) 확인용 모의 비행: ROUTE 경로를 따라가고, 관제 허가를 받아야 움직이며, 고도는 FCU ALT를 따른다.
// 시간은 speed배로 압축한다 (물리적으로 정확하지 않다)
const TICK = 0.1;

export interface RoutePilot {
  plan: () => RoutePlan | null;
  next: () => number;
  gate: () => { lat: number; lon: number } | null;   // 출발 주기장
  atc: () => AtcPilot;
}

export class RouteFlight {
  private mode: 'park' | 'taxi' | 'roll' | 'air' | 'landed' | 'end' = 'park';
  lat = 0; lon = 0; private alt = 0; private gs = 0; private vs = 0; private trk = 0;
  private key = '';
  private taxied = 0;           // 택시 경로를 따라간 거리 (m)
  private route: AtcPilot['route'] = null;

  constructor(private readonly pilot: RoutePilot, private readonly speed = 15) {}

  private go(to: { lat: number; lon: number }, nm: number): void {
    const d = distNm(this, to), f = d > nm ? nm / d : 1;
    if (d > 0.002) this.trk = (Math.atan2((to.lon - this.lon) * Math.cos((this.lat * Math.PI) / 180), to.lat - this.lat) * 180 / Math.PI + 360) % 360;
    this.lat += (to.lat - this.lat) * f;
    this.lon += (to.lon - this.lon) * f;
  }

  // 지시받은 유도로를 허가된 곳까지 따라간다. 멈춰야 하면 false
  private follow(atc: AtcPilot, dt: number): boolean {
    const r = atc.route;
    if (!r) return true;
    if (this.route !== r) { this.route = r; this.taxied = 0; }
    if (this.taxied >= atc.limit) return false;
    this.gs = 15;
    this.taxied = Math.min(atc.limit, this.taxied + (this.gs * 1852 / 3600) * dt);
    let left = this.taxied;
    for (let i = 1; i < r.pts.length; i++) {
      const a = { lat: r.pts[i - 1][0], lon: r.pts[i - 1][1] }, b = { lat: r.pts[i][0], lon: r.pts[i][1] }, len = distNm(a, b) * 1852;
      if (left <= len || i === r.pts.length - 1) { Object.assign(this, a); this.go(b, Math.min(left, len) / 1852); break; }
      left -= len;
    }
    return true;
  }

  tick(fcuAlt: number): Partial<FlightData> | null {
    const p = this.pilot.plan();
    if (!p || p.fixes.length < 2) return null;
    // 출발 공항이 바뀌면 처음부터 (회항으로 도착지만 바뀌면 계속 난다)
    if (this.key !== p.dep.icao) {
      this.key = p.dep.icao;
      const at = this.pilot.gate() ?? p.fixes[0];
      this.route = null;
      Object.assign(this, { mode: 'park', lat: at.lat, lon: at.lon, alt: p.prep.dep.elev, gs: 0, vs: 0 });
    }
    const atc = this.pilot.atc();
    const dt = TICK * this.speed;
    const toward = (v: number, to: number, step: number) => (v < to ? Math.min(to, v + step) : Math.max(to, v - step));
    const elevArr = p.prep.arr.elev;
    if (this.mode === 'park') {
      if (atc.taxi && !atc.parked) this.mode = 'taxi';
    } else if (this.mode === 'taxi') {
      const more = this.follow(atc, dt);
      if (atc.takeoff) this.mode = 'roll';
      else if (!atc.route) this.gs = toward(this.gs, 15, 1);
      else if (!more) this.gs = 0;
    } else if (this.mode === 'roll') {
      this.gs += 5;
      if (this.gs >= 150) this.mode = 'air';
    } else if (this.mode === 'air') {
      const target = p.fixes[Math.min(this.pilot.next(), p.fixes.length - 1)];
      const last = p.fixes.at(-1)!;
      const toEnd = distNm(this, last);
      let want = fcuAlt, rate = 2500;
      // 접근 허가 뒤에는 활주로까지 3도 경로. 허가가 없으면 고도를 유지하고 지나간다
      if (atc.approach) { want = Math.min(this.alt, elevArr + toEnd * 318); rate = 6000; }
      const before = this.alt;
      this.alt = toward(this.alt, want, (rate / 60) * dt);
      this.vs = this.alt === before ? 0 : Math.sign(this.alt - before) * (atc.approach ? 800 : rate);
      this.gs = toward(this.gs, atc.approach ? 140 : this.alt > 10000 ? 440 : 240, 3);
      const d = distNm(this, target), step = (this.gs / 3600) * dt;
      const f = d > 0 ? Math.min(1, step / d) : 1;
      this.trk = (Math.atan2((target.lon - this.lon) * Math.cos((this.lat * Math.PI) / 180), target.lat - this.lat) * 180 / Math.PI + 360) % 360;
      this.lat += (target.lat - this.lat) * f;
      this.lon += (target.lon - this.lon) * f;
      if (atc.approach && toEnd < 0.3) { this.mode = 'landed'; this.alt = elevArr; this.vs = 0; }
    } else if (this.mode === 'landed') {
      const slow = TICK * Math.min(this.speed, 15);
      if (atc.route) {
        if (!this.follow(atc, dt)) this.gs = 0;
        if (atc.parked && this.taxied >= atc.route.dist) { this.mode = 'end'; this.gs = 0; }
      } else if (atc.exit && this.gs > 30) {
        // 활주로를 따라 줄이다가 가까운 출구로 나간다
        this.gs = toward(this.gs, 30, 4);
        this.lat += (Math.cos(this.trk * Math.PI / 180) * this.gs / 3600 * slow) / 60;
        this.lon += (Math.sin(this.trk * Math.PI / 180) * this.gs / 3600 * slow) / 60 / Math.cos(this.lat * Math.PI / 180);
      } else if (atc.exit) this.go(atc.exit, (this.gs / 3600) * slow);
      else {
        this.gs = toward(this.gs, atc.parked ? 0 : 15, 2);
        if (this.gs === 0) this.mode = 'end';
      }
    } else if (!atc.parked) {
      this.key = ''; // 다음 비행 준비를 누르면 출발 공항에서 다시
    }
    const ground = this.mode !== 'air';
    const elev = this.mode === 'landed' || this.mode === 'end' ? elevArr : ground ? p.prep.dep.elev : Math.min(p.prep.dep.elev, elevArr);
    return {
      lat: this.lat, lon: this.lon, alt: this.alt, agl: ground ? 0 : Math.max(60, this.alt - elev), vs: this.vs, gs: this.gs,
      ias: this.gs * (1 - 0.4 * this.alt / 35000), mach: this.gs / 660, onGround: ground, trkTrue: this.trk, trk: this.trk, hdg: this.trk, windSpd: 9
    };
  }
}
