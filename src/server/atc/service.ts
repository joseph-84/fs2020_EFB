import { EventEmitter } from 'node:events';
import type { AtcRequestItem, AtcRequestKind, AtcRole, AtcState, Command, FlightData, FlightPhase, RoutePlan, RouteProgress, TaxiRoute } from '../../shared/protocol.js';
import { distNm, type LatLon, type NavDb } from '../route/navdb.js';
import { taxiNet, type TaxiNet } from '../route/taxi.js';
import type { Recognizer } from '../voice/recognizer.js';
import { aloud, check, expected, tokens, vocabulary, type Checked, type Expected } from './readback.js';
import type { RadioState } from '../sim/source.js';
import { altEn, altKo, freqText, spoken } from './phrases.js';
import { buildStations, centerStation, type Station } from './stations.js';

// 관제 진행 단계. 순서가 곧 비행 순서다
const STEPS = ['clr', 'ground', 'wait', 'dep', 'ctr', 'arr', 'arr2', 'final', 'land', 'rollout', 'in', 'done'] as const;
type Step = typeof STEPS[number];
const at = (s: Step) => STEPS.indexOf(s);

const DEFAULT_CALLSIGN = 'HL7201';     // SimBrief 편명도 MSFS 콜사인도 없을 때
const DEP_CEILING = 18000;             // 출발 관제가 주는 최고 고도
const REPLY_GAP_MS = 2500;             // 복창 뒤 관제가 다시 말하기까지
const REPEAT_MS = 30_000;              // 응답이 없으면 다시 부른다 (최대 2번)
const OVERTAKE_MS = 15_000;            // 응답이 없어도 비행이 다음 단계로 가면 이만큼 뒤에 넘어간다
const DEVIATION_FT = 300;
const DEVIATION_MS = 6000;
const DEVIATION_AGAIN_MS = 60_000;
const TELEPORT_NM = 5;
const HOLD_CALL_M = 120;               // 건널 활주로 정지 위치에 이만큼 가까워지면 횡단 허가
const TAXI_OFF_M = 80;                 // 지시한 유도로에서 이만큼 벗어나면 위치로 판단하지 않는다
const PARKED_M = 150;
const VACATE_MS = 90_000;              // 활주로를 벗어난 것을 알 수 없을 때
const LISTEN_MAX_MS = 25_000;
const HEAR_WAIT_MS = 4000;
const UNABLE_NOTE = '준비되면 누르세요. 관제 지시는 그대로 기다립니다.';

interface Call {
  en: string; ko: string; say: string;
  label?: string;
  warn?: 'altitude' | 'readback';
  apply?: () => void;   // 응답했을 때 바뀌는 값 (고도, 주파수 …)
  then?: () => void;    // 그 다음 교신
}
interface Offer { title: string; note: string; label: string; say: string; act: () => void }

export interface AtcDeps {
  nav: () => NavDb | null;
  isGa: () => boolean;
  tune: (hz: number) => void;
  squawk: (code: string) => void;
  speak: (text: string) => void;
  hush: () => void;
  ears: Recognizer;
  // 활주로 변경·회항: 새 경로를 만들어 ROUTE에 반영한다
  replan: (arr: string, rwy?: string) => RoutePlan;
  goTo: (fixIndex: number) => void;
}

// 모의 비행이 따라갈 관제 허가
export interface AtcPilot {
  taxi: boolean; takeoff: boolean; approach: boolean; parked: boolean;
  route: TaxiRoute | null;
  limit: number;                 // 택시해도 되는 곳 (경로 시작부터 m)
  exit: LatLon | null;           // 착륙 후 빠져나갈 곳
}

// 경로·비행 단계에 맞춰 IFR 관제를 진행한다. 조종사는 화면 버튼이나 말로 응답한다.
// 응답하지 않고 비행이 먼저 진행되면 그 지시는 건너뛰고 현재 위치에 맞는 단계로 따라간다.
export class AtcService extends EventEmitter<{ change: [] }> {
  private plan: RoutePlan | null = null;
  private stations: Partial<Record<AtcRole, Station>> = {};
  private step: Step = 'clr';
  private role: AtcRole | null = null;
  private call: Call | null = null;
  private callAt = 0;
  private repeats = 0;
  private offer: Offer | null = null;
  private id = 1;
  private timer: NodeJS.Timeout | null = null;
  private log: AtcState['log'] = [];
  private message: string | null = null;

  private code: string | null = null;
  private cleared: number | null = null;
  private altitudeText = '';
  private from = 0;                    // 지금 허가 고도를 받았을 때의 고도 (이탈 판단 범위)
  private qnh: number | null = null;
  private busted = 0;
  private lastWarn = 0;
  private stoppedAt = 0;
  private lastCenter = 0;
  private cancelled = false;

  private flight: FlightData | null = null;
  private progress: RouteProgress | null = null;
  private radio: RadioState | null = null;

  // 택시: 지시한 경로와 횡단 허가를 받은 활주로 수
  private taxi: { route: TaxiRoute; net: TaxiNet; crossed: number } | null = null;
  private rolloutAt = 0;

  // 말로 복창하기
  private listening: { id: number; items: Expected[]; timer: NodeJS.Timeout } | null = null;
  private heard: { text: string; items: Checked[] } | null = null;
  private voiceMsg: string | null = null;

  constructor(private readonly deps: AtcDeps) {
    super();
    deps.ears.on('change', () => this.changed());
    deps.ears.on('partial', (text) => {
      if (!this.listening) return;
      this.heard = { text, items: check(this.listening.items, text, false, this.cs) };
      this.changed();
    });
    deps.ears.on('final', (text) => this.hear(text));
  }

  // ---------- 바깥에서 부르는 것 ----------
  setPlan(plan: RoutePlan | null): void {
    this.plan = plan;
    this.rebuildStations();
    this.reset();
  }

  // 새 비행 (기체 변경, 위치 이동, 다음 비행 준비)
  reset(): void {
    this.clearTimer();
    this.step = 'clr';
    this.call = null;
    this.log = [];
    this.message = null;
    this.code = null;
    this.cleared = null;
    this.altitudeText = '';
    this.qnh = null;
    this.busted = 0;
    this.lastWarn = 0;
    this.stoppedAt = 0;
    this.cancelled = false;
    this.taxiCleared = false;
    this.climbCleared = false;
    this.goingAround = false;
    this.taxi = null;
    this.rolloutAt = 0;
    this.clearVoice();
    this.role = this.first('del', 'gnd', 'twr', 'dep', 'ctr');
    this.offer = null;
    if (this.plan && this.deps.nav()) this.offerClearance();
    this.changed();
  }

  // MSFS에 설정한 콜사인. 아직 교신 전이면 버튼 문장도 새 이름으로 다시 만든다
  private simCs: string | null = null;
  setCallsign(cs: string | null): void {
    if (cs === this.simCs) return;
    this.simCs = cs;
    if (this.step === 'clr' && !this.call && !this.timer && !this.log.length) this.reset();
    else this.changed();
  }

  setRadio(r: RadioState): void {
    this.radio = r;
    this.changed();
  }

