import type { AutopilotState, Command, FcuTarget, FlightData } from '../../shared/protocol.js';

// [SimVar 이름, 단위]
export type VarDef = [name: string, unit: string];

export interface EventCall {
  event: string;
  value?: number;
}

const PENDING_MS = 700;

// 기체별 오토파일럿 어댑터.
// UI의 공통 명령(Command)을 기체에 맞는 SimConnect 이벤트로 바꾸고,
// 구독한 SimVar 값을 공통 AutopilotState로 바꾼다.
export abstract class AircraftAdapter {
  abstract readonly vars: VarDef[];
  abstract parse(v: Record<string, number>): AutopilotState;
  abstract command(cmd: Command, flight: FlightData | null): EventCall[];

  protected state: AutopilotState | null = null;
  // 연속 터치 시 SimVar 갱신(약 100ms)보다 빨리 누르면 증가분이 사라지므로 마지막 설정값을 잠시 기억한다
  private pending: Partial<Record<FcuTarget, { value: number; until: number }>> = {};

  update(v: Record<string, number>): AutopilotState {
    this.state = this.parse(v);
    return this.state;
  }

  // FLIGHT 탭의 목표 고도. 기체마다 FCU 고도 변수가 달라서 어댑터 값을 우선한다
  targetAltitude(): number | undefined {
    return this.state?.values.alt;
  }

  protected current(target: FcuTarget): number {
    const p = this.pending[target];
    if (p && Date.now() < p.until) return p.value;
    return this.state?.values[target] ?? 0;
  }

  protected remember(target: FcuTarget, value: number): number {
    this.pending[target] = { value, until: Date.now() + PENDING_MS };
    return value;
  }
}

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

// 1~360 범위로 감싼다 (0° 대신 360°)
export const wrapHeading = (deg: number) => {
  const h = ((Math.round(deg) % 360) + 360) % 360;
  return h === 0 ? 360 : h;
};

// SimConnect 이벤트 데이터는 DWORD이므로 음수는 2의 보수로 넘긴다
export const toDword = (n: number) => Math.round(n) >>> 0;
