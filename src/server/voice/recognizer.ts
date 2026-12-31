import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { EventEmitter } from 'node:events';

export interface RecognizerEvents { change: []; partial: [text: string]; final: [text: string] }

// 게임 PC 마이크로 듣기. expected는 모의 인식기만 쓴다
export abstract class Recognizer extends EventEmitter<RecognizerEvents> {
  available = false;
  note: string | null = null;
  abstract open(): void;
  abstract start(words: string[], expected: string): void;
  abstract stop(): void;
  close(): void { /* 기본은 할 일 없음 */ }
}

// Windows 내장 음성 인식(System.Speech). PowerShell에 작은 C# 프로그램을 넣어 띄워 두고 한 줄씩 주고받는다
// (PowerShell만으로는 입력을 기다리는 동안 인식 이벤트를 받을 수 없다. C#은 Windows PowerShell 5.1이 컴파일하므로 C# 5 문법만 쓴다)
const SOURCE = `
using System;
using System.Globalization;
using System.Speech.Recognition;
using System.Threading;
public static class EfbRec {
  static readonly object Gate = new object();
  static SpeechRecognitionEngine engine;
  static string said = "";
  static volatile bool busy = false;
  static void Say(string s) { lock (Gate) { Console.Out.WriteLine(s); Console.Out.Flush(); } }
  static string Clean(Exception e) { return e.Message.Replace("\\r", " ").Replace("\\n", " "); }
  public static void Run() {
    RecognizerInfo pick = null;
    foreach (RecognizerInfo i in SpeechRecognitionEngine.InstalledRecognizers()) {
      if (i.Culture.Name == "en-US") { pick = i; break; }
      if (pick == null && i.Culture.Name.StartsWith("en")) pick = i;
    }
    if (pick == null) { Say("NONE"); return; }
    Thread.CurrentThread.CurrentCulture = pick.Culture;
    Thread.CurrentThread.CurrentUICulture = pick.Culture;
    engine = new SpeechRecognitionEngine(pick);
    try { engine.SetInputToDefaultAudioDevice(); } catch (Exception e) { Say("MIC\\t" + Clean(e)); return; }
    engine.EndSilenceTimeout = TimeSpan.FromSeconds(0.5);
    engine.EndSilenceTimeoutAmbiguous = TimeSpan.FromSeconds(0.8);
    try { engine.UpdateRecognizerSetting("CfgConfidenceRejectionThreshold", 20); } catch (Exception) { }
    engine.SpeechHypothesized += delegate(object s, SpeechHypothesizedEventArgs e) { Say("P\\t" + said + " " + e.Result.Text); };
    engine.SpeechRecognized += delegate(object s, SpeechRecognizedEventArgs e) { said = said + " " + e.Result.Text; Say("P\\t" + said); };
    engine.RecognizeCompleted += delegate(object s, RecognizeCompletedEventArgs e) {
      busy = false;
      if (e.Error != null) Say("ERR\\t" + Clean(e.Error));
      Say("F\\t" + said);
    };
    Say("READY\\t" + pick.Culture.Name);
    while (true) {
      string line = Console.In.ReadLine();
      if (line == null) break;
      try {
        if (line.StartsWith("start\\t")) {
          if (busy) continue;
          GrammarBuilder one = new GrammarBuilder(new Choices(line.Substring(6).Split('|')));
          one.Culture = pick.Culture;
          GrammarBuilder many = new GrammarBuilder(one, 1, 40);
          many.Culture = pick.Culture;
          engine.UnloadAllGrammars();
          engine.LoadGrammar(new Grammar(many));
          said = "";
          busy = true;
          engine.RecognizeAsync(RecognizeMode.Multiple);
        } else if (line == "stop" && busy) engine.RecognizeAsyncStop();
      } catch (Exception e) { busy = false; Say("ERR\\t" + Clean(e)); Say("F\\t"); }
    }
  }
}
`;
const SCRIPT = `$ProgressPreference = 'SilentlyContinue'\nAdd-Type -AssemblyName System.Speech\nAdd-Type -ReferencedAssemblies System.Speech -TypeDefinition @'\n${SOURCE}\n'@\n[EfbRec]::Run()\n`;

