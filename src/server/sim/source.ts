import { EventEmitter } from 'node:events';
import type { AircraftInfo, AutopilotState, Command, FlightData, SwitchValues } from '../../shared/protocol.js';
import type { AircraftAdapter, EventCall } from '../adapters/adapter.js';
import { createAdapter } from '../adapters/index.js';
import type { WasmState } from './mobiflight.js';

export interface SimSourceEvents {
  connection: [connected: boolean];
  aircraft: [info: AircraftInfo, apUnavailable: string | null];
  flight: [data: FlightData];
  autopilot: [state: AutopilotState | null];
  joystick: [device: number, button: number];
  wasm: [state: WasmState];
  switches: [values: SwitchValues];
  radio: [state: RadioState];
  callsign: [id: SimCallsign];
}

// MSFS 항공기 사용자 지정에 넣은 값 (비어 있을 수 있다)
export interface SimCallsign { airline: string; flight: string; tail: string }

// 관제에 쓰는 무전기·기압 값
export interface RadioState {
  com1Hz: number;       // COM1 사용 주파수
  squawk: string;       // 네 자리
  baroMb: number;       // 고도계 QNH 설정
  seaLevelMb: number;   // 실제 해면 기압
  magVar: number;       // 동편차 +
}

// 시뮬레이터 데이터 공급원 공통 동작 (SimConnect 실연결 / 모의 데이터).
// 기체가 바뀌면 어댑터를 고르고, UI 명령을 어댑터를 통해 이벤트로 바꿔 보낸다.
export abstract class SimSource extends EventEmitter<SimSourceEvents> {
  abstract readonly name: 'simconnect' | 'mock';
  abstract start(): void;
  abstract stop(): void;
  protected abstract sendEvent(event: string, value: number): void;
  // 어댑터가 필요로 하는 SimVar 구독을 (재)설정한다. null이면 구독 해제
  protected abstract subscribeAutopilot(adapter: AircraftAdapter | null): void;

  // MobiFlight WASM 모듈 상태와 계산기 코드 실행 (MCDU 키 입력에 쓴다)
  wasm: WasmState = 'offline';
  abstract execCalculator(code: string): boolean;

  protected adapter: AircraftAdapter | null = null;
  protected flight: FlightData | null = null;

  protected setAircraft(info: AircraftInfo): void {
    const { adapter, unavailable } = createAdapter(info);
    this.adapter = adapter;
    this.subscribeAutopilot(adapter);
    this.emit('aircraft', info, unavailable);
    if (!adapter) this.emit('autopilot', null);
  }

  protected setFlight(data: FlightData): void {
    const alt = this.adapter?.targetAltitude();
    if (alt !== undefined && Number.isFinite(alt)) data = { ...data, apAltTarget: alt };
    this.flight = data;
    this.emit('flight', data);
  }

  protected setAutopilotValues(values: Record<string, number>): void {
    if (this.adapter) this.emit('autopilot', this.adapter.update(values));
  }

  protected resetAircraft(): void {
    this.adapter = null;
    this.flight = null;
  }

  tuneCom1(hz: number): void {
    this.sendEvent('COM_RADIO_SET_HZ', Math.round(hz));
  }

  // 스쿼크는 BCD16 (4271 → 0x4271)
  setSquawk(code: string): void {
    if (/^[0-7]{4}$/.test(code)) this.sendEvent('XPNDR_SET', parseInt(code, 16));
  }

  execute(cmd: Command): void {
    const calls: EventCall[] =
      cmd.name === 'simrate'
        ? [{ event: cmd.dir > 0 ? 'SIM_RATE_INCR' : 'SIM_RATE_DECR' }]
        : this.adapter?.command(cmd, this.flight) ?? [];
    for (const c of calls) this.sendEvent(c.event, c.value ?? 0);
  }
}