  // 허가받은 고도와 이륙 허가 여부 (모의 비행이 따라간다)
  get pilot(): AtcPilot {
    const t = this.taxi;
    return {
      route: t?.route ?? null,
      limit: t ? t.route.holds[t.crossed]?.at ?? t.route.dist : 0,
      exit: at(this.step) === at('rollout') && this.flight && this.plan ? taxiNet(this.deps.nav(), this.plan.arr.icao)?.exit(this.flight) ?? null : null,
      taxi: at(this.step) >= at('ground') && this.taxiCleared,
      takeoff: at(this.step) >= at('wait'),
      approach: at(this.step) >= at('final'),
      parked: at(this.step) >= at('in') && !this.call
    };
  }
  private taxiCleared = false;
  private climbCleared = false;

  handle(cmd: Extract<Command, { name: `atc.${string}` }>): void {
    if (!this.plan) return;
    if (cmd.name === 'atc.repeat') { if (this.call) this.say(this.call.en); }
    else if (cmd.name === 'atc.listen') this.listen(cmd.on);
    else if (cmd.name === 'atc.tune') this.syncRadio();
    else if (cmd.name === 'atc.request') this.request(cmd.kind, cmd.value);
    else if (cmd.id !== this.id) return; // 이미 처리한 버튼 (두 번 누름, 다른 태블릿)
    else if (cmd.name === 'atc.unable') this.unable();
    else this.reply();
    this.changed();
  }

  update(flight: FlightData, phase: FlightPhase, progress: RouteProgress | null, now = Date.now()): void {
    // 한 번에 멀리 옮겨 갔으면 새 비행을 시작한 것
    if (this.flight && this.step !== 'clr' && distNm(this.flight, flight) > TELEPORT_NM) { this.flight = flight; this.reset(); }
    this.flight = flight;
    this.progress = progress;
    if (!this.plan || !this.deps.nav() || this.cancelled) return;
    const air = !flight.onGround && flight.agl > 50;

    if (air && this.step === 'clr') {
      if (!this.timer && !this.call && this.offer?.label !== PICKUP) this.offerPickup();
      return;
    }
    // 허가 없이 이륙했거나, 응답을 기다리는 사이 이륙·착륙했으면 따라간다
    if (air && this.step === 'ground') { this.drop(true); this.step = 'wait'; this.changed(); }
    if (phase === 'landed' && at(this.step) >= at('wait') && at(this.step) < at('rollout')) { this.drop(true); this.step = 'rollout'; this.rolloutAt = now; this.changed(); }

    if (this.listening) return; // 말하는 중에는 끼어들지 않는다
    if (this.call && this.call.warn !== 'altitude' && this.repeats < 2 && now - this.callAt > REPEAT_MS * (this.repeats + 1)) {
      this.repeats++;
      this.say(this.call.en);
    }
    if (this.timer) return;
    const next = this.due(now);
    if (next && (!this.call || this.call.warn === 'altitude' || now - this.callAt > OVERTAKE_MS)) {
      this.drop(true);
      next();
      this.changed();
      return;
    }
    this.watchAltitude(now);
  }

  // ---------- 비행 진행에 따른 다음 교신 ----------
  private due(now: number): (() => void) | null {
    const f = this.flight!, p = this.plan!, dist = this.progress?.distDest ?? null;
    const elev = p.prep.arr.elev;
    const nextKind = this.progress ? p.fixes[this.progress.next]?.kind : undefined;
    const topOfDescent = dist !== null && dist <= ((this.cleared ?? this.crz) - elev) / 1000 * 3 + 15;
    switch (this.step) {
      case 'ground':
        return this.atHold() ? () => this.crossRunway(0) : null;
      case 'wait':
        return !f.onGround && f.agl > 1200 ? () => this.toDeparture() : null;
      case 'dep':
        if (topOfDescent) return () => this.descend();
        // 출발 관제의 상승 허가를 받기 전에는 넘기지 않는다
        return this.climbCleared && this.cleared !== null && f.alt >= this.cleared - 1800 ? () => this.toControl() : null;
      case 'ctr':
        if (topOfDescent) return () => this.descend();
        return this.sectorChange(now);
      case 'arr':
        return (this.cleared !== null && f.alt <= this.cleared + 2500) || (dist !== null && dist < 35) ? () => this.expectApproach() : null;
      case 'arr2':
        // 복행 뒤에는 지시받은 고도까지 올라간 다음 다시 접근 허가를 준다
        if (this.goingAround) {
          return !this.call && f.alt >= (this.cleared ?? 0) - 300 ? () => { this.goingAround = false; this.clearApproach(); } : null;
        }
        return nextKind === 'appr' || (dist !== null && dist < 20) ? () => this.clearApproach() : null;
      case 'final':
        return dist !== null && dist < 8 ? () => this.clearLanding() : null;
      case 'rollout':
        // 활주로를 벗어난 뒤 지상 관제로 넘긴다
        return f.onGround && f.gs < 40 && (!taxiNet(this.deps.nav(), p.arr.icao)?.onRunway(f) || now - this.rolloutAt > VACATE_MS) ? () => this.taxiIn() : null;
      case 'in':
        if (this.atHold()) return () => this.crossRunway(0);
        if (f.gs >= 1) { this.stoppedAt = 0; return null; }
        this.stoppedAt ||= now;
        // 주기장이 아닌 곳에서 멈춘 것(활주로 앞, 줄 서기)은 오래 기다려 본다
        return now - this.stoppedAt > (this.taxiLeft() > PARKED_M ? 180_000 : 10_000) ? () => this.finish() : null;
      default:
        return null;
    }
  }

  private get crz(): number { return this.plan?.crzAlt ?? 10000; }
  private get cs(): string { return this.plan?.prep.flightNo ?? this.simCs ?? DEFAULT_CALLSIGN; }
  // 전이 고도는 도착지가 있으면 도착지 값을 (대부분 같은 나라라 같다)
  private get ta(): number { return this.plan?.prep.dep.transAlt ?? 18000; }
  private en(ft: number): string { return altEn(ft, this.ta); }
  private ko(ft: number): string { return altKo(ft, this.ta); }

  // --- 출발 전 ---
  private offerClearance(): void {
    const p = this.plan!;
    const parts = [`${p.dep.icao} ${p.dep.rwy ?? ''}`.trim(), p.sid, this.ko(this.crz), p.star, `${p.arr.icao} ${p.appr?.label ?? p.arr.rwy ?? ''}`.trim()];
    this.setOffer({
      title: 'IFR 허가를 받을 준비가 됐어요',
      note: `ROUTE 탭의 경로를 그대로 씁니다. ${parts.filter(Boolean).join(' · ')}`,
      label: 'IFR 허가 요청',
      say: `${this.who()}, ${this.cs}, request IFR clearance to ${this.city(p.arr)}, ${this.en(this.crz)}.`,
      act: () => this.giveClearance()
    });
  }

