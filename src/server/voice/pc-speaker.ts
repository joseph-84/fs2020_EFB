import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

// 게임 PC 스피커로 말하기. Windows 내장 음성(System.Speech)을 쓰는 PowerShell을 하나 띄워 두고 한 줄씩 보낸다
// (매번 PowerShell을 새로 띄우면 1초 넘게 늦어 콜아웃에 맞지 않는다)
const SCRIPT = `
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$v = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like 'en-*' } | Select-Object -First 1
if ($v) { $s.SelectVoice($v.VoiceInfo.Name) }
$s.Rate = 1
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  $parts = $line.Split([char]9, 2)
  $s.Volume = [int]$parts[0]
  $s.SpeakAsyncCancelAll()
  $s.SpeakAsync($parts[1]) | Out-Null
}
`;

export class PcSpeaker {
  private proc: ChildProcessWithoutNullStreams | null = null;
  readonly available = process.platform === 'win32';

  say(text: string, volume: number): void {
    if (!this.available) {
      console.log(`[voice] (게임 PC 음성은 Windows에서만) ${text}`);
      return;
    }
    if (!this.proc) this.start();
    this.proc?.stdin.write(`${Math.round(volume)}\t${text.replace(/[\r\n\t]/g, ' ')}\n`);
  }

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
