# FS2020 태블릿 터치 EFB

FS2020 PC의 브리지 서버(Node + SimConnect)와 태블릿용 웹 UI(Vite + 바닐라 TS)로 된 터치 EFB다.
진행 상태와 디자인 승인 기록은 `README.md`, 기획은 `PLAN.md`, 실기 테스트 절차는 `TESTING.md`에 있다.
2026-12-27에 `/data/dev/fs/02-tablet-efb`(여러 FS2020 툴을 모은 폴더)에서 따로 빠져나왔다.

## 시뮬레이터 / 기체
- 시뮬레이터: **MSFS 2020** (Windows)
- 주력 기체
  - 기본 **A320neo** (Asobo): 2026-12 기준 주로 사용. 실기 테스트·기능 우선순위도 이 기체 먼저
  - **FlyByWire A32NX** (FBW A320): 지금은 가끔. 지원은 유지
- 가끔 타는 기체: 기본 **Cessna 152 / 172** (VFR)
- 비행 스타일: 주로 **IFR**

### 기체별 주의사항
- 기본 A320과 FBW A32NX는 시스템 구현이 다르다. FBW는 많은 기능을 자체 **L:Var**와 커스텀 이벤트로 처리하므로 표준 SimConnect 변수나 이벤트만으로는 동작하지 않는 경우가 있다. 기체 판별(`TITLE` 등)은 `src/server/aircraft.ts`에서 한다.
- Cessna 152/172는 표준 SimVar와 Event만으로 거의 모든 기능을 다룰 수 있다.

## 장비
- 태블릿: 갤럭시북 12 (2017 초기 모델, 2160×1440 3:2, Windows). 저사양이라 가벼운 웹 UI. 화면 기준 1440×960
- 같은 PC에 MobiFlight로 쓰는 Arduino 패널이 있다. MobiFlight가 시리얼 포트를 점유하므로 이 툴은 아두이노에 직접 접속하지 않는다. MCDU 키는 MobiFlight **WASM 모듈**로만 보낸다(Connector와 채널이 따로라 충돌 없음).

## 개발 원칙
- 대상 OS는 **Windows**(FS2020 PC). 개발 환경은 Linux이므로 실행과 테스트는 Windows 기준으로 생각한다. Linux에서는 `--mock=a320|fbw|cessna|c152`로 확인한다.
- 시뮬레이터 연동은 SimConnect 기본, FBW 전용 기능은 L:Var · MobiFlight WASM · SimBridge.
- 터치 우선 UI: 큰 버튼, 높은 가독성.
- 경로 데이터(활주로·SID/STAR·항로·접근)는 **FS2020 항법 데이터(Little Navmap DB)** 기준. 무료 SimBrief는 AIRAC가 달라 무게·연료·CI에만 쓴다.
  - 개발용 DB: `data/little_navmap_msfs.sqlite` (원본 `/data/dev/fs/data/`를 가리키는 링크, `*.sqlite`는 git에서 빠짐)
- 인증은 넣지 않는다(집 LAN 전용). 대신 Origin 확인은 유지한다.

## 작업 프로세스
- 화면 UI 변경은 **디자인 시안 → 사용자 검수·승인 → 개발 시작** 순서. 승인 전에는 구현 코드를 쓰지 않는다(기술 검증 프로토타입이 필요하면 먼저 묻는다).
- 승인 여부, 날짜, 수정 요청은 `README.md`에 기록한다. 실기 테스트 항목은 `TESTING.md`에 장을 추가한다.