  private giveClearance(): void {
    const p = this.plan!;
    const alt = this.initialAlt();
    const code = this.newSquawk();
    const via = p.sid ? `via ${p.sid} departure, ` : '';
    const rwy = p.dep.rwy ? `runway ${p.dep.rwy}, ` : '';
    this.ask({
      en: `${this.cs}, cleared to ${this.city(p.arr)} ${via}${rwy}then flight planned route. Climb and maintain ${this.en(alt)}. Squawk ${code}.`,
      ko: `${this.city(p.arr)}까지 허가. ${p.dep.rwy ? `활주로 ${p.dep.rwy}, ` : ''}${p.sid ? `${p.sid} 출발 후 ` : ''}계획한 경로. 처음 고도 ${this.ko(alt)}, 스쿼크 ${code}.`,
      say: `Cleared to ${this.city(p.arr)} ${via}${rwy}climb and maintain ${this.en(alt)}, squawk ${code}, ${this.cs}.`,
      apply: () => { this.step = 'ground'; this.setCleared(alt); this.code = code; this.deps.squawk(code); },
      then: () => {
        const [name, hz] = this.handoff(this.first('gnd', 'twr'));
        const ga = this.deps.isGa();
        const forWhat = ga ? 'for taxi' : 'for pushback';
        this.ask({
          en: `${this.cs}, readback correct. ${name ? `Contact ${name}, ${hz}, ${forWhat}.` : `Report ready ${forWhat}.`}`,
          ko: `복창 확인. ${ga ? '택시는' : '푸시백은'} ${name ? `${name} ${hz}에` : '이 주파수에서'} 요청하세요.`,
          ...this.tuneReply(name, hz, 'Wilco'),
          apply: () => this.tuneTo(this.first('gnd', 'twr')),
          then: () => (ga ? this.offerTaxi() : this.offerPush())
        });
      }
    });
  }

  private offerPush(): void {
    this.setOffer({
      title: '준비되면 푸시백을 요청하세요', note: 'BEFORE START 체크리스트를 마친 뒤 누르세요.',
      label: '푸시백 · 시동 요청', say: `${this.who()}, ${this.cs}, request pushback and start.`,
      act: () => this.ask({
        en: `${this.cs}, pushback and start approved.${this.qnhEn('dep')}`,
        ko: `푸시백과 시동 허가.${this.qnhKo('dep')}`,
        say: `Pushback and start approved${this.qnhBack('dep')}, ${this.cs}.`,
        apply: () => { this.qnh = this.qnhOf('dep'); },
        then: () => this.offerTaxi()
      })
    });
  }

  private offerTaxi(): void {
    const rwy = this.plan!.dep.rwy;
    this.setOffer({
      title: '준비되면 택시를 요청하세요', note: '엔진 시동과 AFTER START 체크리스트를 마친 뒤 누르세요.',
      label: '택시 요청', say: `${this.who()}, ${this.cs}, request taxi.`,
      act: () => {
        const [name, hz] = this.handoff('twr');
        const net = taxiNet(this.deps.nav(), this.plan!.dep.icao);
        const route = rwy && this.flight ? net?.toRunway(this.flight, rwy) ?? null : null;
        this.taxi = route && { route, net: net!, crossed: 0 };
        const cross = this.nextHold();
        const hold = `holding point runway ${rwy ?? 'in use'}${this.viaEn()}`;
        const qnh = this.qnh === null ? this.qnhEn('dep') : '';
        // 건널 활주로가 있으면 타워로 옮기는 말은 마지막 횡단 허가 때 한다
        const end = cross ? `Hold short of runway ${cross}.` : name ? `Contact ${name}, ${hz}, when ready.` : 'Report ready.';
        const endKo = cross ? `활주로 ${cross} 앞에서 정지.` : name ? `준비되면 ${name} ${hz}.` : '준비되면 알려 주세요.';
        this.ask({
          en: `${this.cs}, taxi to ${hold}.${qnh} ${end}`,
          ko: `${this.viaKo()}${rwy ? `활주로 ${rwy}` : '사용 활주로'} 정지 위치까지 택시${route ? ` (${(route.dist / 1000).toFixed(1)} km)` : ''}.${qnh ? this.qnhKo('dep') : ''} ${endKo}`,
          say: `Taxi to ${hold}${cross ? `, hold short of runway ${cross}` : ''}${qnh ? this.qnhBack('dep') : ''}${!cross && name ? `, ${hz} when ready` : ''}, ${this.cs}.`,
          apply: () => { this.qnh ??= this.qnhOf('dep'); this.taxiCleared = true; },
          then: () => (this.nextHold() ? this.offerHold() : this.offerReady())
        });
      }
    });
  }

  // --- 택시 경로 ---
  private viaEn(): string { const v = this.taxi?.route.via ?? []; return v.length ? ` via ${v.map((x) => x.name).join(', ')}` : ''; }
  private viaKo(): string { const v = this.taxi?.route.via ?? []; return v.length ? `유도로 ${v.map((x) => x.name).join(' → ')}, ` : ''; }

  // 다음에 건널 활주로 이름. 이착륙 방향과 같은 쪽 이름으로 부른다
  private nextHold(): string | null {
    const h = this.taxi?.route.holds[this.taxi.crossed];
    if (!h) return null;
    const use = parseInt((at(this.step) >= at('rollout') ? this.plan!.arr.rwy : this.plan!.dep.rwy) ?? h.runway, 10);
    const off = (id: string) => { const d = Math.abs(parseInt(id, 10) - use) % 36; return Math.min(d, 36 - d); };
    return off(h.ends[1]) < off(h.ends[0]) ? h.ends[1] : h.ends[0];
  }

  private taxiLeft(): number {
    const t = this.taxi;
    return t && this.flight ? t.route.dist - t.net.progress(t.route, this.flight).along : 0;
  }

  // 건널 활주로 앞에 왔는지. 허가 없이 이미 건넜으면 다음 활주로로 넘어간다
  private atHold(): boolean {
    const t = this.taxi;
    if (!t || !this.flight || this.call || !(this.taxiCleared || this.step === 'in')) return false;
    const { along, off } = t.net.progress(t.route, this.flight);
    if (off > TAXI_OFF_M) return false;
    const before = t.crossed;
    while (t.route.holds[t.crossed] && along > t.route.holds[t.crossed].at + HOLD_CALL_M) t.crossed++;
    if (t.crossed !== before) { this.afterCross(); this.changed(); return false; }
    const h = t.route.holds[t.crossed];
    return !!h && h.at - along < HOLD_CALL_M;
  }

  private afterCross(): void {
    if (this.nextHold()) this.offerHold();
    else if (this.step === 'ground') this.offerReady();
    else this.offer = null;
  }

  private offerHold(): void {
    const r = this.nextHold()!;
    this.setOffer({
      title: `활주로 ${r} 앞에서 멈추세요`, note: '정지 위치에 가까워지면 횡단 허가를 줍니다. 부르지 않으면 버튼을 누르세요.',
      label: `${r} 앞 도착`, say: `${this.who()}, ${this.cs}, holding short of runway ${r}.`, act: () => this.crossRunway()
    });
  }

  private crossRunway(delay = REPLY_GAP_MS): void {
    const t = this.taxi!, r = this.nextHold()!;
    const dep = this.step === 'ground', last = t.crossed + 1 >= t.route.holds.length;
    const [name, hz] = dep && last ? this.handoff('twr') : ['', ''];
    const to = dep ? `holding point runway ${this.plan!.dep.rwy}` : this.gateEn();
    t.crossed++;
    const next = this.nextHold();
    t.crossed--;
    this.ask({
      en: `${this.cs}, cross runway ${r}, continue taxi to ${to}.${next ? ` Hold short of runway ${next}.` : ''}${name ? ` Contact ${name}, ${hz}, when ready.` : ''}`,
      ko: `활주로 ${r} 횡단 허가. ${dep ? `활주로 ${this.plan!.dep.rwy} 정지 위치` : t.route.to}까지 계속 택시.${next ? ` 활주로 ${next} 앞에서 정지.` : ''}${name ? ` 준비되면 ${name} ${hz}.` : ''}`,
      say: `Cross runway ${r}${next ? `, hold short of runway ${next}` : ''}${name ? `, ${hz} when ready` : ''}, ${this.cs}.`,
      apply: () => { t.crossed++; }, then: () => this.afterCross()
    }, delay);
  }

