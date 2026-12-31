import type { SimCallsign } from '../sim/source.js';

// 관제 문장: 화면에 보이는 영어 → 음성용 영어(숫자를 하나씩, 항공사 호출 이름), 고도·주파수 표기

const DIGIT = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];
const LETTER: Record<string, string> = {
  A: 'alpha', B: 'bravo', C: 'charlie', D: 'delta', E: 'echo', F: 'foxtrot', G: 'golf', H: 'hotel', I: 'india', J: 'juliett',
  K: 'kilo', L: 'lima', M: 'mike', N: 'november', O: 'oscar', P: 'papa', Q: 'quebec', R: 'romeo', S: 'sierra', T: 'tango',
  U: 'uniform', V: 'victor', W: 'whiskey', X: 'x-ray', Y: 'yankee', Z: 'zulu'
};
const AIRLINE: Record<string, string> = {
  KAL: 'Korean Air', AAR: 'Asiana', JJA: 'Jeju Air', JNA: 'Jin Air', TWB: 'T Way', ABL: 'Air Busan', ASV: 'Air Seoul', ESR: 'Eastar',
  ANA: 'All Nippon', JAL: 'Japan Air', UAL: 'United', AAL: 'American', DAL: 'Delta', BAW: 'Speedbird', AFR: 'Air Frans', DLH: 'Lufthansa', UAE: 'Emirates', SIA: 'Singapore'
};

export const digits = (s: string) => [...s].map((c) => (/\d/.test(c) ? DIGIT[Number(c)] : LETTER[c] ?? c)).join(' ');
export const freqText = (hz: number) => (hz / 1e6).toFixed(3);
const RWY_SIDE: Record<string, string> = { L: ' left', R: ' right', C: ' center' };

// MSFS에 설정한 항공사 · 편명 → 콜사인. 둘 중 하나라도 없으면 등록번호 (모두 없으면 null)
export function simCallsign(id: SimCallsign): string | null {
  const clean = (s: string) => (/[:]|^\$/.test(s) ? '' : s.replace(/[^A-Za-z0-9 ]/g, '').replace(/ +/g, ' ').trim());   // TT:… 는 번역 전 이름표
  const airline = clean(id.airline), flight = clean(id.flight).replace(/ /g, '').toUpperCase(), tail = clean(id.tail).replace(/ /g, '').toUpperCase();
  if (airline && flight) {
    if (/^[A-Za-z]{3}$/.test(airline)) return airline.toUpperCase() + flight;
    // KOREAN AIR → Korean Air (모두 대문자면 음성이 한 글자씩 읽을 수 있다)
    return `${airline.split(' ').map((w) => (w.length > 2 && w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w)).join(' ')} ${flight}`;
  }
  return tail || null;
}

function spokenCallsign(cs: string): string {
  const named = /^(.*[A-Za-z].*) (\w+)$/.exec(cs);
  if (named) return `${named[1]} ${digits(named[2])}`;
  const m = /^([A-Z]{3})(\d.*)$/.exec(cs);
  return m && AIRLINE[m[1]] ? `${AIRLINE[m[1]]} ${digits(m[2])}` : digits(cs);
}

// 짧은 이름(SEL)은 한 글자씩, 다섯 글자 지점(DOTOL)은 단어로 읽는다
const ident = (s: string) => (s.length <= 3 ? digits(s) : s[0] + s.slice(1).toLowerCase());

export function spoken(text: string, callsign: string): string {
  return text
    .split(callsign).join(spokenCallsign(callsign))
    .replace(/flight level (\d+)/g, (_, n: string) => `flight level ${digits(n)}`)
    .replace(/(runway) (\d{1,2})([LRC]?)/gi, (_, w: string, n: string, s: string) => `${w} ${digits(n)}${RWY_SIDE[s] ?? ''}`)
    .replace(/(\d{3})\.(\d{3})/g, (_, a: string, b: string) => `${digits(a)} decimal ${digits(b.replace(/0{1,2}$/, ''))}`)
    .replace(/(squawk|QNH|wind) (\d+)/gi, (_, w: string, n: string) => `${w} ${digits(n)}`)
    .replace(/ at (\d+)/g, (_, n: string) => ` at ${digits(n)}`)
    .replace(/via ((?:[A-Z]{1,2}\d{0,2}[A-Z]?(?![A-Za-z0-9])(?:, (?!QNH))?)+)/g, (_, l: string) => `via ${l.split(', ').map(digits).join(', ')}`)
    .replace(/(gate|stand) ([A-Z]?\d+)/g, (_, w: string, n: string) => `${w} ${digits(n)}`)
    .replace(/(\d+),(\d{3}) feet/g, '$1$2 feet')
    .replace(/\b(ILS|RNAV|LOC|VOR|NDB|GLS)-([A-Z])\b/g, (_, t: string, s: string) => `${t} ${LETTER[s]}`)
    .replace(/\b([A-Z]{2,5})(\d)([A-Z]?)\b/g, (_, n: string, d: string, s: string) => `${ident(n)} ${digits(d + s)}`)
    .replace(/\bdirect ([A-Z0-9]{2,5})\b/g, (_, n: string) => `direct ${ident(n)}`)
    .replace(/\bQNH\b/g, 'Q N H').replace(/\bILS\b/g, 'I L S').replace(/\bRNAV\b/g, 'R nav').replace(/\bIFR\b/g, 'I F R').replace(/\bVFR\b/g, 'V F R');
}

export const altEn = (ft: number, transAlt: number) =>
  ft >= transAlt ? `flight level ${String(Math.round(ft / 100)).padStart(3, '0')}` : `${ft.toLocaleString('en-US')} feet`;
export const altKo = (ft: number, transAlt: number) =>
  ft >= transAlt ? `FL${String(Math.round(ft / 100)).padStart(3, '0')}` : `${ft.toLocaleString('en-US')}피트`;

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s-])[a-z]/g, (c) => c.toUpperCase());
export function stationName(raw: string, suffix: string): string {
  const base = titleCase(raw.trim());
  return /(control|center|centre|radar|approach|tower|ground|departure|delivery|director)$/i.test(base) ? base : `${base} ${suffix}`;
}
