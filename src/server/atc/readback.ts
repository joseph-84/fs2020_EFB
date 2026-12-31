import { digits, spoken } from './phrases.js';

// 말로 한 복창을 핵심 값(활주로·고도·스쿼크·주파수 …)만 비교한다. 문장 순서나 군말은 따지지 않는다

export interface Expected { label: string; en: string; seqs: string[][]; probe: ((t: string[], max: number) => string | null) | null }
export interface Checked { label: string; en: string; state: 'wait' | 'ok' | 'wrong'; heard: string | null }

const NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => digits(c));
const SIDES = ['left', 'right', 'center'];
const SAME: Record<string, string> = { niner: 'nine', tree: 'three', fife: 'five', point: 'decimal', oh: 'zero', centre: 'center', gates: 'gate', feets: 'feet', crossing: 'cross', squawking: 'squawk' };

export function tokens(text: string): string[] {
  return text.toLowerCase().replace(/take[ -]off/g, 'takeoff').replace(/push[ -]?back/g, 'pushback').replace(/(\d)/g, ' $1 ')
    .split(/[^a-z0-9-]+/).filter(Boolean).filter((w) => w !== 'and' && w !== 'then').map((w) => (/^\d$/.test(w) ? NUM[Number(w)] : SAME[w] ?? w));
}
const seq = (s: string) => tokens(digits(s));
const isNum = (w: string) => NUM.includes(w);
const isValue = (w: string) => isNum(w) || TEENS.includes(w) || LETTERS.includes(w) || SIDES.includes(w) || w === 'decimal' || w === 'thousand' || w === 'hundred';

const find = (t: string[], s: string[], from = 0) => {
  for (let i = from; i + s.length <= t.length; i++) if (s.every((w, k) => t[i + k] === w)) return i;
  return -1;
};
// 들은 값을 화면용으로: four two one seven → 4217, three two left → 32L
function show(run: string[]): string {
  return run.map((w) => (isNum(w) ? NUM.indexOf(w) : TEENS.includes(w) ? 10 + TEENS.indexOf(w) : w === 'decimal' ? '.' : w === 'left' ? 'L' : w === 'right' ? 'R' : w === 'center' ? 'C'
    : w === 'thousand' ? ',000' : w === 'hundred' ? '00' : LETTERS.includes(w) ? String.fromCharCode(65 + LETTERS.indexOf(w)) : ` ${w}`)).join('').replace(/,000(\d)00$/, ',$100').trim();
}
// key 뒤에 이어지는 값 (없으면 null)
const after = (...key: string[]) => (t: string[], max: number) => {
  for (let i = find(t, key); i >= 0; i = find(t, key, i + 1)) {
    const run: string[] = [];
    for (let j = i + key.length; j < t.length && isValue(t[j]) && run.length < max; j++) run.push(t[j]);
    if (run.length) return show(run);
  }
  return null;
};
// 단위로 끝나는 값: four thousand, one two one decimal nine
const around = (unit: string) => (t: string[]) => {
  const i = t.indexOf(unit);
  if (i < 0) return null;
  let a = i, b = i + 1;
  while (a > 0 && (isNum(t[a - 1]) || TEENS.includes(t[a - 1]))) a--;
  while (b < t.length && (isNum(t[b]) || t[b] === 'hundred')) b++;
  return b - a > 1 ? show(t.slice(a, b)) : null;
};

function feet(n: number): string[][] {
  const th = Math.floor(n / 1000), h = Math.round((n % 1000) / 100);
  const tail = h ? [NUM[h], 'hundred'] : [];
  const out = [[...seq(String(th)), 'thousand', ...tail]];
  if (th >= 10 && th < 20) out.push([TEENS[th - 10], 'thousand', ...tail]);
  return out;
}

// 조종사가 실제로 말하는 형태: 4000 feet → four thousand feet
export const aloud = (say: string, callsign: string) =>
  spoken(say, callsign).replace(/(\d+) feet/g, (_, n: string) => `${feet(Number(n))[0].join(' ')} feet`);

