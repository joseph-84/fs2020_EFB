import type { PrepInfo, RoutePlan, SwitchValues } from './protocol.js';

// SimBrief 없이 쓰는 A320neo 근사 계산 (참고용). 무게는 kg
export const A320 = {
  oew: 44300,       // 운항 빈 무게 (Asobo A320neo 근사)
  mzfw: 64300, mtow: 79000, mlw: 67400,
  paxKg: 84,        // 승객 1명 (짐 포함 근사)
  taxi: 200,
  finalReserve: 1050, // 30분 체공
  contingency: 0.05
};

const LB = 0.45359237;

// 경로 거리·순항 고도로 TRIP을 잡는다. 상승·강하 몫(고정)과 순항 몫(거리 비례). 낮은 고도는 연소가 많다
export function tripFuel(distNm: number, crzFt: number | null): number {
  const lowFactor = crzFt !== null && crzFt < 20000 ? 1.12 : crzFt !== null && crzFt < 28000 ? 1.04 : 1;
  return Math.round((600 + 5.6 * distNm) * lowFactor);
}

export interface FuelInputs {
  pax: number;
  cargo: number;   // kg
  altnNm: number;  // 0 = 대체 공항 없음
  extra: number;   // kg
}
export const DEFAULT_FUEL_INPUTS: FuelInputs = { pax: 150, cargo: 1500, altnNm: 0, extra: 0 };

export interface FuelEstimate {
  trip: number; contingency: number; altn: number; reserve: number; taxi: number; extra: number; block: number;
}

export function estimateFuel(distNm: number, crzFt: number | null, inp: FuelInputs): FuelEstimate {
  const trip = tripFuel(distNm, crzFt);
  const contingency = Math.round(trip * A320.contingency);
  // 대체 공항은 낮은 고도로 간다고 보고 같은 식에 FL150 근사
  const altn = inp.altnNm > 0 ? tripFuel(inp.altnNm, 15000) - 300 : 0;
  const raw = trip + contingency + altn + A320.finalReserve + A320.taxi + inp.extra;
  return { trip, contingency, altn, reserve: A320.finalReserve, taxi: A320.taxi, extra: inp.extra, block: Math.ceil(raw / 10) * 10 };
}

// 시뮬레이터 실제값 (월드맵 무게 및 균형에서 넣은 값). 지상에서 읽은 값
export interface SimLoad { fuel: number; zfw: number; tow: number }

export function simLoad(v: SwitchValues | null | undefined): SimLoad | null {
  if (!v || v.totalLb === undefined || v.fuelLb === undefined || v.totalLb <= 0) return null;
  const total = v.totalLb * LB, fuel = v.fuelLb * LB;
  return { fuel: Math.round(fuel), zfw: Math.round(total - fuel), tow: Math.round(total - A320.taxi) };
}

// A320 계열 근사 속도. 무게는 kg
export function a320Takeoff(towKg: number) {
  const vr = Math.round(1.25 * (towKg / 1000) + 57);
  return { v1: vr - 2, vr, v2: vr + 4 };
}
export function a320Landing(ldwKg: number, headwind: number) {
  const vls = Math.round(1.1 * (ldwKg / 1000) + 65.5);
  return { vls, vapp: vls + Math.min(15, Math.max(5, Math.round(Math.max(0, headwind) / 3))) };
}

// SimBrief 무게가 없으면 EFB 계산(계획)과 시뮬레이터 실제값으로 PREP을 채운다.
// - 무게: 실제값이 있으면 실제, 없으면 계획(승객·화물)
// - BLOCK: 계획 값 (월드맵에 넣을 양). 실제 탑재량은 prep.sim.fuel
// - 속도: 위 무게로 근사
export function effectivePrep(plan: RoutePlan, inputs: FuelInputs | null, sim: SimLoad | null, ga: boolean): PrepInfo {
  const p = plan.prep;
  if (ga || p.weights) return { ...p, sim, weightSrc: p.weights ? 'simbrief' : null };
  const inp = inputs ?? DEFAULT_FUEL_INPUTS;
  const est = estimateFuel(plan.distance, plan.crzAlt, inp);
  const planZfw = A320.oew + inp.pax * A320.paxKg + inp.cargo;
  const zfw = sim?.zfw ?? planZfw;
  const tow = sim?.tow ?? planZfw + est.block - A320.taxi;
  const ldw = tow - est.trip;
  const src = sim ? '근사값 · 시뮬레이터 무게' : '근사값 · 계획 무게';
  const t = a320Takeoff(tow), l = a320Landing(ldw, p.arr.headwind ?? 0);
  return {
    ...p,
    weights: { zfw, maxZfw: A320.mzfw, tow, maxTow: A320.mtow, ldw, maxLdw: A320.mlw, pax: inp.pax, cargo: inp.cargo, zfwcg: null },
    fuel: { block: est.block, trip: est.trip, altn: est.altn, reserve: est.reserve, taxi: est.taxi, landing: (sim?.fuel ?? est.block) - est.taxi - est.trip },
    takeoff: p.takeoff ?? { ...t, flaps: '1', flex: null, src },
    landing: p.landing ?? { ...l, conf: 'FULL', src },
    sim,
    weightSrc: sim ? 'sim' : 'plan',
    estimate: est
  };
}
