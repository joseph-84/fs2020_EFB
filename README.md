# FS2020 태블릿 터치 EFB

**상태:** FLY · MAP · ROUTE · ATC · MCDU · CHECKLIST 6개 탭, 음성 콜아웃, 체크리스트 위치 안내(FS2020 화면), SimBridge 자동 실행까지 구현 완료. 실기 테스트는 기본 A320 FCU · 비행 정보만 통과(2026-11-07, 게임 PC 로컬 브라우저). 나머지(태블릿 LAN 접속, FBW, Cessna, ROUTE, ATC, MCDU, 체크리스트)는 모의 비행으로만 확인했다. 테스트 절차는 [TESTING.md](TESTING.md)

FS2020 PC에서 브리지 서버(Node + SimConnect)를 켜고, 같은 LAN의 태블릿 브라우저(Windows · 안드로이드 · 아이패드)로 접속해 FCU 조작 · 지도 · 경로 · MCDU 입력 · 체크리스트를 터치로 쓴다. 기본 A320neo, FlyByWire A32NX, Cessna 152/172를 지원한다.

## 화면
아래 화면은 모두 모의 모드(`--mock=fbw`)로 찍었다. 위쪽 MOCK 표시는 그 때문이다.

| FLY | MAP |
|---|---|
| ![FLY 탭: FCU 터치 조작과 비행 정보](docs/screens/fly.webp) | ![MAP 탭: 경로와 주변 공항 · VOR](docs/screens/map.webp) |
| SPD · HDG · ALT · V/S를 터치로 바꾸고, 속도 · 연료 · 다음 지점 · 비행 단계를 한 화면에 | 경로, 주변 공항 · VOR · NDB, 내 항공기 |
| **ROUTE** | **MCDU** |
| ![ROUTE 탭: Little Navmap DB로 계산한 경로](docs/screens/route.webp) | ![MCDU 탭: 자동 입력과 터치 키패드](docs/screens/mcdu.webp) |
| FS2020 항법 데이터(Little Navmap DB)로 경로 계산. SimBrief는 무게 · 연료 · CI만 | 경로 · 연료 값을 MCDU에 자동 입력, 터치 키패드, FBW는 SimBridge로 화면까지 |
| **CHECKLIST** | **위치 안내(?)** |
| ![CHECKLIST 탭: 에어버스 절차 18단계](docs/screens/checklist.webp) | ![체크리스트 위치 안내: FS2020 화면에서 스위치 위치 표시](docs/screens/locator-overhead.webp) |
| 콜드앤다크부터 18단계, 스위치 하나하나. FBW는 L:Var로 자동 체크 | 줄마다 ? 버튼 → 그 스위치가 FS2020 화면 어디에 있는지 |
| **ATC** | |
| ![ATC 탭: 버튼으로 복창하는 IFR 관제](docs/screens/atc.webp) | |
| EFB 경로 그대로 IFR 관제. 복창 버튼을 누르면 COM1 · 스쿼크를 맞춘다 | |

## 문서와 디자인 기록

- 상세 기획: [PLAN.md](PLAN.md) · 테스트 절차: [TESTING.md](TESTING.md)
- 디자인 시안 v1: https://claude.ai/artifact/8B8fXTzQWURHtG9J9a5FxE
  - 화면: FCU(A320), FLIGHT, ROUTE, CHECKLIST, AP(Cessna 변형)
  - 기준 해상도: 1440×960 (3:2 가로), 다크 테마, Airbus B612 글꼴
- 검수 결과: **승인 (2026-10-22)**. 수정 요청 없음. 야간 모드는 추후 검토한다.
- 디자인 시안 v2 (2026-11-07, 같은 캔버스 맨 아래 줄): FCU와 FLIGHT를 한 화면(FLY)으로 합치고 MAP 탭(지도·경로·내 위치)을 추가. 사용자 요청: "화면이 분리되어 있으니 보기가 영 불편". **승인 (2026-11-07)**. 수정 요청: 비행 단계 막대가 위 정보와 겹침 → 정보 띠 높이를 늘려 해결. 배경 지도는 권장안(인터넷 타일)으로 진행. CARTO 다크 타일이 API 키를 요구해 야간은 OpenTopoMap 색 반전으로 대체.

