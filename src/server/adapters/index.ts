import type { AircraftInfo } from '../../shared/protocol.js';
import type { AircraftAdapter } from './adapter.js';
import { AsoboA320Adapter } from './asobo-a320.js';
import { FbwA32nxAdapter } from './fbw-a32nx.js';
import { GaAdapter } from './ga.js';

export type AdapterResult = { adapter: AircraftAdapter; unavailable: null } | { adapter: null; unavailable: string };

export function createAdapter(info: AircraftInfo): AdapterResult {
  switch (info.kind) {
    case 'asobo-a320':
      return { adapter: new AsoboA320Adapter(), unavailable: null };
    case 'fbw-a32nx':
      return { adapter: new FbwA32nxAdapter(), unavailable: null };
    case 'cessna':
      if (info.title.includes('152')) return { adapter: null, unavailable: 'Cessna 152에는 오토파일럿이 없습니다.' };
      return { adapter: new GaAdapter(), unavailable: null };
    default:
      // 그 밖의 기본 기체는 표준 AP 변수로 시도한다
      return { adapter: new GaAdapter(), unavailable: null };
  }
}