// 화면에 보이는 복창 문장에서 비교할 값을 뽑는다
export function expected(text: string, callsign: string): Expected[] {
  const say = text.split(callsign).join('');   // 등록번호를 유도로 이름으로 보지 않게
  const found: Array<Expected & { at: number }> = [];
  const add = (re: RegExp, f: (m: RegExpExecArray) => Expected | null) => {
    for (const m of say.matchAll(re)) { const e = f(m as RegExpExecArray); if (e) found.push({ ...e, at: m.index }); }
  };
  add(/\b([A-Z]{2,5})(\d)([A-Z]?) (departure|arrival)/g, (m) => ({ label: m[1] + m[2] + m[3], en: m[0], seqs: [seq(m[2] + m[3])], probe: null }));
  add(/(hold short of |cross |[Cc]ross )?[Rr]unway (\d{1,2}[LRC]?)/g, (m) => {
    const rwy = tokens(m[2].replace(/L$/, ' left').replace(/R$/, ' right').replace(/C$/, ' center'));
    const kind = m[1]?.trim().toLowerCase();
    if (kind) return { label: kind === 'cross' ? `${m[2]} 횡단` : `${m[2]} 앞 정지`, en: m[0], seqs: [[kind === 'cross' ? 'cross' : 'short', ...(kind === 'cross' ? [] : ['of']), 'runway', ...rwy], [kind === 'cross' ? 'cross' : 'short', ...rwy]], probe: after('runway') };
    return { label: m[2], en: m[0], seqs: [rwy], probe: after('runway') };
  });
  add(/flight level (\d+)/g, (m) => ({ label: `FL${m[1]}`, en: `flight level ${m[1]}`, seqs: [seq(m[1])], probe: after('level') }));
  add(/([\d,]+) feet/g, (m) => ({ label: `${m[1]} ft`, en: m[0], seqs: feet(Number(m[1].replace(',', ''))), probe: around('thousand') }));
  add(/squawk (\d{4})/gi, (m) => ({ label: `스쿼크 ${m[1]}`, en: `squawk ${m[1]}`, seqs: [seq(m[1])], probe: after('squawk') }));
  add(/\b(1\d\d)\.(\d{3})/g, (m) => {
    const b = m[2].replace(/0{1,2}$/, '');
    return { label: m[0], en: m[0], seqs: [[...seq(m[1]), 'decimal', ...seq(b)]], probe: around('decimal') };
  });
  add(/QNH (\d+)/g, (m) => ({ label: `QNH ${m[1]}`, en: m[0], seqs: [seq(m[1])], probe: after('h') }));
  add(/via ((?:[A-Z]{1,2}\d{0,2}[A-Z]?(?![A-Za-z0-9])(?:, (?!QNH))?)+)/g, (m) => {
    const list = m[1].split(', ').filter(Boolean);
    return list.length ? { label: list.join(' → '), en: `via ${list.join(', ')}`, seqs: [list.flatMap(seq)], probe: after('via') } : null;
  });
  add(/(gate|stand) ([A-Z]?\d+)/g, (m) => ({ label: `${m[1] === 'gate' ? '게이트' : '주기장'} ${m[2]}`, en: m[0], seqs: [seq(m[2])], probe: after(m[1]) }));
  add(/cleared for takeoff/gi, () => ({ label: '이륙 허가', en: 'cleared for takeoff', seqs: [['takeoff']], probe: null }));
  add(/cleared to land/gi, () => ({ label: '착륙 허가', en: 'cleared to land', seqs: [['land']], probe: null }));
  add(/\bdirect ([A-Z0-9]+)/gi, (m) => ({ label: `직행 ${m[1]}`, en: m[0], seqs: [['direct']], probe: null }));
  // 조종사가 먼저 부를 때는 용건만 확인한다
  add(/request.*?(pushback|taxi|clearance)|ready for (departure)|(holding short)|ready to (comply)/g, (m) => {
    const w = (m[1] ?? m[2] ?? m[3] ?? m[4]).split(' ').at(-1)!;
    const ko: Record<string, string> = { pushback: '푸시백', taxi: '택시', clearance: 'IFR 허가', departure: '이륙 준비', short: '정지 위치', comply: '준비 완료' };
    return { label: ko[w], en: m[0], seqs: [[w]], probe: null };
  });
  const own = found.filter((e) => /^(request|ready|holding)/.test(e.en));
  if (own.length) return own;
  const seen = new Set<string>();
  return found.sort((a, b) => a.at - b.at).filter((e) => !seen.has(e.label) && seen.add(e.label));
}

export function check(items: Expected[], text: string, final: boolean, callsign: string): Checked[] {
  // 편명의 숫자가 스쿼크나 고도에 섞이지 않게 뺀다
  const t = tokens(text), cs = tokens(spoken(callsign, callsign));
  for (let i = find(t, cs); i >= 0; i = find(t, cs)) t.splice(i, cs.length, '/');
  return items.map((e) => {
    if (e.seqs.some((s) => find(t, s) >= 0)) return { label: e.label, en: e.en, state: 'ok', heard: null };
    const heard = final ? e.probe?.(t, e.en.startsWith('via') ? 30 : e.seqs[0].length) ?? null : null;
    // 값은 맞고 앞말(횡단, 정지)만 빠졌으면 틀린 값으로 보여 주지 않는다
    return { label: e.label, en: e.en, state: final ? 'wrong' : 'wait', heard: heard && e.label.startsWith(`${heard} `) ? null : heard };
  });
}

const PHRASES = [
  'runway', 'flight level', 'squawk', 'climb and maintain', 'descend and maintain', 'maintain', 'cleared to', 'cleared for takeoff', 'cleared to land', 'cleared',
  'cleared for', 'via', 'departure', 'arrival', 'approach', 'taxi to holding point', 'taxi to', 'taxi', 'holding point', 'hold short of', 'holding short of', 'cross', 'gate', 'stand', 'parking',
  'contact', 'decimal', 'point', 'thousand', 'hundred', 'feet', 'Q N H', 'when ready', 'when established', 'direct', 'roger', 'wilco', 'unable', 'say again', 'request', 'pushback', 'start',
  'pushback and start approved', 'approved', 'clearance', 'I F R', 'ready for departure', 'ready to comply', 'expect', 'returning to', 'going around', 'radar contact', 'good day', 'with you', 'and'
];

// 인식기에 줄 낱말: 관제 용어 + 숫자·글자 + 지금 문장에 나오는 이름. 이 안에서만 고르므로 틀린 숫자도 알아듣는다
export function vocabulary(say: string, callsign: string): string[] {
  const own = spoken(say, callsign).split(/[^A-Za-z-]+/).filter((w) => w.length > 2);
  const all = [...PHRASES, ...NUM, 'niner', ...TEENS, ...LETTERS, ...SIDES, ...own];
  return [...new Map(all.map((w) => [w.toLowerCase(), w])).values()];
}
