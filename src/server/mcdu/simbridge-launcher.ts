import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// SimBridge가 꺼져 있으면 켠다.
// - FBW 기체를 탈 때만 켠다 (기본 A320·Cessna는 SimBridge를 쓰지 않는다)
// - SimBridge 주소가 이 PC(127.0.0.1 / localhost)일 때만 켠다
// - 실행 파일은 FlyByWire Installer와 같은 방식으로 찾는다:
//   <설치 프로그램의 설치 위치>\flybywire-externaltools-simbridge\fbw-simbridge.exe, 인자 --hide
//   (flybywiresim/installer data.ts·BackgroundServices.ts)
// - 켜도 안 뜨면 계속 켜지 않는다 (90초 간격, 최대 3번)

const SIMBRIDGE_DIR = 'flybywire-externaltools-simbridge';
const SIMBRIDGE_EXE = 'fbw-simbridge.exe';
const CHECK_MS = 15000;
const RETRY_MS = 90000;
const MAX_TRIES = 3;

export interface LauncherOptions {
  addr: string;              // 주소:포트 (예: 127.0.0.1:8380)
  exe?: string;              // --simbridge-exe=경로 로 직접 지정
  isUp: () => boolean;       // SimBridge 웹소켓에 접속 중인지
}

export function isLocalAddr(addr: string): boolean {
  const host = addr.replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

function readJson(path: string): unknown {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; }
}

function get(obj: unknown, path: string): string | null {
  let cur: unknown = obj;
  for (const k of path.split('.')) {
    if (!cur || typeof cur !== 'object') return null;
    cur = (cur as Record<string, unknown>)[k];
  }
  return typeof cur === 'string' && cur ? cur : null;
}

// UserCfg.opt의 InstalledPackagesPath "D:\MSFS" → D:\MSFS\Community
function communityFromUserCfg(path: string): string | null {
  try {
    const m = /^\s*InstalledPackagesPath\s+"([^"]+)"/m.exec(readFileSync(path, 'utf8'));
    return m ? join(m[1], 'Community') : null;
  } catch { return null; }
}

// SimBridge 실행 파일을 찾을 후보 폴더 (앞쪽이 우선)
export function simBridgeCandidates(env: NodeJS.ProcessEnv = process.env): string[] {
  const dirs: (string | null)[] = [];
  const appData = env.APPDATA;
  const localAppData = env.LOCALAPPDATA;
  if (appData) {
    // FlyByWire Installer 설정 (electron-store). 예전 버전 키도 본다
    for (const app of ['FlyByWire Installer', 'fbw-installer']) {
      const cfg = readJson(join(appData, app, 'config.json'));
      if (!cfg) continue;
      dirs.push(
        get(cfg, 'mainSettings.simulator.msfs2020.installPath'),
        get(cfg, 'mainSettings.installPath'),
        get(cfg, 'mainSettings.simulator.msfs2020.communityPath'),
        get(cfg, 'mainSettings.msfsCommunityPath')
      );
    }
    dirs.push(communityFromUserCfg(join(appData, 'Microsoft Flight Simulator', 'UserCfg.opt')));           // Steam
  }
  if (localAppData) {
    dirs.push(communityFromUserCfg(join(localAppData, 'Packages', 'Microsoft.FlightSimulator_8wekyb3d8bbwe', 'LocalCache', 'UserCfg.opt'))); // MS Store
  }
  const out: string[] = [];
  for (const d of dirs) {
    if (!d) continue;
    const exe = join(d, SIMBRIDGE_DIR, SIMBRIDGE_EXE);
    if (!out.includes(exe)) out.push(exe);
  }
  return out;
}

export function findSimBridgeExe(explicit?: string, env: NodeJS.ProcessEnv = process.env): string | null {
  if (explicit) return existsSync(explicit) ? explicit : null;
  return simBridgeCandidates(env).find((p) => existsSync(p)) ?? null;
}

async function healthy(addr: string): Promise<boolean> {
  try {
    const res = await fetch(`http://${addr}/health`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch { return false; }
}

export class SimBridgeLauncher {
  private wanted = false;
  private timer: NodeJS.Timeout | null = null;
  private lastTry = 0;
  private tries = 0;
  private busy = false;
  private warned = false;

  constructor(private readonly opt: LauncherOptions) {
    if (!isLocalAddr(opt.addr)) {
      console.log(`[simbridge] 주소가 다른 PC(${opt.addr})라 자동으로 켜지 않습니다`);
      return;
    }
    this.timer = setInterval(() => void this.check(), CHECK_MS);
  }

  // 기체가 바뀔 때 부른다. FBW면 SimBridge가 켜져 있도록 지킨다
  setWanted(on: boolean): void {
    if (on === this.wanted) return;
    this.wanted = on;
    if (on) { this.tries = 0; void this.check(); }
  }

  private async check(): Promise<void> {
    if (this.opt.isUp()) { this.tries = 0; return; }   // 켜져 있으면 다음에 꺼질 때 다시 3번
    if (!this.wanted || this.busy) return;
    if (this.tries >= MAX_TRIES || Date.now() - this.lastTry < RETRY_MS) return;
    this.busy = true;
    try {
      if (await healthy(this.opt.addr)) return;   // 켜졌는데 웹소켓만 아직
      const exe = findSimBridgeExe(this.opt.exe);
      if (!exe) {
        if (!this.warned) {
          console.log(this.opt.exe
            ? `[simbridge] 지정한 실행 파일이 없습니다: ${this.opt.exe}`
            : '[simbridge] SimBridge 실행 파일을 찾지 못해 자동으로 켜지 않습니다 (--simbridge-exe=경로 로 지정 가능)');
          this.warned = true;
        }
        return;
      }
      this.lastTry = Date.now();
      this.tries++;
      console.log(`[simbridge] SimBridge가 꺼져 있어 켭니다 (${this.tries}/${MAX_TRIES}): ${exe}`);
      const child = spawn(exe, ['--hide'], { cwd: dirname(exe), detached: true, stdio: 'ignore', windowsHide: true });
      child.on('error', (e) => console.warn(`[simbridge] 켜지 못했습니다: ${e.message}`));
      child.unref();
      if (this.tries >= MAX_TRIES) console.log('[simbridge] 여러 번 켜도 접속되지 않으면 더 켜지 않습니다. FlyByWire Installer에서 확인하세요');
    } finally {
      this.busy = false;
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