  private gateEn(): string {
    const to = this.taxi?.route.to;
    if (!to) return 'parking';
    return to[0] === 'P' ? `stand ${to.slice(1)}` : `gate ${to.replace(/^G/, '')}`;
  }

  private offerReady(): void {
    const rwy = this.plan!.dep.rwy;
    const tower = this.stations.twr?.name ?? this.who();
    this.setOffer({
      title: '정지 위치에서 이륙 준비를 알리세요', note: 'BEFORE TAKEOFF 체크리스트를 마친 뒤 누르세요. 누르면 타워 주파수로 바꿉니다.',
      label: '이륙 준비 완료', say: `${tower}, ${this.cs}, holding point runway ${rwy ?? 'in use'}, ready for departure.`,
      act: () => {
        this.tuneTo('twr');
        const [w, wk] = this.wind();
        const r = `runway ${rwy ?? 'in use'}`;
        this.ask({
          en: `${this.cs}, ${w}${r}, cleared for takeoff.`,
          ko: `${wk}${rwy ? `활주로 ${rwy} ` : ''}이륙 허가.`,
          say: `${cap(r)}, cleared for takeoff, ${this.cs}.`,
          apply: () => { this.step = 'wait'; this.taxi = null; }
        });
      }
    });
  }

  private offerPickup(): void {
    this.role = this.first('ctr', 'dep', 'app');
    this.setOffer({
      title: '비행 중이에요. 여기부터 관제를 받을 수 있어요', note: '지금 위치와 고도에서 ROUTE 경로로 IFR 관제를 이어받습니다.',
      label: PICKUP, say: `${this.who()}, ${this.cs}, request IFR clearance to ${this.city(this.plan!.arr)}.`,
      act: () => {
        const alt = Math.max(1000, Math.round((this.flight?.alt ?? 5000) / 1000) * 1000);
        const code = this.newSquawk();
        this.ask({
          en: `${this.cs}, radar contact. Cleared to ${this.city(this.plan!.arr)} via flight planned route. Maintain ${this.en(alt)}. Squawk ${code}.`,
          ko: `레이더 확인. 계획한 경로로 ${this.city(this.plan!.arr)}까지 허가. ${this.ko(alt)} 유지, 스쿼크 ${code}.`,
          say: `Cleared to ${this.city(this.plan!.arr)}, maintain ${this.en(alt)}, squawk ${code}, ${this.cs}.`,
          apply: () => {
            this.step = 'ctr'; this.setCleared(alt); this.code = code; this.deps.squawk(code); this.qnh = this.qnhOf('dep');
          },
          then: () => { if (alt < this.crz) this.climbToCruise(); }
        });
      }
    });
  }

  // --- 이륙 후 ---
  private toDeparture(): void {
    this.step = 'dep';
    this.taxi = null;
    const go = () => {
      const alt = Math.min(this.crz, DEP_CEILING);
      this.ask({
        en: `${this.cs}, radar contact. Climb and maintain ${this.en(alt)}.`,
        ko: `레이더 확인. ${this.ko(alt)}까지 상승.`,
        say: `Climb and maintain ${this.en(alt)}, ${this.cs}.`,
        apply: () => { this.climbCleared = true; this.setCleared(alt); }
      });
    };
    this.contact('dep', go);
  }

  private toControl(): void {
    this.step = 'ctr';
    this.contact('ctr', () => {
      if ((this.cleared ?? 0) < this.crz) this.climbToCruise();
      else this.ask({
        en: `${this.cs}, radar contact. Maintain ${this.en(this.crz)}.`, ko: `레이더 확인. ${this.ko(this.crz)} 유지.`,
        say: `Maintain ${this.en(this.crz)}, ${this.cs}.`, apply: () => this.setCleared(this.crz)
      });
    });
  }

  private climbToCruise(): void {
    this.ask({
      en: `${this.cs}, climb and maintain ${this.en(this.crz)}.`, ko: `순항 고도 ${this.ko(this.crz)}까지 상승.`,
      say: `Climb and maintain ${this.en(this.crz)}, ${this.cs}.`, apply: () => this.setCleared(this.crz)
    });
  }

  // 긴 비행에서 관제 구역이 바뀌면 다음 관제소로 넘긴다
  private sectorChange(now: number): (() => void) | null {
    if (this.role !== 'ctr' || this.call || this.offer || now - this.lastCenter < 20_000) return null;
    this.lastCenter = now;
    const cur = this.stations.ctr!, f = this.flight!;
    const next = centerStation(this.deps.nav()!, f, this.plan!.dep.icao);
    if (!next || next.freq === cur.freq) return null;
    return () => {
      const hz = freqText(next.freq!);
      this.ask({
        en: `${this.cs}, contact ${next.name}, ${hz}.`, ko: `${next.name} ${hz}${ro(hz)} 옮기세요.`, ...this.tuneReply(next.name, hz),
        apply: () => { this.stations.ctr = next; this.tuneTo('ctr'); },
        then: () => this.ask({
          en: `${this.cs}, radar contact. Maintain ${this.en(this.cleared ?? this.crz)}.`, ko: `레이더 확인. ${this.ko(this.cleared ?? this.crz)} 유지.`,
          say: `Maintain ${this.en(this.cleared ?? this.crz)}, ${this.cs}.`
        })
      });
    };
  }

  // --- 강하 · 접근 ---
  // 절차에 적힌 고도 제한 (STAR 첫 제한까지 내리고, 접근 관제가 STAR 마지막 제한까지 내린다)
  private limits(kind: 'star' | 'appr'): number[] {
    const floor = this.plan!.prep.arr.elev + 1500;
    return this.plan!.fixes.filter((f) => f.kind === kind).map((f) => parseInt(f.alt, 10)).filter((a) => Number.isFinite(a) && a >= floor && a < this.crz);
  }

  private descend(): void {
    this.step = 'arr';
    const p = this.plan!;
    const cur = this.cleared ?? this.crz;
    const safe = Math.ceil((p.prep.arr.elev + 6000) / 1000) * 1000;
    const target = Math.min(cur, this.limits('star')[0] ?? Math.max(10000, safe));
    const star = p.star ? `, ${p.star} arrival` : '';
    const verb = target < cur ? 'descend and maintain' : 'maintain';
    const [name, hz] = this.handoff('app');
    this.ask({
      en: `${this.cs}, ${verb} ${this.en(target)}${star}.${name ? ` Contact ${name}, ${hz}.` : ''}`,
      ko: `${this.ko(target)}${target < cur ? '까지 강하' : ' 유지'}${p.star ? `, ${p.star} 도착 절차` : ''}.${name ? ` ${name} ${hz}${ro(hz)} 옮기세요.` : ''}`,
      say: `${cap(verb)} ${this.en(target)}${star}${name ? `, ${hz}` : ''}, ${this.cs}.`,
      label: name ? `복창하고 ${hz}${ro(hz)} 바꾸기` : undefined,
      apply: () => { this.setCleared(target); this.tuneTo('app'); this.qnh = this.qnhOf('arr'); }
    });
  }

