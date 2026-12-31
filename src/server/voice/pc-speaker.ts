import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

// 게임 PC 스피커로 말하기. Windows 내장 음성(System.Speech)을 쓰는 PowerShell을 하나 띄워 두고 한 줄씩 보낸다
// (매번 PowerShell을 새로 띄우면 1초 넘게 늦어 콜아웃에 맞지 않는다)
const SCRIPT = `
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$v = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like 'en-*' } | Select-Object -First 1
if ($v) { $s.SelectVoice($v.VoiceInfo.Name) }
$s.Rate = 1
# 관제사는 따로 말한다: 콜아웃이 관제 지시를 끊지 않게. 영어 음성이 둘 이상이면 다른 목소리
$a = New-Object System.Speech.Synthesis.SpeechSynthesizer
$v2 = $a.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like 'en-*' } | Select-Object -Last 1
if ($v2) { $a.SelectVoice($v2.VoiceInfo.Name) }
$a.Rate = 1
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  $parts = $line.Split([char]9, 3)
  $t = if ($parts[1] -eq 'atc') { $a } else { $s }
  $t.Volume = [int]$parts[0]
  $t.SpeakAsyncCancelAll()
  $t.SpeakAsync($parts[2]) | Out-Null
}
`;

export class PcSpeaker {
  private proc: ChildProcessWithoutNullStreams | null = null;
  readonly available = process.platform === 'win32';

  say(text: string, volume: number, channel: 'callout' | 'atc' = 'callout'): void {
    if (!this.available) {
      console.log(`[voice] (게임 PC 음성은 Windows에서만) ${text}`);
      return;
    }
    if (!this.proc) this.start();
    this.proc?.stdin.write(`${Math.round(volume)}\t${channel}\t${text.replace(/[\r\n\t]/g, ' ')}\n`);
  }

  // 조종사가 말하는 동안 관제 음성이 마이크로 들어가지 않게 끊는다
  hush(): void { if (this.proc) this.say('', 0, 'atc'); }

  private start(): void {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], { windowsHide: true });
    p.on('error', (e) => { console.warn('[voice] PowerShell 음성을 시작하지 못했습니다:', e.message); this.proc = null; });
    p.on('exit', () => { this.proc = null; });
    p.stderr.on('data', (d) => console.warn('[voice]', String(d).trim()));
    this.proc = p;
  }

  stop(): void {
    this.proc?.stdin.end();
    this.proc = null;
  }
}
