import type { AircraftKind, FlightPhase } from '../shared/protocol';

export interface ChecklistDef {
  id: string;
  name: string;
  // 이 단계가 감지되면 자동으로 고른다 (없으면 수동 선택만)
  phase?: FlightPhase;
  items: Array<[challenge: string, response: string]>;
}

export interface ChecklistSet {
  id: string;
  title: string;
  lists: ChecklistDef[];
}

// 시뮬레이션용으로 줄인 A320 NORMAL 체크리스트 (기본 A320neo / FBW A32NX 공용)
const A320: ChecklistSet = {
  id: 'a320',
  title: 'A320 NORMAL',
  lists: [
    { id: 'cockpit-prep', name: 'COCKPIT PREP', phase: 'preflight', items: [
      ['GEAR PINS & COVERS', 'REMOVED'],
      ['FUEL QUANTITY', 'CHECKED'],
      ['SEAT BELTS', 'ON'],
      ['ADIRS', 'NAV'],
      ['BARO REF', 'SET']
    ] },
    { id: 'before-start', name: 'BEFORE START', phase: 'preflight', items: [
      ['PARKING BRAKE', 'ON'],
      ['T.O SPEEDS & THRUST', 'SET'],
      ['WINDOWS / DOORS', 'CLOSED'],
      ['BEACON', 'ON']
    ] },
    { id: 'after-start', name: 'AFTER START', phase: 'preflight', items: [
      ['ANTI ICE', 'AS RQRD'],
      ['ECAM STATUS', 'CHECKED'],
      ['PITCH TRIM', 'SET'],
      ['RUDDER TRIM', 'ZERO']
    ] },
    { id: 'before-takeoff', name: 'BEFORE TAKEOFF', phase: 'taxi', items: [
      ['FLIGHT CONTROLS', 'CHECKED'],
      ['FLIGHT INSTRUMENTS', 'CHECKED'],
      ['BRIEFING', 'CONFIRMED'],
      ['FLAP SETTING', 'SET'],
      ['V1 / VR / V2 / FLX TEMP', 'SET'],
      ['ATC', 'SET'],
      ['ECAM MEMO', 'TO NO BLUE'],
      ['TCAS', 'TA/RA'],
      ['PACKS', 'AS RQRD']
    ] },
    { id: 'after-takeoff', name: 'AFTER TAKEOFF / CLIMB', phase: 'climb', items: [
      ['LDG GEAR', 'UP'],
      ['FLAPS', 'RETRACTED'],
      ['PACKS', 'ON'],
      ['BARO REF', 'STD']
    ] },
    { id: 'approach', name: 'APPROACH', phase: 'descent', items: [
      ['BRIEFING', 'CONFIRMED'],
      ['ECAM STATUS', 'CHECKED'],
      ['SEAT BELTS', 'ON'],
      ['BARO REF', 'SET'],
      ['MINIMUM', 'SET'],
      ['ENG MODE SEL', 'AS RQRD']
    ] },
    { id: 'landing', name: 'LANDING', phase: 'approach', items: [
      ['CABIN CREW', 'ADVISED'],
      ['A/THR', 'SPEED / OFF'],
      ['AUTOBRAKE', 'AS RQRD'],
      ['ECAM MEMO', 'LDG NO BLUE']
    ] },
    { id: 'after-landing', name: 'AFTER LANDING', phase: 'landed', items: [
      ['FLAPS', 'RETRACTED'],
      ['SPOILERS', 'DISARMED'],
      ['APU', 'START'],
      ['RADAR', 'OFF'],
      ['PRED W/S', 'OFF']
    ] },
    { id: 'parking', name: 'PARKING', phase: 'landed', items: [
      ['APU BLEED', 'ON'],
      ['ENGINES', 'OFF'],
      ['SEAT BELTS', 'OFF'],
      ['EXT LT', 'AS RQRD'],
      ['FUEL PUMPS', 'OFF'],
      ['PARK BRK & CHOCKS', 'AS RQRD']
    ] },
    { id: 'securing', name: 'SECURING', phase: 'landed', items: [
      ['ADIRS', 'OFF'],
      ['OXYGEN', 'OFF'],
      ['APU BLEED', 'OFF'],
      ['EMER EXIT LT', 'OFF'],
      ['NO SMOKING', 'OFF'],
      ['APU & BAT', 'OFF']
    ] }
  ]
};