  private expectApproach(): void {
    this.step = 'arr2';
    const cur = this.cleared ?? Math.round((this.flight?.alt ?? 5000) / 1000) * 1000;
    const low = this.limits('star').at(-1) ?? this.limits('appr')[0] ?? Math.ceil((this.plan!.prep.arr.elev + 3000) / 1000) * 1000;
    const target = Math.min(cur, low);
    const [ap, apKo] = this.approach();
    const down = target < cur;
    this.ask({
      en: `${this.cs}, ${down ? `descend and maintain ${this.en(target)}` : 'radar contact'}. Expect ${ap}.${this.qnhEn('arr')}`,
      ko: `${down ? `${this.ko(target)}까지 강하` : '레이더 확인'}. ${apKo} 예정.${this.qnhKo('arr')}`,
      say: `${down ? `Descend and maintain ${this.en(target)}, e` : 'E'}xpect ${ap}${this.qnhBack('arr')}, ${this.cs}.`,
      apply: () => { this.setCleared(target); this.qnh = this.qnhOf('arr'); }
    });
  }

  private clearApproach(): void {
    this.step = 'final';
    const [ap, apKo] = this.approach();
    const [name, hz] = this.handoff('arrTwr');
    this.ask({
      en: `${this.cs}, cleared ${ap}.${name ? ` Contact ${name}, ${hz}, when established.` : ''}`,
      ko: `${apKo} 허가.${name ? ` 최종 접근 경로에 올라타면 ${name} ${hz}.` : ''}`,
      say: `Cleared ${ap}${name ? `, ${hz} when established` : ''}, ${this.cs}.`,
      apply: () => this.setCleared(null, '절차 고도')
    });
  }

  private clearLanding(): void {
    this.step = 'land';
    this.tuneTo('arrTwr');
    const [w, wk] = this.wind();
    const r = `runway ${this.plan!.arr.rwy ?? 'in use'}`;
    this.setCleared(null, '절차 고도');
    this.ask({
      en: `${this.cs}, ${w}${r}, cleared to land.`, ko: `${wk}${this.plan!.arr.rwy ? `활주로 ${this.plan!.arr.rwy} ` : ''}착륙 허가.`,
      say: `${cap(r)}, cleared to land, ${this.cs}.`, apply: () => this.setCleared(null, '착륙')
    }, 0);
  }

  private taxiIn(): void {
    this.step = 'in';
    this.setCleared(null);
    this.tuneTo('arrGnd');
    const net = taxiNet(this.deps.nav(), this.plan!.arr.icao);
    const route = this.flight ? net?.toParking(this.flight, this.deps.isGa()) ?? null : null;
    this.taxi = route && { route, net: net!, crossed: 0 };
    const cross = this.nextHold(), to = `${this.gateEn()}${this.viaEn()}`;
    const c = this.city(this.plan!.arr);
    this.ask({
      en: `${this.cs}, welcome to ${c}. Taxi to ${to}.${cross ? ` Hold short of runway ${cross}.` : ''}`,
      ko: `${c}에 도착했습니다. ${this.viaKo()}${route ? `주기장 ${route.to}` : '주기장'}까지 택시.${cross ? ` 활주로 ${cross} 앞에서 정지.` : ''}`,
      say: `Taxi to ${to}${cross ? `, hold short of runway ${cross}` : ''}, ${this.cs}.`, then: () => { if (this.nextHold()) this.offerHold(); }
    }, 0);
  }

  private finish(): void {
    this.step = 'done';
    this.taxi = null;
    this.setOffer({
      title: '관제가 끝났어요', note: '주기장에 도착해 IFR 비행 계획을 닫았습니다.',
      label: '다음 비행 준비', say: 'ROUTE에서 새 경로를 불러오면 자동으로 다시 시작합니다.', act: () => this.reset()
    });
  }

  // ---------- 고도 이탈 ----------
  private watchAltitude(now: number): void {
    const f = this.flight!;
    if (f.onGround || this.cleared === null || at(this.step) < at('wait') || at(this.step) > at('arr2')) { this.busted = 0; return; }
    const c = this.cleared;
    if (Math.abs(f.alt - c) < 200) {
      this.from = c;
      if (this.call?.warn === 'altitude') { this.drop(false); this.changed(); }
    }
    const off = f.alt > Math.max(c, this.from) + DEVIATION_FT || f.alt < Math.min(c, this.from) - DEVIATION_FT;
    if (!off || this.call) { this.busted = 0; return; }
    this.busted ||= now;
    if (now - this.busted < DEVIATION_MS || now - this.lastWarn < DEVIATION_AGAIN_MS) return;
    this.busted = 0;
    this.lastWarn = now;
    const seen = Math.round(f.alt / 100) * 100;
    this.ask({
      warn: 'altitude',
      en: `${this.cs}, check altitude. Cleared ${this.en(c)}, observed ${this.en(seen)}.`,
      ko: `고도를 확인하세요. 허가 고도는 ${this.ko(c)}인데 지금 ${this.ko(seen)}입니다.`,
      say: `Returning to ${this.en(c)}, ${this.cs}.`, label: '고도 수정 응답'
    }, 0);
    this.changed();
  }

  // ---------- 조종사 요청 ----------
  private requests(): AtcRequestItem[] {
    const p = this.plan, s = at(this.step);
    if (!p) return [];
    const flying = !!this.flight && !this.flight.onGround;
    const enroute = flying && s >= at('dep') && s <= at('ctr');
    const cur = this.cleared ?? this.crz;
    const alts = [4000, 2000, -2000, -4000].map((d) => cur + d).filter((a) => a >= 3000 && a <= 41000);
    const nextIdx = this.progress?.next ?? 1;
    const directs = p.fixes.map((f, i) => ({ f, i })).filter(({ f, i }) => i > nextIdx && (f.kind === 'enr' || f.kind === 'star') && f.ident !== 'PPOS').slice(0, 8);
    const active = s > at('clr') && s < at('done') && !this.cancelled;
    const nav = this.deps.nav();
    const ends = nav?.airport(p.arr.icao)?.ends.filter((e) => e.landing && e.id !== p.arr.rwy) ?? [];
    const divert = flying && active && nav && this.flight
      ? nav.diversions(this.flight, this.deps.isGa() ? 2000 : 6000).filter((a) => a.icao !== p.arr.icao) : [];
    if (divert.length && p.altn && p.altn !== p.arr.icao && !divert.some((a) => a.icao === p.altn)) {
      const a = nav!.airport(p.altn);
      if (a) divert.unshift({ icao: a.icao, name: a.name, dist: 0 });
    }
    const item = (kind: AtcRequestKind, title: string, note: string, enabled: boolean, options: AtcRequestItem['options'] = []): AtcRequestItem => ({ kind, title, note, enabled: enabled && !this.timer, options });
    const canApproach = active && s <= at('arr2') && ends.length > 0;
    return [
      item('altitude', '고도 변경', '올리기 · 내리기', enroute, enroute ? alts.map((a) => ({ value: String(a), label: `${this.ko(a)} ${a > cur ? '상승' : '강하'}` })) : []),
      item('direct', '다음 지점으로 직행', '경로의 지점에서 고르기', enroute && directs.length > 0, enroute ? directs.map(({ f }) => ({ value: f.ident, label: f.ident })) : []),
      item('approach', '활주로 · 접근 변경', '도착 공항의 활주로에서 고르기', canApproach, canApproach ? ends.map((e) => ({ value: e.id, label: `${e.id}${e.ils ? ' ILS' : ''}` })) : []),
      item('divert', '대체 공항으로 회항', '새 경로를 만들어 허가받기', divert.length > 0 && s >= at('dep') && s <= at('land'),
        divert.map((a) => ({ value: a.icao, label: `${a.icao} ${a.dist ? `${Math.round(a.dist)} NM` : '대체'}` }))),
      item('goaround', '접근 중단 (복행)', 'Going around', flying && s >= at('final') && s <= at('land')),
      item('cancel', 'IFR 취소', '관제를 끝내고 자유 비행', active)
    ];
  }

