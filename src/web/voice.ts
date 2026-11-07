import { CALLOUTS, type CalloutId, type Command, type VoiceMessage, type VoiceSettings } from '../shared/protocol';

type Send = (cmd: Command) => void;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const AIRCRAFT_NAME = { airbus: 'A320 계열 (FBW / 기본)', ga: 'Cessna' } as const;

// 음성 콜아웃: 상태바 VOICE 버튼과 설정 패널. 설정은 서버에 저장돼 모든 기기가 같이 쓴다
export class VoiceView {
  private state: VoiceMessage | null = null;
  private open = false;

  constructor(private readonly button: HTMLButtonElement, private readonly panel: HTMLElement, private readonly send: Send) {
    button.addEventListener('click', () => { this.open = !this.open; this.render(); });
    this.render();
  }

  openPanel(): void {
    this.open = true;
    this.render();
  }

  get settings(): VoiceSettings | null {
    return this.state?.settings ?? null;
  }

  update(msg: VoiceMessage): void {
    this.state = msg;
    this.render();
  }

  // 체크리스트 읽기: 게임 PC에서 말한다 (콜아웃은 서버가 직접 말한다)
  say(text: string): void {
    if (this.settings?.enabled) this.send({ name: 'voice.say', text });
  }

  private set(patch: Partial<VoiceSettings>): void {
    this.send({ name: 'voice.set', settings: patch });
  }

  private render(): void {
    const st = this.state;
    const on = !!st?.settings.enabled;
    this.button.setAttribute('aria-pressed', String(on));
    this.button.setAttribute('aria-expanded', String(this.open));
    this.panel.hidden = !this.open;
    if (!this.open || !st) return;
    const s = st.settings;

    const head = el('div', 'voice-head');
    const titles = el('div', 'voice-head__titles');
    titles.append(el('span', 'voice-head__title', '음성 콜아웃'), el('span', 'voice-head__note', `${AIRCRAFT_NAME[st.family]} 프로필 · 기체가 바뀌면 자동으로 바뀜`));
    const master = el('button', 'voice-master', on ? 'ON' : 'OFF');
    master.setAttribute('aria-pressed', String(on));
    master.addEventListener('click', () => this.set({ enabled: !on }));
    const close = el('button', 'voice-close', '닫기');
    close.addEventListener('click', () => { this.open = false; this.render(); });
    head.append(titles, master, close);

    const row = el('div', 'voice-row');
    // 소리 나는 곳: 게임 PC 고정
    const outBox = el('div', 'voice-field');
    outBox.append(el('span', 'voice-field__label', '소리 나는 곳'), el('span', 'voice-out', st.pcAvailable ? '게임 PC 스피커' : '게임 PC (Windows에서만)'));
    // 음량
    const volBox = el('div', 'voice-field');
    const volLabel = el('label', 'voice-field__label', `음량 ${s.volume}%`);
    const vol = el('input', 'voice-range');
    vol.type = 'range'; vol.min = '0'; vol.max = '100'; vol.value = String(s.volume); vol.id = 'voice-volume';
    volLabel.htmlFor = 'voice-volume';
    vol.addEventListener('input', () => { volLabel.textContent = `음량 ${vol.value}%`; });
    vol.addEventListener('change', () => this.set({ volume: Number(vol.value) }));
    volBox.append(volLabel, vol);
    // 조이스틱 버튼
    const joyBox = el('div', 'voice-field');
    joyBox.append(el('span', 'voice-field__label', '체크리스트 다음 항목 (조이스틱)'));
    const joy = el('button', 'voice-joy mono', st.learning ? '버튼을 누르세요…' : s.joystick ? `조이스틱 ${s.joystick.device} · BTN ${s.joystick.button + 1}` : '지정 안 됨');
    joy.dataset.learning = String(st.learning);
    joy.addEventListener('click', () => this.send({ name: 'voice.learn', on: !st.learning }));
    joyBox.append(joy);
    row.append(outBox, volBox, joyBox);

    const list = el('div', 'voice-list');
    let group = '';
    for (const c of CALLOUTS) {
      if (c.group !== group) {
        group = c.group;
        list.append(el('span', 'voice-group', group));
      }
      const enabled = s.callouts[st.family][c.id] !== false;
      const item = el('div', 'voice-item');
      const sw = el('button', 'voice-switch');
      sw.setAttribute('aria-pressed', String(enabled));
      sw.setAttribute('aria-label', `${c.phrase} 켜기/끄기`);
      sw.append(el('span', 'voice-switch__knob'));
      sw.addEventListener('click', () => this.toggle(st.family, c.id, !enabled));
      const text = el('span', 'voice-item__text');
      text.append(el('span', 'voice-item__phrase', `“${c.phrase}”`), el('span', 'voice-item__when', c.when));
      text.dataset.on = String(enabled);
      const play = el('button', 'voice-play');
      play.setAttribute('aria-label', `${c.phrase} 들어 보기`);
      play.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4 L20 12 L7 20 Z"/></svg>';
      play.addEventListener('click', () => this.send({ name: 'voice.say', text: c.phrase }));
      item.append(sw, text, play);
      list.append(item);
    }
    this.panel.replaceChildren(head, row, list);
  }

  private toggle(family: 'airbus' | 'ga', id: CalloutId, value: boolean): void {
    this.set({ callouts: { [family]: { [id]: value } } as VoiceSettings['callouts'] });
  }
}