- MCDU 탭 시안 (2026-12-18): https://claude.ai/artifact/RGRdJw5kUesDyDyRUm2Jac
  - 왼쪽 자동 입력(ROUTE·연료 값 → MCDU 6단계), 오른쪽 터치 MCDU 키패드 + 화면(FBW SimBridge)
  - 사용자 요청: "첨부터 경로 입력할때 너무 힘들어요", FBW·기본 A320 둘 다, 방식은 A+B(자동 입력 + 터치 키패드)
  - **승인 (2026-12-18)**. 수정 요청 없음. SimBridge를 몰라도 쓸 수 있게(없으면 키패드·고정 위치 단계만), MobiFlight Connector는 켜 둘 필요 없음(WASM 모듈만)
- CHECKLIST 개선 시안 (2026-12-18): https://claude.ai/artifact/FZ2bmvd9F8eEYNnT5YdVmj
  - 사용자 요청: "체크리스트에 따라 버튼이나 스위치 하나하나 체크할 수 있도록". 범위는 콜드앤다크부터 전부, 자동 체크 + 수동, 기본 A320 먼저 (사용자 선택)
  - 스위치마다 한 줄, 콕핏 위치(오버헤드·페데스탈·FCU/EFIS·메인 패널·MCDU)별 묶음, 줄 오른쪽에 자동/지금 OFF/직접 표시
  - **승인 (2026-12-19)**. 수정 요청 없음
- PREP 연료·무게 시안 (2026-12-19): https://claude.ai/artifact/GqTsKDc6rpPZXcrzvRVWja
  - 사용자 질문: "simbrief를 쓰지 않으면 연료량이나 그런것들 계산이 불가능한건가요?" → EFB 계산(넣을 연료) + 시뮬레이터 실제값(넣은 무게·연료)을 같이 쓰기로 결정
  - **승인 (2026-12-19)**. 수정 요청 없음
- CHECKLIST v3 시안 (2026-12-19): https://claude.ai/artifact/RyGHQScJt7wryDPkDNdPVF
  - 사용자 요청: "FBW는 첨부터 끝까지 실기체와 동일하게 … 펌프 눌러주는것도 없고 … 따라 하면 이륙하는데 문제가 없게. PREP의 내용과 체크리스트가 겹치면 PREP를 삭제해도 괜찮을듯"
  - 결정(사용자 선택): 두 기체 한 흐름 + 기체별 표시, PREP 탭 없애고 카드로 체크리스트에 합침, FBW L:Var 읽기 추가
  - 에어버스 노멀 절차 18단계, 이륙·착륙은 손 동작 순서대로, '지금 할 것' 강조, 기본 기체에서 동작이 없을 수 있는 줄은 흐리게 '생략 가능'
  - **승인 (2026-12-19)**. 수정 요청 없음 ("시작하세요")
- CHECKLIST 위치 안내(?) 시안 (2026-12-21): https://claude.ai/artifact/Ki7CS2jYyupdMHq8g4vQXi
  - 사용자 요청: "체크리스트의 항목마다 우측에 물음표 동그라미를 두고 그거 누르면 실제 어디있는지 이미지로 플로팅 띄워줄 수 있나? FBW에는 익숙하지 않다보니 어디 그 버튼이 있는지를 모르겠어"
  - 결정(사용자 선택): 직접 그린 패널 도식(인터넷 없이, FBW·기본 A320 같은 그림), 모든 줄에 ?
  - 창: ① 어느 패널(오버헤드 · 조종석 앞쪽 · 시뮬레이터 화면 전체에서 주황 칸) + ② 그 안에서(스위치를 주황 테두리, 다음에 누를 곳은 파란 점선 2) + 한 줄 설명, 이전 줄 · 다음 줄
  - Cessna 172는 시안에서 빠졌다가 사용자 요청("Cesna도 해주면 좋을 듯..", 2026-12-21)으로 같은 화면 · 같은 그림 방식으로 추가 (152도 같은 체크리스트 · 그림)
  - **승인 (2026-12-21)**. 수정 요청 없음 ("시작해주세요")