  private request(kind: AtcRequestKind, value?: string): void {
    this.message = null;
    const item = this.requests().find((r) => r.kind === kind);
    if (!item?.enabled || (item.options.length && !item.options.some((o) => o.value === value))) return;
    // 기다리던 지시는 받은 것으로 하고 요청을 이어 간다 (주파수 이동 뒤의 교신은 요청 뒤로)
    const resume = this.call?.then;
    const waitingOffer = this.offer;
    this.drop(true);
    const cs = this.cs;
    // 요청이 끝나면 원래 하던 교신으로 돌아간다
    const back = () => { if (resume) resume(); else if (waitingOffer) this.setOffer(waitingOffer); };

    if (kind === 'altitude') {
      const alt = Number(value), up = alt > (this.cleared ?? this.crz);
      this.mine(`${cs}, request ${up ? 'climb' : 'descent'} to ${this.en(alt)}.`);
      this.ask({
        en: `${cs}, ${up ? 'climb' : 'descend'} and maintain ${this.en(alt)}.`, ko: `${this.ko(alt)}까지 ${up ? '상승' : '강하'}.`,
        say: `${up ? 'Climb' : 'Descend'} and maintain ${this.en(alt)}, ${cs}.`,
        apply: () => { if (this.step === 'ctr') this.plan = { ...this.plan!, crzAlt: alt }; this.setCleared(alt); }, then: this.step === 'ctr' ? undefined : resume
      });
    } else if (kind === 'direct') {
      const i = this.plan!.fixes.findIndex((f, n) => f.ident === value && n > (this.progress?.next ?? 1));
      this.mine(`${cs}, request direct ${value}.`);
      this.ask({
        en: `${cs}, cleared direct ${value}, then flight planned route.`, ko: `${value}로 직행, 그 뒤로는 계획한 경로.`,
        say: `Direct ${value}, ${cs}.`, apply: () => this.deps.goTo(i), then: back
      });
    } else if (kind === 'approach' || kind === 'divert') {
      this.mine(kind === 'approach' ? `${cs}, request runway ${value}.` : `${cs}, request diversion to ${value}.`);
      let plan: RoutePlan;
      try {
        plan = kind === 'approach' ? this.deps.replan(this.plan!.arr.icao, value) : this.deps.replan(value!);
      } catch (e) {
        this.message = `요청한 경로를 만들지 못했어요: ${(e as Error).message}`;
        back();
        return;
      }
      this.plan = plan;
      const role = this.role, ctr = this.stations.ctr;
      this.rebuildStations();
      if (kind === 'divert') {
        if (ctr) this.stations.ctr = ctr;
        // 새 도착지까지의 강하·접근을 처음부터 다시 진행한다
        this.step = 'ctr';
        if (role && !['dep', 'ctr'].includes(role)) this.role = this.first('ctr', 'dep', 'app');
        this.syncRadio();
        const alt = this.cleared ?? Math.max(this.limits('star')[0] ?? 0, Math.ceil((this.flight?.alt ?? 5000) / 1000) * 1000);
        const first = plan.fixes[1]?.ident;
        this.ask({
          en: `${cs}, cleared to ${this.city(plan.arr)} direct ${first}${plan.star ? `, ${plan.star} arrival` : ''}. Maintain ${this.en(alt)}.`,
          ko: `${this.city(plan.arr)}(${plan.arr.icao})까지 허가. ${first}로 직행${plan.star ? `, ${plan.star} 도착 절차` : ''}. ${this.ko(alt)} 유지.`,
          say: `Cleared to ${this.city(plan.arr)} direct ${first}, maintain ${this.en(alt)}, ${cs}.`, apply: () => this.setCleared(alt)
        });
      } else {
        const [ap, apKo] = this.approach();
        this.ask({
          en: `${cs}, roger. Expect ${ap}${plan.star ? `, ${plan.star} arrival` : ''}.`, ko: `요청 승인. ${apKo} 예정${plan.star ? `, ${plan.star} 도착 절차` : ''}.`,
          say: `Expect ${ap}, ${cs}.`, then: back
        });
      }
    } else if (kind === 'goaround') {
      this.mine(`${cs}, going around.`);
      const p = this.plan!;
      const alt = Math.max(this.limits('star').at(-1) ?? 0, Math.ceil((p.prep.arr.elev + 3000) / 1000) * 1000);
      this.step = 'arr2';
      const i = p.fixes.findIndex((f) => f.kind === 'appr');
      // 접근 첫 지점으로 되돌아가 다시 접근한다
      this.deps.goTo(i > 0 ? i : p.fixes.length - 1);
      this.goingAround = true;
      const [name, hz] = this.role === 'app' ? ['', ''] : this.handoff('app');
      const to = i > 0 ? p.fixes[i].ident : null;
      this.ask({
        en: `${cs}, roger. Climb and maintain ${this.en(alt)}${to ? `, proceed direct ${to}` : ''}.${name ? ` Contact ${name}, ${hz}.` : ''}`,
        ko: `복행 확인. ${this.ko(alt)}까지 상승${to ? `, ${to}로 직행해 다시 접근` : ''}.${name ? ` ${name} ${hz}${ro(hz)} 옮기세요.` : ''}`,
        say: `Climb and maintain ${this.en(alt)}${to ? `, direct ${to}` : ''}${name ? `, ${hz}` : ''}, ${cs}.`,
        apply: () => { this.setCleared(alt); this.tuneTo('app'); }
      }, 1000);
    } else {
      this.mine(`${cs}, cancel IFR.`);
      const vfr = /^[KCPR]/.test(this.plan!.dep.icao) ? '1200' : '7000';
      this.ask({
        en: `${cs}, IFR cancelled. Squawk ${vfr}. Good day.`, ko: `IFR 취소. 스쿼크 ${vfr}. 이제 자유 비행입니다.`, say: `Squawk ${vfr}, ${cs}.`,
        apply: () => { this.code = vfr; this.deps.squawk(vfr); this.setCleared(null); },
        then: () => {
          this.cancelled = true;
          this.step = 'done';
          this.setOffer({ title: '관제를 끝냈어요', note: '다시 관제를 받으려면 누르세요.', label: '관제 다시 시작', say: '지상에서는 IFR 허가부터, 비행 중에는 지금 위치부터 시작합니다.', act: () => this.reset() });
          this.changed();
        }
      });
    }
  }
  private goingAround = false;

