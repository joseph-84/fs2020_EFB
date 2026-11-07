import type { FlightData, FlightPhase } from '../shared/protocol.js';

const CONFIRM_MS = 8000;           // 공중 단계 전환은 같은 판단이 이만큼 이어져야 확정 (일시적인 V/S 변화 무시)
const PARKED_RESET_MS = 5 * 60_000; // 착륙 후 이만큼 정지해 있으면 다음 비행 준비로 본다
const TELEPORT_NM = 5;             // 한 번에 이만큼 이동하면 새 비행(위치 이동)으로 본다

const AIRBORNE: FlightPhase[] = ['takeoff', 'climb', 'cruise', 'descent', 'approach'];

// 속도·고도·지면 상태로 비행 단계를 추정한다. 판단 순서는 PREFLIGHT → TAXI → TAKEOFF → … → LANDED.
export class PhaseDetector {
  private phase: FlightPhase = 'preflight';
  private candidate: FlightPhase | null = null;
  private candidateSince = 0;
  private stoppedSince = 0;
  // 착륙 후 활주로를 벗어날 만큼 감속했는지 (그 전의 고속 활주는 이륙이 아니다)
  private rolledOut = false;
  private last: FlightData | null = null;

  get current(): FlightPhase {
    return this.phase;
  }

  reset(): void {
    this.phase = 'preflight';
    this.candidate = null;
    this.last = null;
  }

  update(d: FlightData, now = Date.now()): FlightPhase {
    if (this.last && jumpNm(this.last, d) > TELEPORT_NM) this.reset();
    this.last = d;
    const next = d.onGround ? this.ground(d, now) : this.air(d);
    if (next === this.phase) {
      this.candidate = null;
    } else if (d.onGround || this.phase === 'takeoff' || next === 'approach') {
      // 지상 단계와 이륙 직후, 접근 진입은 바로 반영한다
      this.phase = next;
      this.candidate = null;
    } else if (next !== this.candidate) {
      this.candidate = next;
      this.candidateSince = now;
    } else if (now - this.candidateSince >= CONFIRM_MS) {
      this.phase = next;
      this.candidate = null;
    }
    return this.phase;
  }

  private ground(d: FlightData, now: number): FlightPhase {
    const p = this.phase;
    if (d.gs >= 1) this.stoppedSince = now;
    if (AIRBORNE.includes(p) && p !== 'takeoff') {
      this.rolledOut = false;
      return 'landed';
    }
    if (p === 'landed') {
      if (d.gs < 30) this.rolledOut = true;
      if (d.gs >= 40 && this.rolledOut) return 'takeoff';
      return now - this.stoppedSince >= PARKED_RESET_MS ? 'preflight' : 'landed';
    }
    if (d.gs >= 40) return 'takeoff';
    // 이륙 활주 중 감속(이륙 포기)은 TAXI로
    if (p === 'takeoff' || p === 'taxi' || d.gs >= 3) return 'taxi';
    return 'preflight';
  }

  private air(d: FlightData): FlightPhase {
    const p = this.phase;
    if (p === 'takeoff' && d.agl < 1500 && d.vs > -300) return 'takeoff';
    // 접근: 지면 3000ft 아래로 강하. 복행(상승)하기 전까지는 4000ft 아래에서 유지
    if (p === 'approach' && d.agl < 4000 && d.vs < 500) return 'approach';
    if (d.agl < 3000 && d.vs < -200 && p !== 'climb' && p !== 'takeoff') return 'approach';
    if (d.vs > 300) return 'climb';
    if (d.vs < -300) return 'descent';
    // 수평 비행: 상승 중 잠시 멈춘 것인지 구분하지 않고 CRUISE로 본다
    return p === 'takeoff' ? 'climb' : 'cruise';
  }
}

function jumpNm(a: FlightData, b: FlightData): number {
  const toRad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toRad;
  const dLon = (b.lon - a.lon) * toRad * Math.cos(((a.lat + b.lat) / 2) * toRad);
  return Math.sqrt(dLat * dLat + dLon * dLon) * 3440.065;
}
