import type { AutopilotState, Command, FcuTarget, FlightData, ModeKey } from '../../shared/protocol.js';
import { AircraftAdapter, clamp, toDword, wrapHeading, type EventCall, type VarDef } from './adapter.js';

// 기본(Asobo) A320neo. 표준 AP SimVar/이벤트 + slot index(1=선택, 2=관리)로 FCU를 다룬다.
// 실기 검증 필요 항목은 TESTING.md 참고.
const SLOT_SELECTED = 1;
const SLOT_MANAGED = 2;

const SLOT: Record<FcuTarget, { var: string; event: string }> = {
  spd: { var: 'AUTOPILOT SPEED SLOT INDEX', event: 'SPEED_SLOT_INDEX_SET' },
  hdg: { var: 'AUTOPILOT HEADING SLOT INDEX', event: 'HEADING_SLOT_INDEX_SET' },
  alt: { var: 'AUTOPILOT ALTITUDE SLOT INDEX', event: 'ALTITUDE_SLOT_INDEX_SET' },
  vs: { var: 'AUTOPILOT VS SLOT INDEX', event: 'VS_SLOT_INDEX_SET' }
};

const MODES: Array<{ key: ModeKey; label: string; var?: string; event?: string }> = [
  { key: 'loc', label: 'LOC', var: 'AUTOPILOT NAV1 LOCK', event: 'AP_LOC_HOLD' },
  { key: 'ap1', label: 'AP1', var: 'AUTOPILOT MASTER', event: 'AP_MASTER' },
  { key: 'ap2', label: 'AP2' },
  { key: 'athr', label: 'A/THR', var: 'AUTOPILOT THROTTLE ARM', event: 'AUTO_THROTTLE_ARM' },
  { key: 'exped', label: 'EXPED' },
  { key: 'appr', label: 'APPR', var: 'AUTOPILOT APPROACH HOLD', event: 'AP_APR_HOLD' }
];

export class AsoboA320Adapter extends AircraftAdapter {
  readonly vars: VarDef[] = [
    ['AUTOPILOT AIRSPEED HOLD VAR', 'knots'],
    ['AUTOPILOT HEADING LOCK DIR', 'degrees'],
    ['AUTOPILOT ALTITUDE LOCK VAR', 'feet'],
    ['AUTOPILOT VERTICAL HOLD VAR', 'feet/minute'],
    ...Object.values(SLOT).map((s): VarDef => [s.var, 'number']),
    ...MODES.filter((m) => m.var).map((m): VarDef => [m.var!, 'bool'])
  ];

  parse(v: Record<string, number>): AutopilotState {
    const managed = (t: FcuTarget) => v[SLOT[t].var] === SLOT_MANAGED;
    return {
      layout: 'airbus',
      values: {
        spd: v['AUTOPILOT AIRSPEED HOLD VAR'],
        hdg: v['AUTOPILOT HEADING LOCK DIR'],
        alt: v['AUTOPILOT ALTITUDE LOCK VAR'],
        vs: v['AUTOPILOT VERTICAL HOLD VAR']
      },
      managed: { spd: managed('spd'), hdg: managed('hdg'), alt: managed('alt'), vs: managed('vs') },
      modes: MODES.map((m) => ({ key: m.key, label: m.label, on: m.var ? v[m.var] !== 0 : null }))
    };
  }

  command(cmd: Command, _flight: FlightData | null): EventCall[] {
    switch (cmd.name) {
      case 'fcu.adjust':
        return [this.adjust(cmd.target, cmd.delta)];
      case 'fcu.push':
        if (cmd.target === 'vs') {
          // V/S PUSH = 레벨 오프
          this.remember('vs', 0);
          return [{ event: 'AP_VS_VAR_SET_ENGLISH', value: 0 }, { event: 'AP_VS_ON' }];
        }
        return [{ event: SLOT[cmd.target].event, value: SLOT_MANAGED }];
      case 'fcu.pull':
        if (cmd.target === 'vs') return [{ event: SLOT.vs.event, value: SLOT_SELECTED }, { event: 'AP_VS_ON' }];
        return [{ event: SLOT[cmd.target].event, value: SLOT_SELECTED }];
      case 'mode.toggle': {
        const m = MODES.find((x) => x.key === cmd.mode);
        return m?.event ? [{ event: m.event }] : [];
      }
      default:
        return [];
    }
  }

  private adjust(target: FcuTarget, delta: number): EventCall {
    const cur = this.current(target);
    switch (target) {
      case 'spd':
        return { event: 'AP_SPD_VAR_SET', value: this.remember('spd', clamp(Math.round(cur + delta), 100, 399)) };
      case 'hdg':
        return { event: 'HEADING_BUG_SET', value: this.remember('hdg', wrapHeading(cur + delta)) };
      case 'alt': {
        // 1000 단위 조작 시 천 단위로 맞춘다 (FCU 동작과 동일)
        const step = Math.abs(delta) >= 1000 ? 1000 : 100;
        const alt = clamp(Math.round((cur + delta) / step) * step, 100, 49000);
        return { event: 'AP_ALT_VAR_SET_ENGLISH', value: this.remember('alt', alt) };
      }
      case 'vs': {
        const vs = clamp(Math.round((cur + delta) / 100) * 100, -6000, 6000);
        return { event: 'AP_VS_VAR_SET_ENGLISH', value: toDword(this.remember('vs', vs)) };
      }
    }
  }
}