  // ---------- 응답 ----------
  // 버튼을 누르는 동안 듣고, 떼면 핵심 값을 비교한다
  private listen(on: boolean): void {
    const say = this.call?.say ?? this.offer?.say;
    if (!on) {
      if (!this.listening) return;
      clearTimeout(this.listening.timer);
      this.deps.ears.stop();
      this.listening.timer = setTimeout(() => this.hear(''), HEAR_WAIT_MS);
      return;
    }
    if (this.listening || !say || !this.deps.ears.available) return;
    this.deps.hush();
    this.voiceMsg = null;
    const items = expected(say, this.cs);
    this.heard = { text: '', items: check(items, '', false, this.cs) };
    this.listening = { id: this.id, items, timer: setTimeout(() => this.listen(false), LISTEN_MAX_MS) };
    this.deps.ears.start(vocabulary(say, this.cs), aloud(say, this.cs));
  }

  private hear(text: string): void {
    const l = this.listening;
    if (!l) return;
    clearTimeout(l.timer);
    this.listening = null;
    const t = tokens(text), c = this.call;
    if (l.id !== this.id) { this.heard = null; this.voiceMsg = '말하는 사이 지시가 바뀌었어요. 다시 확인하세요.'; }
    else if (!t.length) { this.heard = null; this.voiceMsg = '알아듣지 못했어요. 다시 말하거나 복창 버튼을 누르세요.'; }
    else if (t.includes('unable') && c && c.warn !== 'altitude') this.unable();
    else if (t.includes('again') && c) { this.heard = null; this.say(c.en); }
    else {
      const items = check(l.items, text, true, this.cs), bad = items.filter((x) => x.state === 'wrong');
      if (!bad.length) this.reply();
      else if (!c) { this.heard = { text, items }; this.voiceMsg = '용건을 알아듣지 못했어요. 다시 말하거나 버튼을 누르세요.'; }
      else {
        // 틀리거나 빠진 값만 다시 확인한다. 맞게 복창하면 원래 지시로 이어 간다
        const list = bad.map((x) => x.en).join(', '), wrong = bad.some((x) => x.heard);
        this.mine(text);
        this.ask({
          ...c, warn: 'readback', label: undefined,
          en: wrong ? `${this.cs}, negative. ${cap(list)}.` : `${this.cs}, confirm ${list}.`,
          ko: `${wrong ? '틀린' : '빠진'} 부분만 다시 복창하세요: ${bad.map((x) => x.label).join(', ')}.`,
          say: `${cap(list)}, ${this.cs}.`
        }, 0);
        this.heard = { text, items };
      }
    }
    this.changed();
  }

  private clearVoice(): void {
    this.heard = null;
    this.voiceMsg = null;
  }

  private reply(): void {
    this.clearVoice();
    if (this.call) {
      const c = this.call;
      this.mine(c.say);
      this.call = null;
      this.id++;
      c.apply?.();
      c.then?.();
    } else if (this.offer) {
      const o = this.offer;
      if (this.step !== 'done') { this.syncRadio(); this.mine(o.say); }
      this.offer = null;
      this.id++;
      o.act();
    }
  }

  private unable(): void {
    const c = this.call;
    if (!c || c.warn === 'altitude') return;
    this.clearVoice();
    this.mine(`Unable, ${this.cs}.`);
    this.call = null;
    this.atc(`${this.cs}, roger. Advise when able.`);
    this.setOffer({
      title: '관제가 준비되기를 기다리고 있어요', note: `${c.ko} ${UNABLE_NOTE}`, label: '이제 따를 수 있음', say: `${this.cs}, ready to comply.`,
      act: () => this.ask(c)
    });
  }

  // 화면의 지시를 치운다. accept면 응답한 것으로 보고 값(고도·주파수)만 반영한다
  private drop(accept: boolean): void {
    const c = this.call;
    this.call = null;
    this.offer = null;
    this.id++;
    this.clearTimer();
    this.clearVoice();
    if (accept && c && c.warn !== 'altitude') c.apply?.();
  }

  private ask(c: Call, delay = REPLY_GAP_MS): void {
    this.offer = null;
    this.clearVoice();
    const show = () => {
      this.timer = null;
      this.call = c;
      this.callAt = Date.now();
      this.repeats = 0;
      this.id++;
      this.atc(c.en);
      this.changed();
    };
    this.clearTimer();
    if (delay) this.timer = setTimeout(show, delay);
    else show();
  }

  private setOffer(o: Offer): void {
    this.offer = o;
    this.id++;
  }

  private contact(role: AtcRole, then: () => void): void {
    const [name, hz] = this.handoff(role);
    if (!name) { this.tuneTo(role); then(); return; }
    this.ask({
      en: `${this.cs}, contact ${name}, ${hz}.`, ko: `${name} ${hz}${ro(hz)} 옮기세요.`, ...this.tuneReply(name, hz),
      apply: () => this.tuneTo(role), then
    }, 0);
  }

  // ---------- 도우미 ----------
  private clearTimer(): void { if (this.timer) clearTimeout(this.timer); this.timer = null; }
  private changed(): void { this.emit('change'); }
  private who(): string { return this.role ? this.stations[this.role]?.name ?? 'Radio' : 'Radio'; }
  private first(...roles: AtcRole[]): AtcRole | null { return roles.find((r) => this.stations[r]) ?? null; }
  private city(a: { name: string; icao: string }): string {
    return a.name.replace(/\b(Intl|International|Airport|Regional|Municipal|Rgnl|Muni|Field)\b/gi, '').replace(/\s+/g, ' ').trim() || a.icao;
  }
  private mine(text: string): void { this.push('나', text, true); }
  private atc(text: string): void { this.push(this.who(), text, false); this.say(text); }
  private push(who: string, text: string, mine: boolean): void { this.log = [...this.log.slice(-29), { who, text, mine }]; }
  private say(text: string): void { this.deps.speak(spoken(text, this.cs)); }

  private rebuildStations(): void {
    const nav = this.deps.nav();
    this.stations = nav && this.plan ? buildStations(nav, this.plan) : {};
  }

  // 옮겨 갈 관제석. 없거나 지금과 같은 주파수면 빈 값
  private handoff(role: AtcRole | null): [string, string] {
    const to = role ? this.stations[role] : undefined;
    const cur = this.role ? this.stations[this.role] : undefined;
    return to?.freq && to.freq !== cur?.freq ? [to.name, freqText(to.freq)] : ['', ''];
  }
  private tuneReply(name: string, hz: string, plain = 'Roger'): { say: string; label?: string } {
    return name ? { say: `${hz}, ${this.cs}.`, label: `복창하고 ${hz}${ro(hz)} 바꾸기` } : { say: `${plain}, ${this.cs}.` };
  }
  private tuneTo(role: AtcRole | null): void {
    if (!role || !this.stations[role]) return;
    this.role = role;
    const hz = this.stations[role]!.freq;
    if (hz) this.deps.tune(hz);
  }
  private syncRadio(): void {
    if (this.role) this.tuneTo(this.role);
    if (this.code) this.deps.squawk(this.code);
  }