const TAIL_MS = 300;      // 버튼을 떼는 순간 말끝이 잘리지 않게

export class WindowsRecognizer extends Recognizer {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private buf = '';

  open(): void {
    if (process.platform !== 'win32') { this.note = '음성 인식은 Windows에서만 돼요'; return; }
    this.note = '음성 인식 준비 중';
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')], { windowsHide: true });
    this.proc = p;
    p.on('error', (e) => this.fail('음성 인식을 켜지 못했어요', e.message));
    p.on('exit', () => { if (this.proc === p) { this.proc = null; if (this.available) this.fail('음성 인식이 꺼졌어요', '프로세스 종료'); else if (this.note === '음성 인식 준비 중') this.fail('음성 인식을 켜지 못했어요', '프로세스 종료'); } });
    p.stderr.on('data', (d) => console.warn('[listen]', String(d).trim().slice(0, 500)));
    p.stdout.on('data', (d) => {
      this.buf += String(d);
      const lines = this.buf.split(/\r?\n/);
      this.buf = lines.pop()!;
      for (const l of lines) this.line(l);
    });
  }

  start(words: string[]): void { this.write(`start\t${words.map((w) => w.replace(/[^A-Za-z -]/g, '')).filter(Boolean).join('|')}`); }
  stop(): void { setTimeout(() => this.write('stop'), TAIL_MS); }
  override close(): void { const p = this.proc; this.proc = null; p?.stdin.end(); }

  private write(s: string): void { this.proc?.stdin.write(`${s}\n`); }

  private line(l: string): void {
    const [kind, text = ''] = l.split('\t');
    if (kind === 'READY') {
      this.available = true;
      this.note = null;
      console.log(`[listen] 음성 인식 준비됨 (${text})`);
      this.emit('change');
    } else if (kind === 'NONE') this.fail('영어 음성 인식기가 없어요', 'Windows 설정 > 언어에서 영어(미국)를 음성 기능까지 추가하세요');
    else if (kind === 'MIC') this.fail('게임 PC에 마이크가 없어요', text);
    else if (kind === 'ERR') console.warn('[listen]', text);
    else if (kind === 'P') this.emit('partial', text.trim());
    else if (kind === 'F') this.emit('final', text.trim());
  }

  private fail(note: string, detail: string): void {
    this.available = false;
    this.note = note;
    console.warn(`[listen] ${note}: ${detail}`);
    this.emit('change');
  }
}

// 모의 인식기: 화면의 복창 문장을 그대로 들은 것처럼 한 낱말씩 흘려보낸다. slip이면 처음 한 번은 스쿼크 끝의 두 숫자를 바꿔 듣는다
export class FakeRecognizer extends Recognizer {
  override available = true;
  private words: string[] = [];
  private n = 0;
  private timer: NodeJS.Timeout | null = null;
  constructor(private slip: boolean) { super(); }
  open(): void { /* 준비할 것 없음 */ }

  start(_words: string[], expected: string): void {
    this.words = expected.split(/\s+/);
    if (this.slip && this.words.includes('squawk')) {
      const num = this.words.map((w, i) => ({ w: w.replace(/\W/g, ''), i })).filter(({ w }) => /^(zero|one|two|three|four|five|six|seven|eight|niner)$/.test(w)).slice(0, -4);
      let k = num.length - 1;
      while (k > 0 && !(num[k - 1].i === num[k].i - 1 && num[k - 1].w !== num[k].w)) k--;
      if (k > 0) {
        const a = num[k - 1], b = num[k];
        this.words[a.i] = b.w; this.words[b.i] = a.w;
        this.slip = false;
      }
    }
    this.n = 0;
    this.timer = setInterval(() => { this.n = Math.min(this.words.length, this.n + 1); this.emit('partial', this.words.slice(0, this.n).join(' ')); }, 60);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    setTimeout(() => this.emit('final', this.words.slice(0, this.n).join(' ')), 200);
  }
}
