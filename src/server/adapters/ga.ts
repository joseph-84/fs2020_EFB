import type { AutopilotState, Command, FlightData, ModeKey } from '../../shared/protocol.js';
import { AircraftAdapter, clamp, toDword, wrapHeading, type EventCall, type VarDef } from './adapter.js';

// Cessna 172 등 일반 기체 (KAP140 / G1000 형태). 표준 AP SimVar/이벤트만 사용한다.
const MODES: Array<{ key: ModeKey; label: string; var: string; event: string }> = [
  { key: 'ap', label: 'AP', var: 'AUTOPILOT MASTER', event: 'AP_MASTER' },
  { key: 'hdg', label: 'HDG', var: 'AUTOPILOT HEADING LOCK', event: 'AP_HDG_HOLD' },
  { key: 'nav', label: 'NAV', var: 'AUTOPILOT NAV1 LOCK', event: 'AP_NAV1_HOLD' },
  { key: 'apr', label: 'APR', var: 'AUTOPILOT APPROACH HOLD', event: 'AP_APR_HOLD' },
  { key: 'rev', label: 'REV', var: 'AUTOPILOT BACKCOURSE HOLD', event: 'AP_BC_HOLD' },
  { key: 'alt', label: 'ALT', var: 'AUTOPILOT ALTITUDE LOCK', event: 'AP_ALT_HOLD' }
];

export class GaAdapter extends AircraftAdapter {
  readonly vars: VarDef[] = [
    ['AUTOPILOT HEADING LOCK DIR', 'degrees'],
    ['AUTOPILOT ALTITUDE LOCK VAR', 'feet'],
    ['AUTOPILOT VERTICAL HOLD VAR', 'feet/minute'],
    ...MODES.map((m): VarDef => [m.var, 'bool'])
  ];

  parse(v: Record<string, number>): AutopilotState {
    return {
      layout: 'ga',
      values: {
        hdg: v['AUTOPILOT HEADING LOCK DIR'],
        alt: v['AUTOPILOT ALTITUDE LOCK VAR'],
        vs: v['AUTOPILOT VERTICAL HOLD VAR']
      },
      managed: {},
      modes: MODES.map((m) => ({ key: m.key, label: m.label, on: v[m.var] !== 0 }))
    };
  }

  command(cmd: Command, flight: FlightData | null): EventCall[] {
    switch (cmd.name) {
      case 'fcu.adjust': {
        const cur = this.current(cmd.target);
        if (cmd.target === 'hdg') return [{ event: 'HEADING_BUG_SET', value: this.remember('hdg', wrapHeading(cur + cmd.delta)) }];
        if (cmd.target === 'alt') {
          const step = Math.abs(cmd.delta) >= 1000 ? 1000 : 100;
          const alt = clamp(Math.round((cur + cmd.delta) / step) * step, 0, 20000);
          return [{ event: 'AP_ALT_VAR_SET_ENGLISH', value: this.remember('alt', alt) }];
        }
        if (cmd.target === 'vs') {
          const vs = clamp(Math.round((cur + cmd.delta) / 100) * 100, -2000, 2000);
          return [{ event: 'AP_VS_VAR_SET_ENGLISH', value: toDword(this.remember('vs', vs)) }];
        }
        return [];
      }
      case 'fcu.push':
        // GA 화면의 "V/S 0" 버튼
        if (cmd.target === 'vs') {
          this.remember('vs', 0);
          return [{ event: 'AP_VS_VAR_SET_ENGLISH', value: 0 }];
        }
        return [];
      case 'hdg.sync':
        return flight ? [{ event: 'HEADING_BUG_SET', value: this.remember('hdg', wrapHeading(flight.hdg)) }] : [];
      case 'mode.toggle': {
        const m = MODES.find((x) => x.key === cmd.mode);
        return m ? [{ event: m.event }] : [];
      }
      default:
        return [];
    }
  }
}
