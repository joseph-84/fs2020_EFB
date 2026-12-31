import {
  open,
  Protocol,
  SimConnectConstants,
  SimConnectDataType,
  SimConnectPeriod,
  DataRequestFlag,
  EventFlag,
  NotificationPriority,
  type SimConnectConnection
} from 'node-simconnect';
import { classifyAircraft } from '../aircraft.js';
import type { AircraftAdapter, VarDef } from '../adapters/adapter.js';
import { FBW_SWITCH_VARS, SWITCH_VARS, type FlightData, type SwitchValues } from '../../shared/protocol.js';
import { MobiFlightWasm } from './mobiflight.js';
import { SimSource } from './source.js';

const APP_NAME = 'Tablet EFB Bridge';
const RETRY_MS = 5000;
const LB_TO_KG = 0.45359237;

enum Def { Flight = 1, Title = 2, Autopilot = 3, Switches = 4, FbwSwitches = 5, Radio = 6, Callsign = 7 }
enum Req { Flight = 1, Title = 2, Autopilot = 3, Switches = 4, FbwSwitches = 5, Radio = 6, Callsign = 7 }

// 조이스틱 버튼 (체크리스트 다음 항목). 조이스틱 4개 × 버튼 32개를 모두 받아 두고 설정된 버튼만 쓴다.
// maskable=false라 버튼은 시뮬레이터에서도 원래대로 동작한다
const JOY_DEVICES = 4;
const JOY_BUTTONS = 32;
const JOY_EVENT_BASE = 1000;
const JOY_GROUP = 1;

// [SimVar 이름, 단위, FlightData 키] — 순서대로 FLOAT64로 읽는다
const FLIGHT_VARS: Array<[string, string, keyof FlightData]> = [
  ['AIRSPEED INDICATED', 'knots', 'ias'],
  ['AIRSPEED MACH', 'mach', 'mach'],
  ['GROUND VELOCITY', 'knots', 'gs'],
  ['INDICATED ALTITUDE', 'feet', 'alt'],
  ['VERTICAL SPEED', 'feet per minute', 'vs'],
  ['PLANE HEADING DEGREES MAGNETIC', 'degrees', 'hdg'],
  ['GPS GROUND MAGNETIC TRACK', 'degrees', 'trk'],
  ['GPS GROUND TRUE TRACK', 'degrees', 'trkTrue'],
  ['AMBIENT WIND DIRECTION', 'degrees', 'windDir'],
  ['AMBIENT WIND VELOCITY', 'knots', 'windSpd'],
  ['FUEL TOTAL QUANTITY WEIGHT', 'pounds', 'fuelKg'],
  ['AUTOPILOT ALTITUDE LOCK VAR', 'feet', 'apAltTarget'],
  ['SIMULATION RATE', 'number', 'simRate'],
  ['SIM ON GROUND', 'bool', 'onGround'],
  ['ZULU TIME', 'seconds', 'zuluSec'],
  ['PLANE ALT ABOVE GROUND', 'feet', 'agl'],
  ['PLANE LATITUDE', 'degrees', 'lat'],
  ['PLANE LONGITUDE', 'degrees', 'lon'],
  ['SPOILERS HANDLE POSITION', 'percent over 100', 'spoilers']
];

// 관제(ATC 탭)용 무전기·기압. RadioState로 바꿔 넘긴다
const RADIO_VARS: Array<[string, string]> = [
  ['COM ACTIVE FREQUENCY:1', 'MHz'],
  ['TRANSPONDER CODE:1', 'number'],
  ['KOHLSMAN SETTING MB:1', 'millibars'],
  ['SEA LEVEL PRESSURE', 'millibars'],
  ['MAGVAR', 'degrees']
];

// MSFS에 SimConnect로 접속한다. 시뮬레이터가 꺼져 있으면 주기적으로 재접속을 시도한다.
export class SimConnectSource extends SimSource {
  readonly name = 'simconnect';
  private handle: SimConnectConnection | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private stopped = false;
  private apVars: VarDef[] = [];
  private eventIds = new Map<string, number>();
  private nextEventId = 1;
  private mf: MobiFlightWasm | null = null;

  start(): void {
    this.stopped = false;
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.handle?.close();
    this.handle = null;
  }

  private async connect(): Promise<void> {
    try {
      const { recvOpen, handle } = await open(APP_NAME, Protocol.KittyHawk);
      console.log(`[simconnect] 연결됨: ${recvOpen.applicationName}`);
      this.handle = handle;
      this.eventIds.clear();
      this.setup(handle);
      this.emit('connection', true);
      this.mf = new MobiFlightWasm(handle, (s) => { this.wasm = s; this.emit('wasm', s); });
      this.wasm = this.mf.state;
      this.emit('wasm', this.wasm);
    } catch (err) {
      console.log(`[simconnect] 연결 실패, ${RETRY_MS / 1000}초 후 재시도: ${(err as Error).message}`);
      this.scheduleRetry();
    }
  }