- CHECKLIST 위치 안내 · 실제 사진 시안 (2026-12-24): https://claude.ai/artifact/PoNRtS9cjDn1c4vGoScA3z
  - 사용자 요청: "이미지를 실제 기체 이미지를 쓰는게 좋겠네요 알아보기가 힘들어요" → 사진 출처는 위키미디어 공용(CC 라이선스) 선택
  - 시안: 같은 창에 ① 사진 전체 + 주황 네모, ② 같은 사진 확대 + 주황 동그라미, 아래 출처 한 줄. 사진 6~7장(A319 오버헤드, A320 오버헤드, A321 정면, A318 페데스탈, A320 스로틀, MCDU, Cessna 172SP G1000). flyPad · 툴바 · ATC 창 · EFB · 사이드스틱 · Cessna 바닥 · 외부는 지금 그림 유지
  - 사용자 의견: "flight simulator 패널 화면이면 더 좋겠는데.." → 사용자가 FBW A32NX 화면 13장을 직접 찍어 줌(오버헤드 2, 글레어실드, 기장 쪽 · 가운데 계기판, MCDU·ECAM, 페데스탈 앞 · 뒤, 뒤쪽 오버헤드, flyPad 4). 시안을 이 화면으로 바꿈. Cessna · 기본 A320 툴바 · ATC 창은 그림 유지, 필요하면 따로 요청
  - 화면에서 확인: flyPad Dashboard 버튼은 "Import SimBrief Data", 바퀴 쵸크는 Ground › Services의 "Wheel Chocks" (안내 글 고칠 것)
  - **승인 (2026-12-24)**. 수정 요청 없음 ("승인합니다"). 찍은 화면도 GitHub 저장소에 같이 올리기로 함
- ATC 탭 시안 (2026-12-31): https://claude.ai/artifact/T2MAWT2ai2M67eZVuWwc5w
  - 사용자 요청: "이 EFB와 연동되는 ATC가 있으면 좋을 것 같아요". 출발 공항만 찍고 시작하면 기본 ATC가 VFR로만 관제하기 때문
  - 버튼 응답형 IFR 관제: 영어 지시 + 한국어 뜻, 복창 버튼, 관제 지시값, 다른 탭에서는 위쪽 호출 띠. 탭은 6개가 됨
  - 1차 제외: 마이크 음성 인식, 레이더 벡터, 항공기 간격 분리, 상세 택시 경로
  - **승인 (2026-12-31)**. 수정 요청 없음 ("승인, 개발 시작")
  - 시안과 다른 점: 이륙 허가 전에 '이륙 준비 완료' 버튼, 접근 관제가 한 번 더 내리는 강하 지시(STAR 마지막 고도 제한)를 추가. 실제 값이 다르면 'COM1 · 스쿼크 다시 맞추기' 버튼이 나옴
- ATC 음성 복창 · 상세 택시 경로 시안 (2026-12-31): 위 ATC 시안 문서의 6~9번 화면
  - 사용자 요청: "1, 4는 넣고싶어요" (1차 범위에서 뺀 마이크 음성 인식, 상세 택시 경로)
  - 음성: 태블릿 버튼을 누르는 동안 게임 PC 마이크로 듣는다 (태블릿 브라우저는 http에서 마이크를 못 쓴다). Windows 내장 영어 인식으로 핵심 값만 비교하고, 복창 버튼은 그대로 둔다
  - 택시: Little Navmap DB의 유도로 연결로 주기장 ↔ 활주로 경로 계산. 다른 활주로를 건너기 전에는 정지 지시와 횡단 허가
  - **승인 (2026-12-31)**. 수정 요청 없음 ("승인, 둘 다 개발")
  - 시안과 다른 점: MAP 탭 택시 지도에 '일반 지도' / '택시 지도' 전환 버튼 추가, 택시 카드에 남은 거리 표시. 활주로 앞에서 자동으로 부르지 않을 때 누르는 '○○ 앞 도착' 버튼 추가

## 목표
남는 태블릿을 조종석 옆 보조 화면 겸 터치 조작판으로 쓴다.

## 구성
```
[FS2020 PC] SimConnect ⇄ 브리지 서버 ──(LAN, WebSocket)──▶ [태블릿] 브라우저 UI
```
- 브리지 서버 하나가 SimConnect · MobiFlight WASM · SimBridge 연결을 맡고, 화면은 WebSocket으로 받기만 한다.

## 주요 기능
- FCU 터치 조작: SPD / HDG / ALT / VS, LOC / APPR, AP · A/THR, Sim rate
- 비행 정보: 비행 단계 자동 감지, 연료, 다음 지점, 남은 거리
- 경로: Little Navmap DB로 SID · 항로 · STAR · 접근 계산, MSFS `.PLN` 저장, 지도에 표시
- MCDU 자동 입력(INIT A · 출발 · 항로 · 도착 · INIT B · PERF)과 터치 키패드 (MobiFlight WASM, FBW는 SimBridge)
- 체크리스트: 에어버스 절차 18단계(기본 A320 · FBW), Cessna 172/152. 줄마다 스위치 위치 안내
- ATC: ROUTE 경로로 진행하는 버튼 응답형 IFR 관제 (허가 → 푸시백 · 택시 → 이륙 → 출발 · 항로 → 강하 · 접근 → 착륙). 고도 이탈 경고, 고도 · 직행 · 활주로 변경 · 회항 · 복행 · IFR 취소 요청. 유도로 이름까지 나오는 택시 경로와 지도, 마이크로 말하는 영어 복창
- 음성 콜아웃과 체크리스트 음성 진행 (게임 PC 스피커)

