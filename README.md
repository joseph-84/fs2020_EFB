# 02. 태블릿 터치 EFB / 컴패니언 앱

**상태:** M1~M6 + 음성 콜아웃(04) + v2 화면(FLY 통합·MAP) 구현 완료. 기본 A320 FCU·FLIGHT 실기 테스트 통과(2026-11-07, 게임 PC 로컬 브라우저). 태블릿 LAN 접속, Cessna, FBW(M3), 비행 단계·체크리스트(M4), ROUTE(M5)는 실기 미확인. 테스트 절차는 [TESTING.md](TESTING.md)

- 상세 기획: [PLAN.md](PLAN.md)
- 디자인 시안 v1: https://claude.ai/artifact/8B8fXTzQWURHtG9J9a5FxE
  - 화면: FCU(A320), FLIGHT, ROUTE, CHECKLIST, AP(Cessna 변형)
  - 기준 해상도: 1440×960 (3:2 가로), 다크 테마, Airbus B612 글꼴
- 검수 결과: **승인 (2026-10-22)**. 수정 요청 없음. 야간 모드는 추후 검토한다.
- 디자인 시안 v2 (2026-11-07, 같은 캔버스 맨 아래 줄): FCU와 FLIGHT를 한 화면(FLY)으로 합치고 MAP 탭(지도·경로·내 위치)을 추가. 사용자 요청: "화면이 분리되어 있으니 보기가 영 불편". **승인 (2026-11-07)**. 수정 요청: 비행 단계 막대가 위 정보와 겹침 → 정보 띠 높이를 늘려 해결. 배경 지도는 권장안(인터넷 타일)으로 진행. CARTO 다크 타일이 API 키를 요구해 야간은 OpenTopoMap 색 반전으로 대체.

## 목표
남는 태블릿을 조종석 옆 보조 화면 겸 터치 조작판으로 쓴다.

## 구조 (초안)
```
[FS2020 PC] SimConnect ⇄ 브리지 서버 ──(LAN, WebSocket)──▶ [태블릿] 브라우저 UI
```
- 브리지 서버는 이후 프로젝트(04 음성 부기장 등)에서도 공통 코어로 재사용한다.

## 기능 후보
- FCU 터치 조작: SPD / HDG / ALT / VS, LOC / APPR
- 비행 정보: 비행 단계, 연료, 남은 거리, ETA
- SimBrief OFP 불러오기, 경로와 웨이포인트 표시
- 기체별 체크리스트(기본 A320 / FBW / Cessna)
- Sim rate 조절

## 설계 원칙
- 터치 우선 UI: 큰 버튼, 높은 대비, 야간 모드
- FBW와 기본 기체의 변수 차이는 브리지 서버에서 기체 판별 후 흡수한다.

## 실행 방법 (FS2020 PC)