  private scheduleRetry(): void {
    if (this.stopped) return;
    this.retryTimer = setTimeout(() => void this.connect(), RETRY_MS);
  }

  private onDisconnected(reason: string): void {
    if (!this.handle) return;
    console.log(`[simconnect] 연결 끊김 (${reason})`);
    this.handle = null;
    this.mf?.dispose();
    this.mf = null;
    this.wasm = 'offline';
    this.emit('wasm', 'offline');
    this.resetAircraft();
    this.emit('connection', false);
    this.scheduleRetry();
  }

  protected subscribeAutopilot(adapter: AircraftAdapter | null): void {
    const handle = this.handle;
    if (!handle) return;
    handle.clearDataDefinition(Def.Autopilot);
    this.apVars = adapter ? adapter.vars : [];
    if (!adapter) {
      handle.requestDataOnSimObject(Req.Autopilot, Def.Autopilot, SimConnectConstants.OBJECT_ID_USER, SimConnectPeriod.NEVER);
      return;
    }
    for (const [name, unit] of this.apVars) {
      handle.addToDataDefinition(Def.Autopilot, name, unit, SimConnectDataType.FLOAT64);
    }
    handle.requestDataOnSimObject(Req.Autopilot, Def.Autopilot, SimConnectConstants.OBJECT_ID_USER,
      SimConnectPeriod.SIM_FRAME, DataRequestFlag.DATA_REQUEST_FLAG_DEFAULT, 0, 6);
  }

  protected sendEvent(event: string, value: number): void {
    const handle = this.handle;
    if (!handle) return;
    let id = this.eventIds.get(event);
    if (id === undefined) {
      id = this.nextEventId++;
      handle.mapClientEventToSimEvent(id, event);
      this.eventIds.set(event, id);
    }
    handle.transmitClientEvent(SimConnectConstants.OBJECT_ID_USER, id, value,
      NotificationPriority.HIGHEST, EventFlag.EVENT_FLAG_GROUPID_IS_PRIORITY);
  }

  execCalculator(code: string): boolean {
    return this.mf?.exec(code) ?? false;
  }

  private setupJoystick(handle: SimConnectConnection): void {
    try {
      for (let dev = 0; dev < JOY_DEVICES; dev++) {
        for (let btn = 0; btn < JOY_BUTTONS; btn++) {
          const id = JOY_EVENT_BASE + dev * JOY_BUTTONS + btn;
          handle.mapClientEventToSimEvent(id);
          handle.addClientEventToNotificationGroup(JOY_GROUP, id, false);
          handle.mapInputEventToClientEvent(JOY_GROUP, `joystick:${dev}:button:${btn}`, id);
        }
      }
      handle.setNotificationGroupPriority(JOY_GROUP, NotificationPriority.HIGHEST);
      handle.setInputGroupState(JOY_GROUP, true);
    } catch (e) {
      console.warn('[simconnect] 조이스틱 버튼 등록 실패:', (e as Error).message);
    }
  }

  private stdSwitches: SwitchValues | null = null;
  private fbwSwitches: SwitchValues | null = null;

  private requestFbwSwitches(handle: SimConnectConnection, on: boolean): void {
    if (!on) this.fbwSwitches = null;
    try {
      handle.requestDataOnSimObject(Req.FbwSwitches, Def.FbwSwitches, SimConnectConstants.OBJECT_ID_USER,
        on ? SimConnectPeriod.SECOND : SimConnectPeriod.NEVER, DataRequestFlag.DATA_REQUEST_FLAG_CHANGED);
    } catch (e) {
      console.warn('[simconnect] FBW 스위치 요청 실패:', (e as Error).message);
    }
  }