## 설계 원칙
- 터치 우선 UI: 큰 버튼, 높은 대비, 야간 모드
- FBW와 기본 기체의 변수 차이는 브리지 서버에서 기체 판별 후 흡수한다.

## 실행 방법 (FS2020 PC)

### 준비 (최초 1회)
1. [Node.js](https://nodejs.org/) LTS(22.13 이상)를 설치한다. ROUTE 탭이 Node 내장 SQLite를 쓴다.
2. 이 폴더를 FS2020이 설치된 PC로 복사한다.
3. ROUTE용으로 Little Navmap에서 MSFS 2020 Scenery Library를 한 번 불러온다. 브리지가 `%APPDATA%\ABarthel\little_navmap_db\little_navmap_msfs.sqlite`를 자동으로 찾는다.
4. MCDU 탭을 쓰려면 아래 "MCDU 탭 준비"를 본다.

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
| `--mock --mock-flight=route` | 모의 비행이 ROUTE 경로와 관제 허가, FCU 고도를 따라간다 (ATC 확인용, 경로를 먼저 불러올 것). `--mock-speed=40`으로 배속 (기본 15). 40을 넘기면 접근 · 착륙 허가가 나오기 전에 착륙해 버리므로 접근까지 볼 때는 15로 |
| `--mock --mock-voice=slip` | 모의 음성 인식이 첫 복창의 스쿼크 끝 두 자리를 바꿔 듣는다 (틀린 복창 확인용). 옵션이 없으면 화면 문장을 그대로 들은 것으로 친다 |
| `start-efb.bat --mock` / `--port=9000` | 배치 파일에 옵션 전달 |
| `--navdb=경로` | Little Navmap DB 위치 지정 (기본: `%APPDATA%` 위치, 없으면 프로젝트 안 또는 옆의 `data/` 폴더) |
| `--simbridge=주소:포트` | FBW SimBridge 위치 (기본 `127.0.0.1:8380`, 환경 변수 `SIMBRIDGE`도 가능) |
| `--simbridge-exe=경로` | SimBridge 실행 파일 직접 지정 (기본: FlyByWire Installer 설정이나 Community 폴더에서 `flybywire-externaltools-simbridge\fbw-simbridge.exe`를 찾음. 환경 변수 `SIMBRIDGE_EXE`도 가능) |
| `--no-simbridge-start` | SimBridge 자동 실행 끄기 (환경 변수 `SIMBRIDGE_START=0`도 가능) |
| 주소 끝에 `#fly` | 해당 탭으로 시작 (`#map`, `#route`, `#atc`, `#mcdu`, `#checklist`). 옛 주소 `#fcu` · `#flight`는 FLY, `#prep`은 CHECKLIST로 열린다. `#voice`는 음성 설정 패널을 연 채로 시작 |

### MCDU 탭 준비
- **MobiFlight WASM 모듈**이 필요하다. Community 폴더에 `mobiflight-event-module`이 있으면 된다. MobiFlight Connector를 설치·업데이트할 때 같이 깔린다. 없으면 Connector의 Extras 메뉴에서 WASM 모듈을 설치한다. Connector 프로그램은 켜 둘 필요가 없고, 켜 둬도 충돌하지 않는다(채널을 따로 쓴다).
- **FBW SimBridge**(선택): FlyByWire Installer → SimBridge에서 설치한다. FBW 기체를 타면 브리지가 SimBridge가 꺼져 있는지 15초마다 보고, 꺼져 있으면 직접 켠다(설치 프로그램과 같은 `--hide` 옵션, 같은 PC 주소일 때만, 90초 간격 최대 3번). 실행 파일을 못 찾으면 콘솔에 안내가 뜨고, 그때는 직접 켜거나 `--simbridge-exe=경로`로 지정한다. 켜져 있으면 FBW MCDU 화면이 태블릿에 보이고, 출발·항로·도착까지 화면을 읽으며 자동으로 넣는다. 없으면 INIT A, INIT B, PERF만 자동, 경로는 키패드로 넣는다.
- 기본 A320은 MCDU 화면을 밖에서 읽을 수 없다. 경로는 월드맵에서 `.PLN`을 불러오고(체크리스트 POWER UP), MCDU 탭은 INIT(편명·CI·순항고도)과 PERF만 넣는다.

| 상황 | 키 전달 | 화면 | 자동 입력 |
|---|---|---|---|
| FBW + SimBridge | SimBridge | 보임 | 6단계 전부 (화면을 보며 목록에서 줄을 찾는다) |
| FBW, SimBridge 없음 | MobiFlight WASM | 없음 | INIT A, INIT B, PERF (줄 위치 고정, 시간 간격) |
| 기본 A320 | MobiFlight WASM | 없음 | INIT A(FROM/TO 제외), PERF |

### ATC 탭 쓰는 법
- ROUTE에서 경로를 불러오고 월드맵에서는 출발 공항만 찍어 시작한다. ATC 탭에서 "IFR 허가 요청"을 누르면 시작된다. 비행 중에 시작하면 "관제 이어받기"로 지금 위치부터 받는다.
- **기본 ATC와 별개다.** 기본 ATC 창은 이 관제를 모르므로 쓰지 않는다. AI 항공기와의 간격, 레이더 벡터는 없다.
- **택시 경로**: 지금 위치에서 활주로까지, 착륙 후에는 게이트까지 유도로 이름으로 지시하고 ATC · MAP 탭에 지도로 보여 준다. 다른 활주로를 건너야 하면 그 앞에서 멈추고 횡단 허가를 복창한 뒤 건넌다. DB에 유도로 이름이나 연결이 없는 공항은 이름 없이 "정지 위치까지 택시"로 지시한다. 실제 공항 차트의 일방통행이나 폐쇄 유도로는 모른다.
- **말로 복창**: 하늘색 마이크 버튼을 누르고 있는 동안 영어로 말하고 뗀다. 활주로 · 고도 · 스쿼크 · 주파수 같은 핵심 값만 비교하고, 틀리거나 빠진 값만 다시 묻는다. "unable", "say again"도 된다. 마이크는 태블릿이 아니라 **게임 PC**의 기본 녹음 장치를 쓴다. Windows에 영어 음성 인식이 없으면 버튼이 꺼지고 이유가 나온다 (설정 > 시간 및 언어 > 언어에서 영어(미국)를 음성 포함으로 추가). 복창 버튼은 언제나 쓸 수 있다.
- 복창하면 COM1과 스쿼크를 자동으로 맞춘다. FCU 고도는 직접 돌린다.
- 관제 음성은 VOICE가 켜져 있을 때 게임 PC에서 난다. 콜아웃 · 체크리스트와 구분되게 다른 영어 음성(가능하면 다른 성별)을 자동으로 고르고, 영어 음성이 하나뿐이면 같은 음성을 낮은 톤으로 쓴다 (사용자 요청 2027-01-01). 고른 음성은 처음 말할 때 서버 창 `[voice]` 줄에 나온다. 음성은 Windows 설정 > 시간 및 언어 > 음성에서 추가한다. 콜사인은 SimBrief 편명 → MSFS 항공기 사용자 지정의 항공사 + 편명 → 등록번호(Tail Number) 순으로 쓰고, 모두 없으면 HL7201. 읽은 값은 서버 창 `[simconnect] 콜사인` 줄에 나온다.
- 응답하지 않아도 비행이 다음 단계로 가면 관제가 따라온다. 단, 이륙 직후 출발 관제로 옮기라는 호출에 응답하지 않으면 상승 허가가 나오지 않고 강하 시점까지 기다린다.
- 관제 주파수와 구역은 Little Navmap DB 값이다. 공항에 없는 관제석은 건너뛴다.

### 태블릿 설정 팁
- 화면은 1440×960 기준으로 그리고, 기기 화면 크기에 맞춰 통째로 키우거나 줄인다. 비율이 다르면 남는 방향으로 레이아웃이 늘어난다 (2026-11-07, 1024×768·1280×800·1440×960·1920×1080 모의 확인). 따로 배율을 맞출 필요는 없다.
- 비행 중 화면이 꺼지지 않도록 화면 자동 꺼짐 시간을 늘린다.

## 구조
```
docs/screens/                  README 화면 (모의 모드 캡처)
src/
  shared/protocol.ts           서버 ⇄ UI 메시지 타입
  shared/fuel.ts               SimBrief 없을 때 연료·무게 근사 계산, 시뮬레이터 실제 무게 (서버·화면 공용)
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
  server/route/taxi.ts         유도로 연결로 택시 경로 계산 (활주로 횡단 위치, 게이트, 유도로 이름)
  server/atc/service.ts        관제 진행 (단계, 지시 · 복창, 고도 이탈, 조종사 요청)
  server/atc/stations.ts       경로에서 만나는 관제석과 주파수 고르기
  server/atc/phrases.ts        관제 영어 → 음성용 문장
  server/atc/readback.ts       말로 한 복창에서 핵심 값 비교, 인식기에 줄 낱말
  server/sim/mock-route.ts     관제 확인용 모의 비행 (--mock-flight=route)
  server/voice/                콜아웃 판단(callouts.ts), 설정 저장(settings.ts), 게임 PC 음성(pc-speaker.ts), 마이크 인식(recognizer.ts, System.Speech)
  server/mcdu/service.ts       MCDU 자동 입력 단계와 실행 (화면 읽기 / 고정 위치), 키 전달 경로 선택
  server/mcdu/simbridge.ts     FBW SimBridge 원격 MCDU 웹소켓 (화면 받기, 키 보내기)
  server/mcdu/simbridge-launcher.ts  SimBridge가 꺼져 있으면 켜기 (FBW일 때만, 실행 파일 찾기)
  server/mcdu/fake-fbw.ts      모의 모드(--mock=fbw)용 가짜 FBW MCDU (자동 입력 시험용)
  server/sim/mobiflight.ts     MobiFlight WASM 모듈 client data (계산기 코드로 H 이벤트 실행)
  server/sim/simconnect-source.ts  SimConnect 연결, 비행 데이터 구독
  server/sim/mock-source.ts    모의 데이터
  web/                         태블릿용 웹 UI (Vite + 바닐라 TS)
    public/shots/              위치 안내용 FS2020 화면 (FBW A32NX에서 찍음)
    fcu.ts                     FLY 화면의 FCU 카드 (Airbus / GA 레이아웃, 길게 누르기 반복, 현재 값 줄)
    map.ts                     MAP 탭 (Leaflet + OpenTopoMap, 경로·주변 공항/VOR·내 항공기, 진행 방향 위)
    checklist.ts, checklists.ts  CHECKLIST 탭과 체크리스트 내용 (A320 FLOWS 18단계, 기체별 줄·자동 체크 조건 / Cessna 172)
    locator.ts, locator-data.ts  체크리스트 ? 위치 안내 창과 도식 데이터 (패널 부품 좌표 · 위치 · 줄 이름 연결)
    locator-photos.ts          A320 위치의 FS2020 화면 좌표 (화면 파일은 public/shots/)
    route.ts                   ROUTE 탭
    prep.ts                    체크리스트 카드 (연료 계획·실제 무게, MCDU 상태, V속도). 옛 PREP 탭
    setup.ts                   옛 PREP 입력 순서 (지금은 tons()만 씀)
    taxi-chart.ts              유도로 지도 (ATC · MAP 탭 공용)
    atc.ts                     ATC 탭과 다른 탭 위의 호출 띠
    mcdu.ts                    MCDU 탭 (자동 입력 단계, 터치 키패드, FBW 화면)
    voice.ts                   음성 콜아웃 설정 패널
```

## 보안 (GitHub 공개 전 점검, 2026-11-07)
- 저장소에 비밀값(API 키, 비밀번호, 개인 IP)은 없다. 비행 기록이 담기는 `efb-plan.json`, `efb-voice.json`, 항법 DB(`*.sqlite`)는 `.gitignore`로 뺐다.
- 인증은 없다(집 LAN 전용으로 결정). 대신 다른 웹사이트가 브라우저를 통해 명령을 보내지 못하게 WebSocket과 경로 API에서 Origin을 확인한다.
- 잘못된 주소(`/%E0` 등)로 서버가 죽던 문제를 고쳤다. WebSocket 메시지는 64KB로 제한한다.
- 공유기 포트포워딩으로 외부에 열지 않는다.
- MCDU (2026-12-18): 키 명령은 정해진 MCDU 키 이름만 받는다. 브리지는 MobiFlight WASM에 `(>H:A320_Neo_CDU_1_BTN_<키>)` 형식으로만 보낸다(임의 계산기 코드를 실행하지 않음). SimBridge 화면 글자는 HTML로 해석하지 않고 글자로만 그린다.

## 마일스톤 진행
- [x] M1 브리지 서버 + 실시간 비행 데이터 (FLIGHT 탭, 상태바): 기본 A320 실기 확인 (2026-11-07). 태블릿 LAN 접속은 공유기 설정 후 확인
- [~] M2 FCU 탭 + 기본 기체 어댑터 + Sim rate 조작: 기본 A320 ★ 항목 포함 전부 정상 (2026-11-07). Cessna 미확인
- [~] M3 FBW 어댑터: FBW L:Var + A32NX.FCU_* 이벤트, 모의 데이터로 검증 (2026-11-07), 실기 테스트 대기 (TESTING.md 6장)
- [~] M4 비행 단계 감지 + FLIGHT PHASE 표시 + CHECKLIST (A320 NORMAL / Cessna 172, 단계별 자동 선택): 모의 데이터로 검증 (2026-11-07), 실기 테스트 대기 (TESTING.md 11장)
- [~] M6 PREP 탭: 무게·연료(SimBrief), V속도(SimBrief TLR 또는 A320 근사), 기체별 입력 순서(FBW 8단계 / 기본 A320 9단계 / Cessna 5단계), MSFS .PLN 자동 저장(`문서\Tablet EFB`). 추가 시안 승인 (2026-11-07, 수정 요청 없음). 모의 OFP로 검증, 실기 테스트 대기 (TESTING.md 13장)
- [~] 음성 콜아웃: 상태바 VOICE 버튼과 설정 패널, 콜아웃 9개(기체별 켜고 끄기), 게임 PC 출력(2026-11-07 태블릿 출력 제거, 게임 PC 고정), CHECKLIST 음성 진행과 조이스틱 버튼. 모의 비행으로 검증 (2026-11-07), 실기 테스트 대기 (TESTING.md 14장)
- [~] v2 화면: FCU·FLIGHT를 FLY 하나로 통합, MAP 탭 추가 (서버 `/api/map/nav`: 화면 범위의 공항·VOR·NDB). 시안 v2 승인 (2026-11-07). 모의 데이터로 검증, 실기 테스트 대기 (TESTING.md 15·16장)
- [~] PREP 연료·무게 (SimBrief 없이): FUEL PLAN(승객·화물·대체 공항·추가 연료 → TRIP·비상 5%·최종 예비 30분·TAXI·BLOCK, A320neo 근사) + IN SIM(`TOTAL WEIGHT`·`FUEL TOTAL QUANTITY WEIGHT`로 탑재 연료·ZFW·TOW, 계획과 비교, 이륙 후에는 이륙 전 값 유지). V속도 근사값과 MCDU INIT B·PERF 자동 입력이 이 값을 씀. 공용 계산 `src/shared/fuel.ts`. 시안 승인 (2026-12-19). 모의 데이터로 검증, 실기 테스트 대기 (TESTING.md 19장)
- [~] CHECKLIST v3 (에어버스 전체 절차): 18단계(POWER UP → OVERHEAD SCAN → FUEL & LOAD → FMS PREP → COCKPIT PREP → BEFORE START → ENGINE START → … → TAKEOFF 조작 → … → LANDING 구성 → … → SECURING). FBW·기본 A320 한 흐름에 기체별 줄(flyPad / 툴바), 기본 기체 '생략 가능' 줄은 진행에서 뺌. FBW L:Var 35개(`FBW_SWITCH_VARS`, FBW일 때만 따로 요청)로 펌프·ADIRS·PACK·BLEED·HYD·조명·자동 브레이크·AP·TCAS 자동 체크. 이륙 속도(100kt·V1·VR)·MCDU 단계별 상태·탑재 연료/TOW도 자동. '지금 할 것' 강조. PREP 탭 없앰 → 카드(FUEL & LOAD, FMS PREP, TAKEOFF)로 이동, 탭 5개. 시안 승인 (2026-12-19). 모의 비행(FBW·기본 A320)으로 검증, 실기 테스트 대기 (TESTING.md 20장)
- [~] CHECKLIST 위치 안내(?): A320 체크리스트 모든 줄 오른쪽에 ? 버튼 → 떠 있는 창에 전체 지도(오버헤드 · 조종석 앞쪽 · 시뮬레이터 화면) + 세부 도식 26장(오버헤드 12 · 앞쪽 10 · flyPad · 툴바 · 월드맵 · EFB 카드), 위치 98곳. Cessna 172/152: 조종석 지도 1장 + 세부 8장(스위치 패널 · 출력 레버 · 비행 계기 · 엔진 계기 · 무전기 · 바닥 · 조종간 · 밖), 위치 27곳(G1000 · 클래식 차이는 설명 글로). 그림은 `src/web/locator-data.ts`의 부품 좌표로 그림(사진 아님). flyPad 메뉴 이름은 docs.flybywiresim.com flyPadOS 3 문서 기준으로 맞추고 체크리스트 안내 글도 고침. 시안 승인 (2026-12-21). 모의 비행(FBW·기본 A320)으로 검증, 실기 테스트 대기 (TESTING.md 21장)
- [~] CHECKLIST 위치 안내 · FS2020 화면 (2026-12-24): 사용자가 FBW A32NX에서 찍은 화면 12장(`src/web/public/shots/`, 1.35배 밝게 보정)으로 A320 위치 86곳을 바꿈. ① 패널 전체 화면에 주황 네모, ② 확대 화면에 주황 · 파란 동그라미(1 → 2 순서). 좌표는 `src/web/locator-photos.ts`. 그림 그대로인 곳 12곳: ADIRS 정렬, 브레이크 · 사이드스틱, flyPad Pushback, 기본 A320 툴바 · ATC 창 · 월드맵, EFB 카드. Cessna는 그림 그대로. 화면을 보고 flyPad 안내 글을 고침(Import SimBrief Data, Wheel Chocks는 Services). 모의 비행(FBW · 기본 A320)으로 확인, 실기 테스트 대기 (TESTING.md 23장)
- [~] SimBridge 자동 실행 (2026-12-24): FBW 기체일 때 꺼져 있으면 브리지가 켠다. 실행 파일은 FlyByWire Installer 설정·UserCfg.opt의 Community 폴더에서 찾는다. 가짜 설치 폴더로 찾기·켜기·다른 PC 주소 건너뛰기 확인. 실기 테스트 대기 (TESTING.md 22장)
- [x] CHECKLIST v2 → v3로 대체: 기본 A320 13단계(COLD & DARK ~ SECURING) 스위치 단위, 표준 SimVar 19개로 자동 체크(현재 목록에서 맞으면 체크해 두고 유지), MCDU 자동 입력 완료 연동, 남은 것만 보기. FBW는 기어·플랩·스포일러·엔진·MCDU만 자동, Cessna는 기존 목록(수동). 시안 승인 (2026-12-19). 모의 비행으로 자동 체크·풀기·리셋·스크롤 유지 검증 (2026-12-19), 실기 테스트 대기 (TESTING.md 18장)
- [~] MCDU 탭: 시안 승인 (2026-12-18). 자동 입력 6단계(INIT A / 출발 / 항로 / 도착 / INIT B / PERF) + 터치 키패드. FBW 페이지 배치와 SimBridge 메시지 형식은 FBW·SimBridge 소스로 확인. 모의 FBW MCDU로 6단계 전체, 오류 후 계속, 화면 없는 경우(기본 A320 / SimBridge 없는 FBW) 키 순서 검증 (2026-12-18). 실기 테스트 대기 (TESTING.md 17장)
- [~] ATC 탭: 버튼 응답형 IFR 관제. 시안 승인 (2026-12-31). 모의 비행(RKSS → RKPC)으로 허가부터 주기장까지, 고도 이탈, 따를 수 없음, 무응답, 고도 · 직행 · 활주로 변경 · 회항 · 복행 · IFR 취소 · 이어받기 확인. COM1 · 스쿼크 설정과 음성은 실기 테스트 대기 (TESTING.md 24장)
- [~] ATC 택시 경로 · 음성 복창: 시안 승인 (2026-12-31). 모의 비행으로 유도로 지시, 활주로 횡단, 게이트까지 택시, 틀린 복창 다시 묻기 확인. **마이크 인식(Windows System.Speech)은 개발 환경에서 실행하지 못했으므로** 실기 확인 필요 (TESTING.md 25장)
- [~] M5 ROUTE: FS2020 항법 데이터(Little Navmap DB)로 경로 계산, SimBrief는 연료·CI·대체 공항만, 위치 기준 진행 표시, FLIGHT 탭 NEXT WPT/DESTINATION: 모의 데이터로 검증 (2026-11-07), 실기 테스트 대기 (TESTING.md 12장)

## 라이선스
- 이 프로젝트의 코드와 문서: [MIT](LICENSE)
- 함께 쓰는 라이브러리와 데이터는 각자의 라이선스를 따른다. 저장소에는 포함하지 않고 `npm install`이나 실행할 때 받는다.
  - Leaflet: BSD-2-Clause · B612 / B612 Mono 글꼴: OFL-1.1 · ws: MIT · node-simconnect: LGPL-3.0 (수정 없이 npm 패키지로 사용)
  - 지도 배경: © OpenStreetMap contributors, SRTM · © OpenTopoMap (CC-BY-SA). 화면에 출처를 표시한다
  - FS2020 항법 데이터(Little Navmap DB)는 사용자 PC에서 만든 것을 읽기만 하며 배포하지 않는다
- Microsoft Flight Simulator, Airbus, FlyByWire, Cessna, SimBrief는 각 소유자의 상표이며 이 프로젝트와 관계가 없다.
