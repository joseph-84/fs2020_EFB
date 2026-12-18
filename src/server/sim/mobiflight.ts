import { ClientDataPeriod, ClientDataRequestFlag, type SimConnectConnection } from 'node-simconnect';

// MobiFlight WASM 모듈(Community 폴더의 mobiflight-event-module)에 SimConnect client data로 붙어
// 계산기 코드(예: "(>H:A320_Neo_CDU_1_BTN_INIT)")를 실행한다. MobiFlight Connector 프로그램은 필요 없다.
// 프로토콜: https://github.com/MobiFlight/MobiFlight-WASM-Module (Module.cpp)
// - 기본 채널 MobiFlight.Command에 "MF.Clients.Add.<이름>"을 보내면 <이름>.Command / <이름>.Response 영역이 생긴다
// - "MF.SimVars.Set.<코드>"는 execute_calculator_code로 실행된다 (응답 없음)
// - 메시지는 1024바이트 고정, NUL로 끝나는 문자열

export type WasmState = 'ok' | 'missing' | 'checking' | 'offline';

const CLIENT = 'TabletEFB';
const MSG_SIZE = 1024;
const TIMEOUT_MS = 5000;
const RECHECK_MS = 30000;

// SimConnect ID. 브리지의 다른 정의(1~3)와 겹치지 않게 큰 수를 쓴다
enum Area { DefaultCmd = 900, DefaultResp = 901, Cmd = 902, Resp = 903 }
enum Def { Cmd = 900, Resp = 901 }
enum Req { DefaultResp = 900, Resp = 901 }

export class MobiFlightWasm {
  state: WasmState = 'checking';
  private timer: NodeJS.Timeout | null = null;
  private registered = false;

  constructor(private readonly handle: SimConnectConnection, private readonly onState: (s: WasmState) => void) {
    handle.on('clientData', (recv) => {
      if (recv.requestID !== Req.DefaultResp && recv.requestID !== Req.Resp) return;
      const text = recv.data.readString(Math.min(MSG_SIZE, recv.data.remaining()));
      if (text === `MF.Clients.Add.${CLIENT}.Finished`) this.onRegistered();
      else if (text === 'MF.Pong' && this.registered) this.set('ok');
    });
    try {
      handle.mapClientDataNameToID('MobiFlight.Command', Area.DefaultCmd);
      handle.mapClientDataNameToID('MobiFlight.Response', Area.DefaultResp);
      handle.addToClientDataDefinition(Def.Cmd, 0, MSG_SIZE);
      handle.addToClientDataDefinition(Def.Resp, 0, MSG_SIZE);
      handle.requestClientData(Area.DefaultResp, Req.DefaultResp, Def.Resp,
        ClientDataPeriod.ON_SET, ClientDataRequestFlag.CLIENT_DATA_REQUEST_FLAG_CHANGED);
    } catch (e) {
      console.warn('[mobiflight] client data 설정 실패:', (e as Error).message);
    }
    this.register();
  }

  // 모듈이 늦게 로드되거나 없을 수 있어서, 응답이 없으면 주기적으로 다시 등록을 시도한다
  private register(): void {
    if (this.timer) clearTimeout(this.timer);
    if (!this.registered) {
      // README: 접속 직후 첫 명령이 무시되는 경우가 있어 더미 명령을 먼저 보낸다
      this.write(Area.DefaultCmd, 'MF.DummyCmd');
      this.write(Area.DefaultCmd, `MF.Clients.Add.${CLIENT}`);
    } else {
      this.write(Area.Cmd, 'MF.Ping');
    }
    this.timer = setTimeout(() => {
      if (this.state !== 'ok') this.set('missing');
      this.registered = false;
      this.timer = setTimeout(() => this.register(), RECHECK_MS);
    }, TIMEOUT_MS);
  }

  private onRegistered(): void {
    if (this.registered) return;
    this.registered = true;
    try {
      this.handle.mapClientDataNameToID(`${CLIENT}.Command`, Area.Cmd);
      this.handle.mapClientDataNameToID(`${CLIENT}.Response`, Area.Resp);
      this.handle.requestClientData(Area.Resp, Req.Resp, Def.Resp,
        ClientDataPeriod.ON_SET, ClientDataRequestFlag.CLIENT_DATA_REQUEST_FLAG_CHANGED);
    } catch (e) {
      // 같은 이름을 이미 매핑한 경우(재등록) 예외가 날 수 있다. 영역은 그대로 쓸 수 있다
      console.warn('[mobiflight] 채널 매핑:', (e as Error).message);
    }
    console.log('[mobiflight] WASM 모듈 연결됨');
    this.write(Area.Cmd, 'MF.DummyCmd');
    this.set('ok');
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private set(s: WasmState): void {
    if (this.state === s) return;
    this.state = s;
    if (s === 'missing') console.log('[mobiflight] WASM 모듈 응답 없음 (Community 폴더에 mobiflight-event-module이 있는지 확인)');
    this.onState(s);
  }

  private write(area: Area, text: string): void {
    const buf = Buffer.alloc(MSG_SIZE);
    buf.write(text.slice(0, MSG_SIZE - 1), 'latin1');
    try {
      this.handle.setClientData(area, Def.Cmd, 0, 0, MSG_SIZE, buf);
    } catch (e) {
      console.warn('[mobiflight] 전송 실패:', (e as Error).message);
    }
  }

  exec(code: string): boolean {
    if (this.state !== 'ok' || !this.registered) return false;
    this.write(Area.Cmd, `MF.SimVars.Set.${code}`);
    return true;
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
