import type { RouteFix, RoutePlan, RouteProgress } from '../../shared/protocol.js';
import { distNm, type LatLon } from './navdb.js';

const PASS_NM = 1;          // 지점에 이만큼 가까워지면 통과로 본다
const HOLD_PASS_NM = 3;     // 직행 지점은 이만큼 가까워지면 통과
const HOLD_GIVE_UP_NM = 30; // 직행 지점에서 이만큼 멀어지면 직행을 따르지 않는 것으로 본다
const CATCH_UP_NM = 2;      // 이후 구간이 지금 구간보다 이만큼 더 가까우면 그 구간으로 건너뛴다 (경로 중간에서 시작, 직항 지시, 레이더 유도)

// 비행기 위치로 경로상의 다음 지점과 남은 거리를 계산한다. 진행은 앞으로만 한다.
export class RouteTracker {
  private fixes: RouteFix[] = [];
  private next = 1;
  // 직행 지시·복행: 이 지점에 갈 때까지 가까운 구간으로 건너뛰지 않는다
  private hold: { min: number } | null = null;

  setPlan(plan: RoutePlan | null): void {
    this.fixes = plan?.fixes ?? [];
    this.next = 1;
    this.hold = null;
  }

  goTo(index: number): void {
    this.next = Math.min(Math.max(1, index), this.fixes.length - 1);
    this.hold = { min: Infinity };
  }

  update(pos: LatLon, onGround: boolean): RouteProgress | null {
    const f = this.fixes;
    if (f.length < 2) return null;
    const last = f.length - 1;
    // 지상에서는 출발 공항 근처일 때만 진행을 계산한다 (도착 후에는 마지막 지점에 머문다)
    if (this.hold) {
      const d = distNm(pos, f[this.next]);
      this.hold.min = Math.min(this.hold.min, d);
      if (d < HOLD_PASS_NM) { this.next = Math.min(last, this.next + 1); this.hold = null; }
      else if (d > this.hold.min + HOLD_GIVE_UP_NM) this.hold = null;
    } else if (!onGround || this.next > 1) {
      this.catchUp(pos);
      while (this.next < last && (distNm(pos, f[this.next]) < PASS_NM || alongFraction(pos, f[this.next - 1], f[this.next]) >= 1)) this.next++;
    }
    const distNext = distNm(pos, f[this.next]);
    let distDest = distNext;
    for (let i = this.next + 1; i <= last; i++) distDest += f[i].dist;
    return { next: this.next, distNext, distDest };
  }

  private catchUp(pos: LatLon): void {
    const f = this.fixes;
    let best = this.next;
    let bestDist = segmentDist(pos, f[this.next - 1], f[this.next]) - CATCH_UP_NM;
    for (let i = this.next + 1; i < f.length; i++) {
      const d = segmentDist(pos, f[i - 1], f[i]);
      if (d < bestDist) { best = i; bestDist = d; }
    }
    this.next = best;
  }
}

// 비행기 근처를 평면으로 펴서 계산한다 (구간 길이 수백 NM까지는 오차가 작다)
function project(p: LatLon, origin: LatLon): [number, number] {
  const k = Math.cos((origin.lat * Math.PI) / 180);
  return [(p.lon - origin.lon) * 60 * k, (p.lat - origin.lat) * 60];
}

// 구간 a→b에서 비행기의 진행 비율 (0 = a, 1 = b, 1 이상 = b를 지남)
function alongFraction(pos: LatLon, a: LatLon, b: LatLon): number {
  const [bx, by] = project(b, a), [px, py] = project(pos, a);
  const len2 = bx * bx + by * by;
  return len2 === 0 ? 1 : (px * bx + py * by) / len2;
}

function segmentDist(pos: LatLon, a: LatLon, b: LatLon): number {
  const t = Math.min(1, Math.max(0, alongFraction(pos, a, b)));
  const [bx, by] = project(b, a), [px, py] = project(pos, a);
  return Math.hypot(px - t * bx, py - t * by);
}
