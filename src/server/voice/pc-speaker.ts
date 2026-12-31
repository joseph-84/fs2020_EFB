import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

// 게임 PC 스피커로 말하기. Windows 내장 음성(System.Speech)을 쓰는 PowerShell을 하나 띄워 두고 한 줄씩 보낸다
// (매번 PowerShell을 새로 띄우면 1초 넘게 늦어 콜아웃에 맞지 않는다)
const SCRIPT = `
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$v = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like 'en-*' } | Select-Object -First 1
if ($v) { $s.SelectVoice($v.VoiceInfo.Name) }
$s.Rate = 1
# 관제사는 따로 말한다: 콜아웃이 관제 지시를 끊지 않게, 그리고 다른 목소리로.
# System.Speech는 옛 음성(Desktop)만 보여 주므로, Windows 설정에서 추가한 음성(OneCore)까지 쓰는 SAPI로 말한다
$own = $s.Voice.Name -replace '^Microsoft | Desktop$', ''
$ownGender = [string]$s.Voice.Gender
$atc = $null; $low = $false; $atcName = ''
try {
  $atc = New-Object -ComObject SAPI.SpVoice
  $found = @()
  foreach ($id in 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Speech\\Voices', 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Speech_OneCore\\Voices') {
    try {
      $cat = New-Object -ComObject SAPI.SpObjectTokenCategory
      $cat.SetId($id, $false)
      foreach ($tok in $cat.EnumerateTokens()) {
        try {
          $lang = [Convert]::ToInt32($tok.GetAttribute('Language').Split(';')[0], 16)
          if (($lang -band 0x3FF) -ne 9) { continue }
          $name = $tok.GetAttribute('Name') -replace '^Microsoft | Desktop$', ''
          $found += New-Object PSObject -Property @{ Token = $tok; Name = $name; Gender = $tok.GetAttribute('Gender') }
        } catch { }
      }
    } catch { }
  }
  # 콜아웃과 성별이 다른 음성 → 이름만 다른 음성 → 같은 음성을 낮은 톤으로. 켜지지 않는 음성은 건너뛴다
  $order = @($found | Where-Object { $_.Name -ne $own -and $_.Gender -ne $ownGender }) + @($found | Where-Object { $_.Name -ne $own -and $_.Gender -eq $ownGender }) + @($found | Where-Object { $_.Name -eq $own })
  foreach ($c in $order) {
    try { $atc.Voice = $c.Token; $atcName = $c.Name; $low = ($c.Name -eq $own); break } catch { }
  }
  if (-not $atcName) { $low = $true }
  $atc.Rate = 1
} catch { $atc = $null }
if (-not $atc) {
  $a = New-Object System.Speech.Synthesis.SpeechSynthesizer
  if ($v) { $a.SelectVoice($v.VoiceInfo.Name) }
  $a.Rate = 1
}
$q = [string][char]34
[Console]::Out.WriteLine((@('VOICES', $own, $atcName, [string]$low) -join [string][char]9))
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  $parts = $line.Split([char]9, 3)
  if ($parts[1] -eq 'atc' -and $atc) {
    $atc.Volume = [int]$parts[0]
    $text = $parts[2]
    # 1 = 비동기, 2 = 하던 말 끊기, 8 = XML, 16 = XML 아님
    if ($low -and $text) {
      $text = '<pitch absmiddle=' + $q + '-8' + $q + '>' + [Security.SecurityElement]::Escape($text) + '</pitch>'
      $atc.Speak($text, 11) | Out-Null
    } else { $atc.Speak($text, 19) | Out-Null }
    continue
  }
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
    p.stdout.on('data', (d) => {
      const m = /VOICES\t([^\t]*)\t([^\t]*)\t(\w+)/.exec(String(d));
      if (!m) return;
      console.log(`[voice] 콜아웃: ${m[1]} · 관제: ${m[2] || m[1]}${m[3] === 'True' ? ' (낮은 톤)' : ''}`);
      if (m[3] === 'True') console.log('[voice] 영어 음성이 하나뿐이라 톤만 낮췄습니다. Windows 설정 > 시간 및 언어 > 음성에서 영어 음성을 추가하면 다른 목소리로 바뀝니다');
    });
    p.stderr.on('data', (d) => console.warn('[voice]', String(d).trim()));
    this.proc = p;
  }

  stop(): void {
    this.proc?.stdin.end();
    this.proc = null;
  }
}
