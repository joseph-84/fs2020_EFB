import type { CalloutId, FlightData, FlightPhase, RoutePlan } from '../../shared/protocol.js';

// 값이 기준을 지나는 순간 한 번만 부른다 (이전 값 → 이번 값)
const crossedUp = (prev: number, cur: number, at: number) => prev < at && cur >= at;
const crossedDown = (prev: number, cur: number, at: number) => prev > at && cur <= at;

const LANDING_WINDOW_MS = 20_000; // 접지 후 이 시간 안에 스포일러가 펴지면 "Spoilers"

// 비행 데이터로 콜아웃 시점을 판단한다. 켜고 끄기(기체별 설정)는 호출하는 쪽에서 거른다.
export class CalloutEngine {
  private prev: FlightData | null = null;
  private prevPhase: FlightPhase | null = null;
  private fired = new Set<CalloutId>();
  private touchdownAt = 0;
  private prevTargetDiff: number | null = null;

  reset(): void {
    this.prev = null;
    this.prevPhase = null;
    this.fired.clear();
    this.prevTargetDiff = null;
  }

  update(d: FlightData, phase: FlightPhase, plan: RoutePlan | null, now = Date.now()): CalloutId[] {
    const p = this.prev;
    const out: CalloutId[] = [];
    const once = (id: CalloutId, cond: boolean) => {
      if (cond && !this.fired.has(id)) { this.fired.add(id); out.push(id); }
    };
    // 새 이륙·접근을 시작하면 해당 콜아웃을 다시 부를 수 있게 한다
    if (phase !== this.prevPhase) {
      if (phase === 'taxi' || phase === 'preflight') this.fired.clear();
      if (phase === 'approach') for (const id of ['hundredAbove', 'minimums', 'spoilers', 'kt70'] as const) this.fired.delete(id);
      if (phase === 'landed') this.touchdownAt = now;
    }
    if (p) {
      const to = plan?.prep.takeoff;
      if (phase === 'takeoff' && d.onGround) {
        once('kt100', crossedUp(p.ias, d.ias, 100));
        if (to?.v1) once('v1', crossedUp(p.ias, d.ias, to.v1));
        if (to?.vr) once('rotate', crossedUp(p.ias, d.ias, to.vr));
      }
      if ((phase === 'takeoff' || phase === 'climb') && !d.onGround) once('posClimb', d.vs > 300 && d.agl > 30);

      // 목표 고도 1000ft 전: 목표 쪽으로 움직일 때만
      if (!d.onGround && d.apAltTarget > 0) {
        const diff = d.apAltTarget - d.alt;
        const prevDiff = this.prevTargetDiff;
        if (prevDiff !== null && ((d.vs > 500 && crossedDown(prevDiff, diff, 1000)) || (d.vs < -500 && crossedUp(prevDiff, diff, -1000)))) {
          out.push('toGo1000');
        }
        this.prevTargetDiff = diff;
      } else {
        this.prevTargetDiff = null;
      }

      // 접근 최저 고도 (PREP의 MINIMUM, 기압 고도)
      const mda = plan?.prep.arr.minimum;
      if (mda && phase === 'approach' && d.vs < 0) {
        once('hundredAbove', crossedDown(p.alt, d.alt, mda + 100));
        once('minimums', crossedDown(p.alt, d.alt, mda));
      }

      if (phase === 'landed' && d.onGround) {
        if (now - this.touchdownAt < LANDING_WINDOW_MS) once('spoilers', crossedUp(p.spoilers, d.spoilers, 0.5));
        once('kt70', crossedDown(p.ias, d.ias, 70));
      }
    }
    this.prev = d;
    this.prevPhase = phase;
    return out;
  }
}