// 시뮬레이션용으로 줄인 Cessna 172 체크리스트 (152도 같이 쓴다)
const C172: ChecklistSet = {
  id: 'c172',
  title: 'CESSNA 172',
  lists: [
    { id: 'before-start', name: 'BEFORE START', phase: 'preflight', items: [
      ['PREFLIGHT INSPECTION', 'COMPLETE'],
      ['SEATS / BELTS', 'ADJUSTED, LOCKED'],
      ['FUEL SELECTOR', 'BOTH'],
      ['CIRCUIT BREAKERS', 'CHECK IN'],
      ['AVIONICS', 'OFF'],
      ['BRAKES', 'TEST & SET']
    ] },
    { id: 'engine-start', name: 'ENGINE START', phase: 'preflight', items: [
      ['MIXTURE', 'RICH'],
      ['THROTTLE', 'OPEN 1/4 INCH'],
      ['MASTER', 'ON'],
      ['BEACON', 'ON'],
      ['PROPELLER AREA', 'CLEAR'],
      ['IGNITION', 'START'],
      ['OIL PRESSURE', 'CHECK'],
      ['AVIONICS', 'ON']
    ] },
    { id: 'before-takeoff', name: 'BEFORE TAKEOFF', phase: 'taxi', items: [
      ['PARKING BRAKE', 'SET'],
      ['FLIGHT CONTROLS', 'FREE & CORRECT'],
      ['FLIGHT INSTRUMENTS', 'SET'],
      ['FUEL QUANTITY', 'CHECK'],
      ['ELEVATOR TRIM', 'TAKEOFF'],
      ['RUN-UP 1800 RPM', 'MAGS, CARB HEAT CHECK'],
      ['FLAPS', '0–10°'],
      ['TRANSPONDER', 'ALT'],
      ['LIGHTS', 'ON']
    ] },
    { id: 'climb', name: 'TAKEOFF / CLIMB', phase: 'climb', items: [
      ['FLAPS', 'UP'],
      ['AIRSPEED', '75–85 KIAS'],
      ['MIXTURE', 'AS RQRD'],
      ['LIGHTS', 'AS RQRD']
    ] },
    { id: 'cruise', name: 'CRUISE', phase: 'cruise', items: [
      ['POWER', '2100–2700 RPM'],
      ['ELEVATOR TRIM', 'ADJUST'],
      ['MIXTURE', 'LEAN']
    ] },
    { id: 'descent', name: 'DESCENT', phase: 'descent', items: [
      ['ATIS / ALTIMETER', 'SET'],
      ['MIXTURE', 'ENRICHEN'],
      ['CARB HEAT', 'AS RQRD']
    ] },
    { id: 'before-landing', name: 'BEFORE LANDING', phase: 'approach', items: [
      ['SEATS / BELTS', 'SECURE'],
      ['FUEL SELECTOR', 'BOTH'],
      ['MIXTURE', 'RICH'],
      ['CARB HEAT', 'ON'],
      ['LANDING LIGHT', 'ON'],
      ['FLAPS', 'AS RQRD'],
      ['AIRSPEED', '60–70 KIAS']
    ] },
    { id: 'after-landing', name: 'AFTER LANDING', phase: 'landed', items: [
      ['FLAPS', 'UP'],
      ['CARB HEAT', 'COLD'],
      ['TRANSPONDER', 'STBY'],
      ['LIGHTS', 'AS RQRD']
    ] },
    { id: 'securing', name: 'SECURING', phase: 'landed', items: [
      ['PARKING BRAKE', 'SET'],
      ['AVIONICS', 'OFF'],
      ['MIXTURE', 'IDLE CUTOFF'],
      ['IGNITION', 'OFF'],
      ['MASTER', 'OFF']
    ] }
  ]
};

export function checklistFor(kind: AircraftKind | undefined): ChecklistSet {
  return kind === 'cessna' ? C172 : A320;
}