  private setup(handle: SimConnectConnection): void {
    for (const [name, unit] of FLIGHT_VARS) {
      handle.addToDataDefinition(Def.Flight, name, unit, SimConnectDataType.FLOAT64);
    }
    for (const [name, unit] of RADIO_VARS) {
      handle.addToDataDefinition(Def.Radio, name, unit, SimConnectDataType.FLOAT64);
    }
    handle.addToDataDefinition(Def.Title, 'TITLE', null, SimConnectDataType.STRING256);
    handle.addToDataDefinition(Def.Callsign, 'ATC AIRLINE', null, SimConnectDataType.STRING64);
    handle.addToDataDefinition(Def.Callsign, 'ATC FLIGHT NUMBER', null, SimConnectDataType.STRING8);
    handle.addToDataDefinition(Def.Callsign, 'ATC ID', null, SimConnectDataType.STRING32);
    // 체크리스트 자동 체크용 스위치: 1초마다, 바뀔 때만
    for (const [, name, unit] of SWITCH_VARS) {
      handle.addToDataDefinition(Def.Switches, name, unit, SimConnectDataType.FLOAT64);
    }
    // FBW 전용 L:Var는 따로 정의해 FBW일 때만 요청한다 (다른 기체에서 0으로 읽혀 잘못 체크되지 않게)
    for (const [, name, unit] of FBW_SWITCH_VARS) {
      handle.addToDataDefinition(Def.FbwSwitches, name, unit, SimConnectDataType.FLOAT64);
    }

    // 비행 데이터: 매 sim frame 중 6프레임마다 (약 5~10Hz)
    handle.requestDataOnSimObject(Req.Flight, Def.Flight, SimConnectConstants.OBJECT_ID_USER,
      SimConnectPeriod.SIM_FRAME, DataRequestFlag.DATA_REQUEST_FLAG_DEFAULT, 0, 6);
    handle.requestDataOnSimObject(Req.Switches, Def.Switches, SimConnectConstants.OBJECT_ID_USER,
      SimConnectPeriod.SECOND, DataRequestFlag.DATA_REQUEST_FLAG_CHANGED);
    handle.requestDataOnSimObject(Req.Radio, Def.Radio, SimConnectConstants.OBJECT_ID_USER,
      SimConnectPeriod.SECOND, DataRequestFlag.DATA_REQUEST_FLAG_CHANGED);
    handle.requestDataOnSimObject(Req.Callsign, Def.Callsign, SimConnectConstants.OBJECT_ID_USER,
      SimConnectPeriod.SECOND, DataRequestFlag.DATA_REQUEST_FLAG_CHANGED);
    // 기체 이름: 바뀔 때만
    handle.requestDataOnSimObject(Req.Title, Def.Title, SimConnectConstants.OBJECT_ID_USER,
      SimConnectPeriod.SECOND, DataRequestFlag.DATA_REQUEST_FLAG_CHANGED);

    this.setupJoystick(handle);
    handle.on('event', (ev) => {
      const id = ev.clientEventId - JOY_EVENT_BASE;
      if (id >= 0 && id < JOY_DEVICES * JOY_BUTTONS) this.emit('joystick', Math.floor(id / JOY_BUTTONS), id % JOY_BUTTONS);
    });

    handle.on('simObjectData', (recv) => {
      try {
        if (recv.requestID === Req.Flight) {
          const out = {} as Record<keyof FlightData, number>;
          for (const [, , key] of FLIGHT_VARS) out[key] = recv.data.readFloat64();
          this.setFlight({ ...out, fuelKg: out.fuelKg * LB_TO_KG, onGround: out.onGround !== 0 });
        } else if (recv.requestID === Req.Autopilot) {
          const v: Record<string, number> = {};
          for (const [name] of this.apVars) v[name] = recv.data.readFloat64();
          this.setAutopilotValues(v);
        } else if (recv.requestID === Req.Switches) {
          const v: SwitchValues = {};
          for (const [key] of SWITCH_VARS) v[key] = recv.data.readFloat64();
          this.stdSwitches = v;
          this.emit('switches', { ...v, ...(this.fbwSwitches ?? {}) });
        } else if (recv.requestID === Req.FbwSwitches) {
          const v: SwitchValues = {};
          for (const [key] of FBW_SWITCH_VARS) v[key] = recv.data.readFloat64();
          this.fbwSwitches = v;
          this.emit('switches', { ...(this.stdSwitches ?? {}), ...v });
        } else if (recv.requestID === Req.Radio) {
          const [com, xpdr, baroMb, seaLevelMb, magVar] = RADIO_VARS.map(() => recv.data.readFloat64());
          this.emit('radio', { com1Hz: Math.round(com * 1e6), squawk: String(Math.round(xpdr)).padStart(4, '0'), baroMb, seaLevelMb, magVar });
        } else if (recv.requestID === Req.Callsign) {
          const id = { airline: recv.data.readString64(), flight: recv.data.readString8(), tail: recv.data.readString32() };
          console.log(`[simconnect] 콜사인: 항공사 "${id.airline}" · 편명 "${id.flight}" · 등록번호 "${id.tail}"`);
          this.emit('callsign', id);
        } else if (recv.requestID === Req.Title) {
          const info = classifyAircraft(recv.data.readString256());
          console.log(`[simconnect] 기체: ${info.title} (${info.kind})`);
          this.requestFbwSwitches(handle, info.kind === 'fbw-a32nx');
          this.setAircraft(info);
        }
      } catch (err) {
        // 기체 전환 직후 이전 정의의 데이터가 도착하면 길이가 맞지 않을 수 있다
        console.warn('[simconnect] 데이터 해석 실패:', (err as Error).message);
      }
    });
    handle.on('exception', (ex) => console.warn('[simconnect] exception', ex));
    handle.on('quit', () => this.onDisconnected('시뮬레이터 종료'));
    handle.on('close', () => this.onDisconnected('소켓 닫힘'));
    handle.on('error', (err) => console.warn('[simconnect] error', err.message));
  }
}
