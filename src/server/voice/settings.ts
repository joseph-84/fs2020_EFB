import { readFile, writeFile } from 'node:fs/promises';
import type { AircraftKind, CalloutId, VoiceFamily, VoiceSettings } from '../../shared/protocol.js';

// FBW·기본 A320은 Hundred above / Minimums를 기체가 직접 불러 주므로 기본으로 끈다.
// Cessna는 V1·100kt가 맞지 않으므로 끈다.
export const DEFAULT_VOICE: VoiceSettings = {
  enabled: true,
  volume: 80,
  callouts: {
    airbus: { hundredAbove: false, minimums: false },
    ga: { kt100: false, v1: false, spoilers: false, kt70: false }
  },
  joystick: null
};

export const familyOf = (kind: AircraftKind | undefined): VoiceFamily => (kind === 'cessna' ? 'ga' : 'airbus');

export const isOn = (s: VoiceSettings, family: VoiceFamily, id: CalloutId) => s.enabled && s.callouts[family][id] !== false;

export async function loadVoice(file: string): Promise<VoiceSettings> {
  try {
    const saved = JSON.parse(await readFile(file, 'utf8')) as Partial<VoiceSettings>;
    return mergeVoice(DEFAULT_VOICE, saved);
  } catch {
    return structuredClone(DEFAULT_VOICE);
  }
}

export async function saveVoice(file: string, s: VoiceSettings): Promise<void> {
  await writeFile(file, JSON.stringify(s, null, 2));
}

// UI에서 온 일부 설정을 합친다 (값 검증 포함)
export function mergeVoice(base: VoiceSettings, patch: Partial<VoiceSettings>): VoiceSettings {
  const out = structuredClone(base);
  if (typeof patch.enabled === 'boolean') out.enabled = patch.enabled;
  if (typeof patch.volume === 'number' && Number.isFinite(patch.volume)) out.volume = Math.min(100, Math.max(0, Math.round(patch.volume)));
  for (const fam of ['airbus', 'ga'] as const) {
    const c = patch.callouts?.[fam];
    if (c && typeof c === 'object') for (const [k, v] of Object.entries(c)) if (typeof v === 'boolean') out.callouts[fam][k as CalloutId] = v;
  }
  if (patch.joystick === null) out.joystick = null;
  else if (patch.joystick && Number.isInteger(patch.joystick.device) && Number.isInteger(patch.joystick.button)) out.joystick = patch.joystick;
  return out;
}
