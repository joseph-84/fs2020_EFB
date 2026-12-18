import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import type { McduScreen } from '../../shared/protocol.js';

// FBW SimBridge의 원격 MCDU 웹소켓에 붙어 FBW MCDU 화면을 받고 키를 보낸다.
// SimBridge는 받은 메시지를 접속한 모든 클라이언트(기체 포함)에 그대로 돌려준다 (simbridge mcdu.gateway.ts).
// - 기체 → "update:{left,right}" (화면), "mcduConnected"
// - SimBridge → "mcduDisconnected" (기체 연결 끊김)
// - 우리 → "requestUpdate", "event:left:<키>" (기체가 H:A320_Neo_CDU_1_BTN_<키>로 처리)

export interface McduLinkEvents { change: [] }

// 화면을 읽고 키를 누를 수 있는 연결 (SimBridge 또는 모의 MCDU)
export interface McduLink extends EventEmitter<McduLinkEvents> {
  readonly screen: McduScreen | null;   // null이면 화면을 모른다
  readonly serverUp: boolean;           // SimBridge(또는 모의 MCDU)에 접속됨
  readonly addr: string | null;
  readonly version: number;             // 화면이 바뀔 때마다 1씩 증가
  press(key: string): boolean;
  stop(): void;
}

const RETRY_MS = 10000;
// 접속했는데 화면이 안 오면 가끔 다시 요청한다 (기체가 나중에 붙는 경우 대비)
const REQUEST_MS = 5000;

export class SimBridgeClient extends EventEmitter<McduLinkEvents> implements McduLink {
  screen: McduScreen | null = null;
  version = 0;
  serverUp = false;
  private ws: WebSocket | null = null;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private wasOpen = false;
  private poll: NodeJS.Timeout | null = null;
  readonly addr: string;

  constructor(private readonly url: string) {
    super();
    this.addr = url.replace(/^ws:\/\//, '').replace(/\/.*$/, '');
    this.connect();
    this.poll = setInterval(() => {
      if (this.serverUp && !this.screen && this.ws?.readyState === WebSocket.OPEN) this.ws.send('requestUpdate');
    }, REQUEST_MS);
  }

  private connect(): void {
    if (this.stopped) return;
    const ws = new WebSocket(this.url, { handshakeTimeout: 3000 });
    this.ws = ws;
    ws.on('open', () => {
      if (!this.wasOpen) console.log(`[simbridge] SimBridge 접속됨: ${this.url} (기체 MCDU 화면 기다리는 중)`);
      this.wasOpen = true;
      this.serverUp = true;
      this.emit('change');
      ws.send('requestUpdate');
    });
    ws.on('message', (data) => this.onMessage(data.toString()));
    ws.on('error', () => { /* SimBridge가 꺼져 있으면 연결 거부. close에서 재시도 */ });
    ws.on('close', () => {
      if (this.wasOpen) console.log('[simbridge] 연결 끊김');
      this.wasOpen = false;
      this.ws = null;
      const was = this.serverUp;
      this.serverUp = false;
      this.setScreen(null);
      if (was) this.emit('change');
      if (!this.stopped) this.timer = setTimeout(() => this.connect(), RETRY_MS);
    });
  }

  private onMessage(text: string): void {
    if (text.startsWith('update:')) {
      try {
        const content = JSON.parse(text.slice('update:'.length)) as { left?: Partial<McduScreen> };
        const l = content.left;
        // 전원이 없으면 빈 화면(lines 없음)이 온다
        if (!l || !Array.isArray(l.lines)) return this.setScreen(null);
        this.setScreen({
          title: String(l.title ?? ''),
          page: String(l.page ?? ''),
          lines: l.lines.map((row) => (Array.isArray(row) ? row.map((c) => String(c ?? '')) : ['', '', ''])),
          scratchpad: String(l.scratchpad ?? ''),
          arrows: Array.isArray(l.arrows) ? l.arrows.map(Boolean) : [false, false, false, false]
        });
      } catch {
        /* 잘못된 메시지 무시 */
      }
    } else if (text === 'mcduDisconnected') {
      this.setScreen(null);
    } else if (text === 'mcduConnected') {
      this.ws?.send('requestUpdate');
    }
  }

  private setScreen(s: McduScreen | null): void {
    if (s === null && this.screen === null) return;
    if (s && !this.screen) console.log('[simbridge] 기체 MCDU 화면 받는 중');
    if (!s && this.screen) console.log('[simbridge] 기체 MCDU 화면 끊김');
    this.screen = s;
    this.version++;
    this.emit('change');
  }

  press(key: string): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN || !this.screen) return false;
    this.ws.send(`event:left:${key}`);
    return true;
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.poll) clearInterval(this.poll);
    this.ws?.close();
  }
}