  private setCleared(alt: number | null, text = ''): void {
    this.cleared = alt;
    this.altitudeText = text;
    this.from = this.flight?.alt ?? alt ?? 0;
    this.busted = 0;
  }

  // 첫 고도: SID 고도 제한, 없으면 5,000ft (공항이 높으면 표고 + 4,000ft)
  private initialAlt(): number {
    const p = this.plan!, min = p.prep.dep.elev + 2000;
    const std = Math.max(5000, Math.ceil((p.prep.dep.elev + 4000) / 1000) * 1000);
    const sid = p.prep.sidTopAlt;
    return Math.min(this.crz, sid && sid >= min ? sid : std);
  }

  private newSquawk(): string {
    // 1000 단위 첫 자리 1~6: 비상 코드(75·76·7700)와 겹치지 않고, 끝자리가 00이 아니라 VFR 코드와도 겹치지 않는다
    const d = (n: number) => Math.floor(Math.random() * n);
    return `${1 + d(6)}${d(8)}${d(8)}${1 + d(7)}`;
  }

  private approach(): [string, string] {
    const a = this.plan!.appr, rwy = this.plan!.arr.rwy;
    if (!a) return [`visual approach runway ${rwy ?? 'in use'}`, `활주로 ${rwy ?? ''} 시각 접근`];
    const name = a.label.replace(/\s+\S+$/, '');
    return [`${name} runway ${rwy} approach`, `${name} 활주로 ${rwy} 접근`];
  }

  private wind(): [string, string] {
    const f = this.flight;
    if (!f) return ['', ''];
    if (f.windSpd < 3) return ['wind calm, ', '바람 잔잔, '];
    const mag = (f.windDir - (this.radio?.magVar ?? 0) + 720) % 360;
    const dir = String(Math.round(mag / 10) * 10 || 360).padStart(3, '0');
    return [`wind ${dir} at ${Math.round(f.windSpd)}, `, `바람 ${dir}도 ${Math.round(f.windSpd)}노트, `];
  }

  private qnhOf(where: 'dep' | 'arr'): number | null {
    const v = this.radio?.seaLevelMb;
    return v && v > 900 ? Math.round(v) : this.plan!.prep[where].qnh;
  }
  private qnhEn(w: 'dep' | 'arr'): string { const q = this.qnhOf(w); return q ? ` QNH ${q}.` : ''; }
  private qnhKo(w: 'dep' | 'arr'): string { return this.qnhEn(w); }
  private qnhBack(w: 'dep' | 'arr'): string { const q = this.qnhOf(w); return q ? `, QNH ${q}` : ''; }

  private waiting(): { title: string; note: string } {
    if (this.timer) return { title: '관제 응답을 기다리는 중', note: '곧 관제사가 대답합니다.' };
    const t: Partial<Record<Step, [string, string]>> = {
      wait: ['이륙하세요', '이륙 후 1,200ft를 지나면 출발 관제로 넘깁니다.'],
      dep: ['상승 중', `${this.cleared ? `${this.ko(this.cleared)}에 가까워지면` : '곧'} 다음 관제소로 넘깁니다.`],
      ctr: ['계획한 경로로 비행하세요', '강하할 때가 되면 관제사가 부릅니다.'],
      arr: ['강하하세요', '접근 관제가 다음 고도를 줍니다.'],
      arr2: ['도착 절차를 따라가세요', '접근 절차에 들어서면 접근 허가를 줍니다.'],
      final: ['접근 절차를 따라가세요', '활주로 8NM 전에 타워가 착륙 허가를 줍니다.'],
      land: ['착륙하세요', '착륙해 속도를 줄이면 지상 관제가 부릅니다.'],
      rollout: ['활주로를 벗어나세요', '속도를 줄이면 지상 관제가 부릅니다.'],
      in: ['주기장까지 택시하세요', '멈추면 IFR 비행 계획을 닫습니다.']
    };
    const [title, note] = t[this.step] ?? ['관제 대기', ''];
    return { title, note };
  }

  // ---------- 화면 ----------
  state(): AtcState {
    const p = this.plan, nav = this.deps.nav();
    const ready = !!p && !!nav;
    const list = Object.values(this.stations) as Station[];
    const cur = this.role ? this.stations[this.role] : undefined;
    const after = cur ? list[list.findIndex((s) => s.role === this.role) + 1] : undefined;
    const r = this.radio;
    const arrival = at(this.step) >= at('arr');
    return {
      ready,
      message: ready ? this.message : nav ? 'ROUTE 탭에서 경로를 불러오면 관제를 시작할 수 있어요.' : 'FS2020 항법 데이터(Little Navmap DB)가 있어야 관제를 쓸 수 있어요.',
      callsign: this.cs,
      stations: list.map((s) => ({ role: s.role, label: s.label, name: s.name, freq: s.freq ? freqText(s.freq) : '—' })),
      role: this.role,
      station: cur?.name ?? '—',
      freq: cur?.freq ? freqText(cur.freq) : '—',
      next: after ? `${after.name} ${after.freq ? freqText(after.freq) : ''}` : null,
      log: this.log,
      call: this.call ? { en: this.call.en, ko: this.call.ko, warn: this.call.warn ?? null } : null,
      idle: this.call ? null : this.offer ? { title: this.offer.title, note: this.offer.note } : this.waiting(),
      button: this.call ? { id: this.id, label: this.call.label ?? '복창하기', say: this.call.say }
        : this.offer ? { id: this.id, label: this.offer.label, say: this.offer.say } : null,
      canUnable: !!this.call && this.call.warn !== 'altitude',
      requests: ready ? this.requests() : [],
      values: {
        arrival,
        airport: (arrival ? p?.arr.icao : p?.dep.icao) ?? '',
        runway: (arrival ? p?.arr.rwy : p?.dep.rwy) ?? '—',
        procedure: (arrival ? p?.appr?.label ?? p?.star : p?.sid) ?? '—',
        altitude: this.cleared, altitudeText: this.altitudeText,
        squawk: this.code, qnh: this.qnh
      },
      transAlt: this.ta,
      taxi: this.taxi ? { route: this.taxi.route, crossed: this.taxi.crossed, runway: this.nextHold() ?? '' } : null,
      voice: {
        available: this.deps.ears.available, note: this.deps.ears.note, listening: !!this.listening,
        heard: this.heard?.text ?? null, message: this.voiceMsg,
        items: (this.heard?.items ?? []).map(({ label, state, heard }) => ({ label, state, heard }))
      },
      radio: {
        com: r && cur?.freq ? Math.abs(r.com1Hz - cur.freq) < 6000 : null,
        // TRANSPONDER CODE는 4271로 읽히지만 BCD(0x4271 = 17009)로 오는 경우도 받아 준다
        squawk: r && this.code ? r.squawk === this.code || Number(r.squawk) === parseInt(this.code, 16) : null,
        qnh: r ? Math.round(r.baroMb) : null
      }
    };
  }
}

const PICKUP = '관제 이어받기';
// 숫자 끝소리에 맞춘 조사: 0(영)·1·3·6 가운데 받침이 ㄹ이 아닌 것만 '으로'
const ro = (s: string) => (/[036]$/.test(s) ? '으로' : '로');
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
