import type { AutopilotState, Command, FcuTarget, FlightData, ModeKey } from '../../shared/protocol.js';
import { AircraftAdapter, type EventCall, type VarDef } from './adapter.js';

// FlyByWire A32NX. FCU 상태는 L:Var로 읽고, 조작은 A32NX.FCU_* 커스텀 이벤트로 보낸다.
// 값을 직접 지정하지 않고 실제 노브처럼 INC/DEC를 반복해서 보낸다 (연속 터치에도 누락이 없다).
// 실기 검증 필요 항목은 TESTING.md 6장 참고.
const L = {
  spd: 'L:A32NX_AUTOPILOT_SPEED_SELECTED',
  spdDashes: 'L:A32NX_FCU_SPD_MANAGED_DASHES',
  spdDot: 'L:A32NX_FCU_SPD_MANAGED_DOT',
  hdg: 'L:A32NX_AUTOPILOT_HEADING_SELECTED',
  hdgDashes: 'L:A32NX_FCU_HDG_MANAGED_DASHES',
  hdgDot: 'L:A32NX_FCU_HDG_MANAGED_DOT',
  alt: 'AUTOPILOT ALTITUDE LOCK VAR:3',
  altManaged: 'L:A32NX_FCU_ALT_MANAGED',
  altInc1000: 'L:A32NX_FCU_ALT_INCREMENT_1000',
  vs: 'L:A32NX_AUTOPILOT_VS_SELECTED',
  vsManaged: 'L:A32NX_FCU_VS_MANAGED'
} as const;

const EVENT: Record<FcuTarget, string> = {
  spd: 'A32NX.FCU_SPD',
  hdg: 'A32NX.FCU_HDG',
  alt: 'A32NX.FCU_ALT',
  vs: 'A32NX.FCU_VS'
};

// 노브 한 칸의 변화량 (ALT는 FCU의 100/1000 설정을 따른다)
const DETENT: Record<Exclude<FcuTarget, 'alt'>, number> = { spd: 1, hdg: 1, vs: 100 };
const MAX_CLICKS = 20;
const INC_PENDING_MS = 700;

const MODES: Array<{ key: ModeKey; label: string; var: string; event: string; on?: (v: number) => boolean }> = [
  { key: 'loc', label: 'LOC', var: 'L:A32NX_FCU_LOC_MODE_ACTIVE', event: 'A32NX.FCU_LOC_PUSH' },
  { key: 'ap1', label: 'AP1', var: 'L:A32NX_AUTOPILOT_1_ACTIVE', event: 'A32NX.FCU_AP_1_PUSH' },
  { key: 'ap2', label: 'AP2', var: 'L:A32NX_AUTOPILOT_2_ACTIVE', event: 'A32NX.FCU_AP_2_PUSH' },
  // 0 = 꺼짐, 1 = 무장, 2 = 작동. FCU 버튼 불빛은 무장·작동 모두 켜진다
  { key: 'athr', label: 'A/THR', var: 'L:A32NX_AUTOTHRUST_STATUS', event: 'A32NX.FCU_ATHR_PUSH', on: (v) => v > 0 },
  { key: 'exped', label: 'EXPED', var: 'L:A32NX_FMA_EXPEDITE_MODE', event: 'A32NX.FCU_EXPED_PUSH' },
  { key: 'appr', label: 'APPR', var: 'L:A32NX_FCU_APPR_MODE_ACTIVE', event: 'A32NX.FCU_APPR_PUSH' }
];

export class FbwA32nxAdapter extends AircraftAdapter {
  readonly vars: VarDef[] = [
    [L.spd, 'number'],
    [L.spdDashes, 'bool'],
    [L.spdDot, 'bool'],
    [L.hdg, 'number'],
    [L.hdgDashes, 'bool'],
    [L.hdgDot, 'bool'],
    [L.alt, 'feet'],
    [L.altManaged, 'bool'],
    [L.altInc1000, 'bool'],
    [L.vs, 'number'],
    [L.vsManaged, 'bool'],
    ...MODES.map((m): VarDef => [m.var, 'number'])
  ];

  private inc1000 = false;
  // 증분 전환 직후 L:Var가 갱신되기 전에 다시 누르면 전환을 한 번 더 보내지 않도록 잠시 기억한다
  private incPending: { value: boolean; until: number } | null = null;

  parse(v: Record<string, number>): AutopilotState {
    this.inc1000 = v[L.altInc1000] !== 0;
    // FBW는 dashes 상태일 때 선택값을 -1로 둔다
    const sel = (x: number) => (x >= 0 ? x : NaN);
    return {
      layout: 'airbus',
      values: { spd: sel(v[L.spd]), hdg: sel(v[L.hdg]), alt: v[L.alt], vs: v[L.vs] },
      managed: {
        spd: v[L.spdDashes] !== 0 || v[L.spdDot] !== 0,
        hdg: v[L.hdgDashes] !== 0 || v[L.hdgDot] !== 0,
        alt: v[L.altManaged] !== 0,
        vs: v[L.vsManaged] !== 0
      },
      modes: MODES.map((m) => ({ key: m.key, label: m.label, on: m.on ? m.on(v[m.var]) : v[m.var] !== 0 }))
    };
  }

  command(cmd: Command, _flight: FlightData | null): EventCall[] {
    switch (cmd.name) {
      case 'fcu.adjust':
        return this.adjust(cmd.target, cmd.delta);
      case 'fcu.push':
        return [{ event: `${EVENT[cmd.target]}_PUSH` }];
      case 'fcu.pull':
        return [{ event: `${EVENT[cmd.target]}_PULL` }];
      case 'mode.toggle': {
        const m = MODES.find((x) => x.key === cmd.mode);
        return m ? [{ event: m.event }] : [];
      }
      default:
        return [];
    }
  }

  private adjust(target: FcuTarget, delta: number): EventCall[] {
    const calls: EventCall[] = [];
    let detent: number;
    if (target === 'alt') {
      // EFB의 STEP 100/1000 선택을 FCU의 100/1000 스위치에 맞춘다
      const want1000 = Math.abs(delta) >= 1000;
      if (this.altInc1000() !== want1000) {
        calls.push({ event: 'A32NX.FCU_ALT_INCREMENT_TOGGLE' });
        this.incPending = { value: want1000, until: Date.now() + INC_PENDING_MS };
      }
      detent = want1000 ? 1000 : 100;
    } else {
      detent = DETENT[target];
    }
    const clicks = Math.min(MAX_CLICKS, Math.max(1, Math.round(Math.abs(delta) / detent)));
    const event = `${EVENT[target]}_${delta > 0 ? 'INC' : 'DEC'}`;
    for (let i = 0; i < clicks; i++) calls.push({ event });
    return calls;
  }

  private altInc1000(): boolean {
    if (this.incPending && Date.now() < this.incPending.until) return this.incPending.value;
    return this.inc1000;
  }
}