### 준비 (최초 1회)
1. [Node.js](https://nodejs.org/) LTS(22.13 이상)를 설치한다. ROUTE 탭이 Node 내장 SQLite를 쓴다.
3. ROUTE용으로 Little Navmap에서 MSFS 2020 Scenery Library를 한 번 불러온다. 브리지가 `%APPDATA%\ABarthel\little_navmap_db\little_navmap_msfs.sqlite`를 자동으로 찾는다.
2. 이 폴더를 FS2020이 설치된 PC로 복사한다.

### 실행
- `start-efb.bat`을 더블클릭한다. 최초 실행 시 패키지를 설치하고, 실행할 때마다 다시 빌드한다(약 5초).
- 콘솔에 나오는 `http://192.168.x.x:8787` 주소를 태블릿 브라우저에서 연다. 기기 종류(Windows·안드로이드·아이패드)는 상관없다. Windows는 `F11`, 아이패드·안드로이드는 "홈 화면에 추가"로 열면 전체화면에 가깝게 쓸 수 있다.
- FS2020이 먼저 켜져 있지 않아도 된다. 브리지가 5초마다 재접속을 시도한다.
- 처음 실행할 때 **Windows 방화벽** 허용 창이 뜨면 "개인 네트워크"를 허용한다.

### 명령어
| 명령 | 설명 |
|---|---|
| `npm run build` | 서버와 웹 UI 빌드 |
| `npm start` | 브리지 서버 실행 (SimConnect) |
| `npm run mock` | 시뮬레이터 없이 모의 데이터로 실행 (기본 A320) |
| `node dist/server/index.js --mock=cessna` | 모의 기체 지정: `a320` / `fbw` / `cessna` / `c152` |
| `npm run dev:server` + `npm run dev:web` | 개발 모드 (웹 UI는 :5173, 자동 새로고침) |
| `start-efb.bat --mock` / `--port=9000` | 배치 파일에 옵션 전달 |
| `--navdb=경로` | Little Navmap DB 위치 지정 (기본: `%APPDATA%` 위치, 없으면 프로젝트 안 또는 옆의 `data/` 폴더) |
| 주소 끝에 `#fcu` | 해당 탭으로 시작 (`#flight`, `#route`, `#prep`, `#checklist`). `#voice`는 음성 설정 패널을 연 채로 시작 |

### 태블릿 설정 팁
- 화면은 1440×960 기준으로 그리고, 기기 화면 크기에 맞춰 통째로 키우거나 줄인다. 비율이 다르면 남는 방향으로 레이아웃이 늘어난다 (2026-11-07, 1024×768·1280×800·1440×960·1920×1080 모의 확인). 따로 배율을 맞출 필요는 없다.
- 비행 중 화면이 꺼지지 않도록 화면 자동 꺼짐 시간을 늘린다.

## 구조
```
src/
  shared/protocol.ts           서버 ⇄ UI 메시지 타입
  server/index.ts              HTTP(정적 파일) + WebSocket 서버
  server/aircraft.ts           TITLE 기반 기체 판별
  server/adapters/             기체별 AP 어댑터 (공통 명령 → SimConnect 이벤트)
    asobo-a320.ts              기본 A320 (slot index로 관리/선택 모드)
    fbw-a32nx.ts               FBW A32NX (L:Var 읽기, A32NX.FCU_* INC/DEC/PUSH/PULL)
    ga.ts                      Cessna 172 등 (표준 AP 변수)
  server/phase.ts              비행 단계 감지 (PREFLIGHT ~ LANDED)
  server/route/navdb.ts        Little Navmap DB 읽기 + 항로 계산 (비행 준비 도우미에서 옮김)
  server/route/plan.ts         SimBrief OFP + 활주로 선택(SimBrief/METAR) + 경로 조립
  server/route/tracker.ts      위치 기준 다음 지점·남은 거리
  server/route/pln.ts          MSFS .PLN 생성·저장
  server/voice/                콜아웃 판단(callouts.ts), 설정 저장(settings.ts), 게임 PC 음성(pc-speaker.ts)
  server/sim/simconnect-source.ts  SimConnect 연결, 비행 데이터 구독
  server/sim/mock-source.ts    모의 데이터
  web/                         태블릿용 웹 UI (Vite + 바닐라 TS)
    fcu.ts                     FLY 화면의 FCU 카드 (Airbus / GA 레이아웃, 길게 누르기 반복, 현재 값 줄)
    map.ts                     MAP 탭 (Leaflet + OpenTopoMap, 경로·주변 공항/VOR·내 항공기, 진행 방향 위)
    checklist.ts, checklists.ts  CHECKLIST 탭과 체크리스트 내용 (A320 NORMAL / Cessna 172)
    route.ts                   ROUTE 탭
    prep.ts, setup.ts          PREP 탭과 기체별 입력 순서
    voice.ts, speech.ts        음성 콜아웃 설정 패널, 브라우저 음성
```

## 보안 (GitHub 공개 전 점검, 2026-11-07)
- 저장소에 비밀값(API 키, 비밀번호, 개인 IP)은 없다. 비행 기록이 담기는 `efb-plan.json`, `efb-voice.json`, 항법 DB(`*.sqlite`)는 `.gitignore`로 뺐다.
- 인증은 없다(집 LAN 전용으로 결정). 대신 다른 웹사이트가 브라우저를 통해 명령을 보내지 못하게 WebSocket과 경로 API에서 Origin을 확인한다.
- 잘못된 주소(`/%E0` 등)로 서버가 죽던 문제를 고쳤다. WebSocket 메시지는 64KB로 제한한다.
- 공유기 포트포워딩으로 외부에 열지 않는다.

## 마일스톤 진행
- [x] M1 브리지 서버 + 실시간 비행 데이터 (FLIGHT 탭, 상태바): 기본 A320 실기 확인 (2026-11-07). 태블릿 LAN 접속은 공유기 설정 후 확인
- [~] M2 FCU 탭 + 기본 기체 어댑터 + Sim rate 조작: 기본 A320 ★ 항목 포함 전부 정상 (2026-11-07). Cessna 미확인
- [~] M3 FBW 어댑터: FBW L:Var + A32NX.FCU_* 이벤트, 모의 데이터로 검증 (2026-11-07), 실기 테스트 대기 (TESTING.md 6장)
- [~] M4 비행 단계 감지 + FLIGHT PHASE 표시 + CHECKLIST (A320 NORMAL / Cessna 172, 단계별 자동 선택): 모의 데이터로 검증 (2026-11-07), 실기 테스트 대기 (TESTING.md 11장)
- [~] M6 PREP 탭: 무게·연료(SimBrief), V속도(SimBrief TLR 또는 A320 근사), 기체별 입력 순서(FBW 8단계 / 기본 A320 9단계 / Cessna 5단계), MSFS .PLN 자동 저장(`문서\Tablet EFB`). 추가 시안 승인 (2026-11-07, 수정 요청 없음). 모의 OFP로 검증, 실기 테스트 대기 (TESTING.md 13장)
- [~] 음성 콜아웃(04 프로젝트): 상태바 VOICE 버튼과 설정 패널, 콜아웃 9개(기체별 켜고 끄기), 게임 PC 출력(2026-11-07 태블릿 출력 제거, 게임 PC 고정), CHECKLIST 음성 진행과 조이스틱 버튼. 모의 비행으로 검증 (2026-11-07), 실기 테스트 대기 (TESTING.md 14장)
- [~] v2 화면: FCU·FLIGHT를 FLY 하나로 통합, MAP 탭 추가 (서버 `/api/map/nav`: 화면 범위의 공항·VOR·NDB). 시안 v2 승인 (2026-11-07). 모의 데이터로 검증, 실기 테스트 대기 (TESTING.md 15·16장)
- [~] M5 ROUTE: FS2020 항법 데이터(Little Navmap DB)로 경로 계산, SimBrief는 연료·CI·대체 공항만, 위치 기준 진행 표시, FLIGHT 탭 NEXT WPT/DESTINATION: 모의 데이터로 검증 (2026-11-07), 실기 테스트 대기 (TESTING.md 12장)

## 라이선스
- 이 프로젝트의 코드와 문서: [MIT](LICENSE)
- 함께 쓰는 라이브러리와 데이터는 각자의 라이선스를 따른다. 저장소에는 포함하지 않고 `npm install`이나 실행할 때 받는다.
  - Leaflet: BSD-2-Clause · B612 / B612 Mono 글꼴: OFL-1.1 · ws: MIT · node-simconnect: LGPL-3.0 (수정 없이 npm 패키지로 사용)
  - 지도 배경: © OpenStreetMap contributors, SRTM · © OpenTopoMap (CC-BY-SA). 화면에 출처를 표시한다
  - FS2020 항법 데이터(Little Navmap DB)는 사용자 PC에서 만든 것을 읽기만 하며 배포하지 않는다
- Microsoft Flight Simulator, Airbus, FlyByWire, Cessna, SimBrief는 각 소유자의 상표이며 이 프로젝트와 관계가 없다.
