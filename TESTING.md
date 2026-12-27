# 02. Tablet EFB 실기 테스트 가이드

개발 환경(Linux)에서는 모의 데이터로만 검증했다. 이 문서는 집의 FS2020 PC와 태블릿로 실제 동작을 확인하는 절차다.
> **v2 화면 (2026-11-07):** FCU 탭과 FLIGHT 탭이 **FLY** 탭 하나로 합쳐졌다. 아래에서 `FCU 탭`·`FLIGHT 탭`은 FLY 화면의 FCU 카드(아래쪽)와 정보 띠(위쪽)·카드의 `현재` 줄을 뜻한다. FLY와 MAP 전용 항목은 15·16장.

각 항목의 **결과** 칸에 `O` / `X` / `?`를 적고, 이상한 점은 **메모**에 적는다. 끝나면 결과표와 콘솔 로그를 그대로 전달하면 된다.

- 대상 버전: M1(실시간 비행 데이터) + M2(FCU 조작, Sim rate)
- 예상 소요 시간: 약 40~60분

---

## 테스트 기록

| 날짜 | 범위 | 결과 |
|---|---|---|
| 2026-11-07 | 기본 A320, 게임 PC 로컬 브라우저 (2~4장, 7장) | 모두 정상. ★ 가정 항목도 실제 동작과 일치 |
| 남은 것 | 태블릿 LAN 접속(2장, 8장), Cessna(5장), FBW FCU(6장, M3) | |

## 0. 사전 준비

| # | 할 일 | 확인 |
|---|---|---|
| 0-1 | FS2020 PC에 [Node.js](https://nodejs.org/) **LTS** 설치 (설치 후 `cmd`에서 `node -v` → **`v22.13` 이상**. ROUTE 탭에 필요, 그보다 낮으면 ROUTE만 안 됨) | ☐ |
| 0-2 | `02-tablet-efb` 폴더를 FS2020 PC로 복사. **`node_modules`는 빼고** 복사한다 (개발 서버의 것은 Windows에서 안 돌아간다. 같이 복사됐으면 `start-efb.bat`이 지우고 다시 설치한다). 기존 폴더에 덮어써도 된다 | ☐ |
| 0-3 | ROUTE용: Little Navmap에서 **Scenery Library → Load Scenery Library → MSFS 2020**을 한 번 실행해 둔다 (이미 했다면 생략) | ☐ |
| 0-3 | FS2020 PC와 태블릿을 **같은 공유기(와이파이)**에 연결 | ☐ |
| 0-4 | 디스플레이 배율은 그대로 둬도 된다 (화면이 기기 크기에 자동으로 맞춰짐) | ☐ |
| 0-5 | 태블릿의 화면 자동 꺼짐을 30분 이상 또는 "안 함"으로 변경 | ☐ |

> MobiFlight는 그대로 켜 두어도 된다. SimConnect는 여러 프로그램이 동시에 접속할 수 있다. 오히려 기존 패널이 계속 정상 동작하는지도 함께 본다.

---

## 1. 모의 데이터로 사전 점검 (FS2020 없이, 5분)

FS2020을 켜기 전에 설치, 네트워크, 화면부터 확인한다.

1. `02-tablet-efb` 폴더에서 주소창에 `cmd`를 입력해 명령 프롬프트를 연다.
2. `start-efb.bat --mock` 실행. 첫 실행은 설치와 빌드 때문에 1~3분 걸린다.
3. **Windows 방화벽** 창이 뜨면 **개인 네트워크 허용**을 누른다.
4. 콘솔에 나온 `http://192.168.x.x:8787` 주소를 태블릿 브라우저에서 연다. Windows는 `F11`로 전체화면.

| # | 확인 내용 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 1-1 | 태블릿에서 페이지 열림 | 상단 상태바, 하단 탭 4개가 보임 | | |
| 1-2 | 상태바 | 초록 점 `CONNECTED`, `A320neo`, 주황 `MOCK` 표시 | | |
| 1-3 | FLIGHT 탭 | 6칸 숫자가 계속 바뀜, 숫자가 칸 밖으로 넘치지 않음 | | |
| 1-4 | FCU 탭 | SPD/HDG/ALT/V/S 4칸 + 모드 버튼 6개 | | |
| 1-5 | FCU 터치 | SPD `+`를 누르면 값이 변하고, 길게 누르면 빠르게 변함 | | |
| 1-6 | 화면 꽉 참 | 스크롤바 없이 화면에 딱 맞음 (안 맞으면 배율과 해상도를 메모) | | |

확인이 끝나면 콘솔에서 `Ctrl+C`로 종료한다.
Cessna 화면을 미리 보려면 `start-efb.bat --mock=cessna`로 실행한다.
모의 데이터는 약 3분짜리 김포(RKSS) → 제주(RKPC) 비행을 반복한다. 비행 단계, 체크리스트 자동 선택, ROUTE 진행 표시를 FS2020 없이 볼 수 있다 (ROUTE에서 RKSS → RKPC를 직접 계산해 두면 진행이 보인다).

---

## 2. 연결 테스트 (M1)

1. `start-efb.bat`을 실행한다(옵션 없이). 콘솔에 `연결 실패, 5초 후 재시도`가 반복되는 것이 정상이다(FS2020이 꺼져 있으므로).
2. 태블릿에서 페이지를 열어 둔 채로 FS2020을 실행한다.

| # | 확인 내용 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 2-1 | FS2020 실행 전 | 상태바: 주황 점 `시뮬레이터 대기 중` | | |
| 2-2 | FS2020 메인 메뉴 도달 | 콘솔에 `[simconnect] 연결됨: KittyHawk` 비슷한 문구, 상태바 `CONNECTED` | | |
| 2-3 | 비행 시작 (아무 기체나) | 콘솔에 `[simconnect] 기체: ... (kind)` 출력, 상태바에 기체명 표시 | | |
| 2-4 | 브리지(콘솔 창) 종료 후 재실행 | 태블릿에 빨간 점 `브리지 서버 연결 끊김` 표시 후, 재실행하면 새로고침 없이 자동 복구 | | |
| 2-5 | FS2020 종료 | 상태바 `시뮬레이터 대기 중`으로 바뀌고, 콘솔에 재접속 시도 | | |
| 2-6 | MobiFlight 패널 | 브리지 실행 중에도 기존 패널(기어, AP, 고도 노브, LED)이 정상 동작 | | |

---

## 3. 비행 데이터 확인 (M1), 기체별

각 기체로 공중에 뜬 상태(활주로 시작 후 이륙, 또는 공중 시작)에서 계기와 FLIGHT 탭 값을 비교한다.

| # | 항목 | 비교 대상 | 기본 A320 | FBW A32NX | Cessna 172 | 메모 |
|---|---|---|---|---|---|---|
| 3-1 | 상태바 기체명 | — | `A320neo` | `FBW A32NX` | 기체 제목 | |
| 3-2 | IAS | PFD 속도 테이프 | | | | |
| 3-3 | ALT | PFD 고도 (기압 설정이 같을 때) | | | | |
| 3-4 | V/S | PFD 상승률 | | | | |
| 3-5 | HDG | PFD/나침반 방향 | | | | |
| 3-6 | GS / WIND | ND 좌상단 GS, 바람 | | | | |
| 3-7 | FUEL (kg) | ECAM/연료 페이지 (Cessna는 무시해도 됨) | | | | |
| 3-8 | ALT 칸 TGT | FCU 고도창 | | | | ※ FBW는 다를 수 있음 (M3 대상) |
| 3-9 | 지상/공중 | 상태바 `GROUND` / `AIRBORNE` 전환 | | | | |
| 3-10 | UTC | 시뮬레이터 시각(Zulu) | | | | |
| 3-11 | 갱신 부드러움 | 숫자가 끊기지 않고 갱신되는지 (태블릿 발열과 버벅임) | | | | |

> 콘솔에 `기체: ...` 줄의 **기체 제목 전체**를 메모해 두면 기체 판별 규칙을 다듬는 데 쓴다.

---

## 4. FCU 조작 (M2): 기본 A320

FCU 화면을 띄워 놓고 태블릿으로 조작하면서 가상 콕핏의 FCU가 같이 바뀌는지 본다.
**★ 표시는 실제 동작을 모른 채 가정하고 구현한 부분**이라 특히 결과가 중요하다.

| # | 조작 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 4-1 | SPD `+` / `−` 한 번 | 콕핏 SPD 창 값 ±1 | | |
| 4-2 | SPD 길게 누름 | 연속 증가, 약 1.5초 뒤 5씩 빨라짐 | | |
| 4-3 | SPD PULL ★ | 선택 속도 모드로 전환, EFB에 주황 숫자와 `SELECTED` | | |
| 4-4 | SPD PUSH ★ | 관리 속도로 전환, EFB에 `---`와 하늘색 점, `MANAGED` | | |
| 4-5 | HDG `+` / `−` | 콕핏 HDG 값 ±1, 360↔001 넘김 정상 | | |
| 4-6 | HDG PULL / PUSH ★ | 콕핏에서 HDG 선택 / NAV 관리로 전환 | | |
| 4-7 | ALT STEP 100 / 1000 | 100 또는 1000 단위로 변경, 1000 단위는 천 단위로 맞춰짐 | | |
| 4-8 | ALT PULL ★ | 선택 상승/강하(OP CLB/OP DES) 시작 | | |
| 4-9 | ALT PUSH ★ | 관리 상승/강하(CLB/DES) | | |
| 4-10 | V/S `+` / `−` | 100fpm 단위로 변경 | | |
| 4-11 | V/S PULL ★ | V/S 모드 진입 | | |
| 4-12 | V/S PUSH ★ | 레벨 오프 (V/S 0) | | |
| 4-13 | AP1 | 콕핏 AP1 켜짐/꺼짐, EFB LED 같이 변경 | | |
| 4-14 | A/THR ★ | A/THR 켜짐/꺼짐, EFB LED 상태 일치 | | |
| 4-15 | LOC ★ | LOC 모드 무장 (ILS 접근 중 테스트), EFB LED 일치 | | |
| 4-16 | APPR | APPR 모드 무장, EFB LED 일치 | | |
| 4-17 | AP2 / EXPED | 비활성(`N/A`) 표시, 눌러도 아무 일 없음 | | |
| 4-18 | 콕핏에서 직접 조작 | 마우스나 MobiFlight 노브로 바꾼 값이 EFB에도 반영됨 | | |
| 4-19 | MobiFlight 고도 노브 | EFB에서 ALT를 바꾸면 LED 패널 목표 고도도 같이 바뀜 | | |

★ 결과가 기대와 다르면 메모에 **콕핏에서 실제로 일어난 일**을 적어 준다. 예: "PUSH 해도 아무 변화 없음", "PULL 하니 HDG가 아니라 TRK 모드가 됨".

---

## 5. FCU 조작 (M2): Cessna 172 / 152

| # | 조작 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 5-1 | C172: FCU 탭 | HDG/ALT/V/S 3칸 + AP/HDG/NAV/APR/REV/ALT 버튼 | | |
| 5-2 | HDG `+` / `−` | 헤딩 버그 이동 | | |
| 5-3 | HDG SYNC | 헤딩 버그가 현재 기수 방향으로 이동 | | |
| 5-4 | ALT `+` / `−` (100 / 1000) | AP 목표 고도 변경 (G1000 PFD 상단) | | |
| 5-5 | V/S `+` / `−`, `V/S 0` | AP 상승률 변경 / 0 | | |
| 5-6 | AP / HDG / NAV / APR / ALT | 각 모드가 켜지고 꺼짐, LED 일치 | | |
| 5-7 | REV | 백코스 모드 (지원하지 않는 계기면 무시) | | |
| 5-8 | C152: FCU 탭 | `Cessna 152에는 오토파일럿이 없습니다.` 안내 | | |

---

## 6. FCU 조작 (M3): FBW A32NX

콕핏 전원을 켜고 FBW가 준비될 때까지(약 1분) 기다린 뒤 시작한다. 모두 ★다. FBW L:Var와 커스텀 이벤트 이름을 문서 기준으로 넣었고 실기에서는 아직 확인하지 않았다.
값 조작은 실제 노브처럼 INC/DEC 이벤트를 여러 번 보낸다. 콘솔에 `exception`이 찍히면 그 줄을 그대로 복사한다.

| # | 확인 내용 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 6-1 | FCU 탭 표시 | A320 레이아웃. AP2, EXPED도 활성(N/A 아님) | | |
| 6-2 | SPD/HDG/ALT/V/S 값 | 콕핏 FCU 창과 같은 값. 관리 모드면 `---`와 점 | | |
| 6-3 | SPD `+` 5번 빠르게 | 콕핏 SPD가 정확히 5 증가 | | |
| 6-4 | SPD 길게 누름 | 1씩 → 5씩 빠르게 | | |
| 6-5 | HDG `+`/`−`, 길게 누름 | 1씩 → 10씩 | | |
| 6-6 | ALT STEP 100으로 `+` | 100 증가. 콕핏 FCU 100/1000 스위치가 100으로 바뀜 | | |
| 6-7 | ALT STEP 1000으로 `−` | 1000 감소. 콕핏 스위치가 1000으로 바뀜 | | |
| 6-8 | SPD PULL / PUSH | 선택 속도 / 관리 속도. EFB `SELECTED`/`MANAGED` 일치 | | |
| 6-9 | HDG PULL / PUSH | HDG 선택 / NAV | | |
| 6-10 | ALT PULL / PUSH | OP CLB·OP DES / CLB·DES | | |
| 6-11 | V/S PULL 후 `−` 2번 | V/S 모드, -200 | | |
| 6-12 | V/S PUSH | 레벨 오프 (V/S 0) | | |
| 6-13 | AP1, AP2 | 콕핏 버튼 불빛과 EFB LED 일치 | | |
| 6-14 | A/THR | 무장(초록 불빛) 시 EFB LED 켜짐 | | |
| 6-15 | EXPED | EXPED 모드 전환, LED 일치 | | |
| 6-16 | LOC / APPR (ILS 접근 중) | 모드 무장, LED 일치 | | |
| 6-17 | MACH 전환 후 SPD 표시 | 콕핏 SPD/MACH 버튼을 누르면 EFB에 `.78` 형식 | | |
| 6-18 | FLIGHT 탭 목표 고도 | 콕핏 FCU ALT와 같음 | | |

---

## 7. Sim rate (모든 기체)

| # | 조작 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 7-1 | 상태바 `+` | 배속 2배 증가, EFB 값 주황색으로 변경 | | |
| 7-2 | 상태바 `−` | 배속 감소, 1×이면 흰색 | | |
| 7-3 | MobiFlight LED 패널 | 배속 표시가 EFB와 일치 | | |

---

## 8. 태블릿 사용감

| # | 확인 내용 | 결과 | 메모 |
|---|---|---|---|
| 8-1 | 버튼 크기, 누르기 편한지 | | |
| 8-2 | 길게 누르기 속도가 적당한지 (너무 빠름 / 느림) | | |
| 8-3 | 글자 가독성 (낮/밤 조명) | | |
| 8-4 | 30분 이상 켜 두었을 때 발열과 버벅임 | | |
| 8-5 | 야간 모드(붉은 톤)가 필요하다고 느껴지는지 | | |

---

## 9. 문제 해결

| 증상 | 확인할 것 |
|---|---|
| 태블릿에서 페이지가 안 열림 | ① 두 기기가 같은 와이파이인지 ② 콘솔에 나온 `192.168.x.x` 주소를 썼는지 ③ Windows 방화벽: 설정 → 방화벽 → 앱 허용에서 `Node.js`의 "개인" 체크 ④ 네트워크 프로필이 "공용"이면 "개인"으로 변경 |
| `'tsc'은(는) 내부 또는 외부 명령...이 아닙니다` | `node_modules` 폴더를 지우고 다시 실행 (다른 OS에서 설치한 패키지). 새 배치 파일은 자동으로 처리한다 |
| `start-efb.bat`이 바로 꺼짐 | `cmd`를 연 뒤 실행해서 오류 메시지 확인. `node`를 찾을 수 없다면 Node.js를 다시 설치하고 PC를 재부팅 |
| 계속 `시뮬레이터 대기 중` | FS2020이 메인 메뉴까지 완전히 켜졌는지 확인. 콘솔의 `연결 실패` 오류 메시지를 메모 |
| 숫자는 나오는데 FCU 조작이 안 됨 | 콘솔에 `exception`이 찍히는지 확인하고 해당 줄을 그대로 복사 |
| 포트 충돌 (`EADDRINUSE`) | `start-efb.bat --port=9000`으로 실행하고 주소의 포트도 `9000`으로 변경 |
| 코드가 바뀐 뒤 반영 안 됨 | 배치 파일은 매번 다시 빌드한다. `npm start`로 실행했다면 `npm run build` 후 다시 시작. 브라우저는 `Ctrl+F5` |
| ROUTE에 "항법 데이터를 찾지 못했습니다" | 12장 끝의 항법 데이터 확인 참고 |

---

## 10. 결과 전달

1. 위 표의 결과와 메모 칸을 채운다(이 파일을 직접 수정해도 된다).
2. 콘솔 창 내용을 전부 선택해 복사(`Ctrl+A`가 안 되면 창 제목 우클릭 → 편집 → 모두 선택)한 뒤 텍스트 파일로 저장한다.
3. 둘을 전달하면 ★ 항목을 실제 동작에 맞게 고친다.

---

## 11. 비행 단계와 CHECKLIST (M4)

기체는 아무거나 된다. 한 번 실제로 이륙~착륙까지 비행하면서 확인한다 (짧은 구간 추천: RKSS → RKPC 등).
단계는 속도·고도·지면 상태로 추정하므로 공중 단계(상승·순항·강하)는 같은 상태가 약 8초 이어져야 바뀐다.

| # | 확인 내용 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 11-1 | 주기장 | 상태바와 FLIGHT 아래쪽에 `PREFLIGHT` | | |
| 11-2 | 지상 이동 시작 (3kt 이상) | `TAXI`. A320은 TAXI → BEFORE TAKEOFF 순서로 자동 선택 (Cessna는 BEFORE TAKEOFF) | | |
| 11-3 | 활주로 정지 대기 (홀드 쇼트) | 멈춰도 `TAXI` 유지 (PREFLIGHT로 돌아가지 않음) | | |
| 11-4 | 이륙 활주 (40kt 이상) ~ 1500ft | `TAKEOFF` | | |
| 11-5 | 상승 | `CLIMB`. A320은 AFTER TAKEOFF, Cessna는 TAKEOFF / CLIMB 자동 선택 | | |
| 11-6 | 순항 | `CRUISE` (A320은 이 단계 체크리스트 없음, Cessna는 CRUISE) | | |
| 11-7 | 강하 | `DESCENT`. A320은 APPROACH 자동 선택 | | |
| 11-8 | 지면 3000ft 아래 강하 | `APPROACH`. A320은 LANDING 자동 선택 | | |
| 11-9 | 착륙 | `LANDED`. AFTER LANDING 자동 선택. 착륙 활주 중 TAKEOFF로 바뀌지 않음 | | |
| 11-10 | 항목 터치 | 체크 표시, 진행률 증가, 다 체크하면 `다음` 버튼이 초록 | | |
| 11-11 | 직접 다른 목록 선택 | 선택한 목록이 유지됨 (단계가 바뀔 때만 자동 선택) | | |
| 11-12 | 페이지 새로고침 | 체크 상태가 남아 있음 | | |
| 11-13 | `리셋` / `전체 초기화` | 현재 목록 / 모든 목록의 체크가 지워짐 | | |
| 11-14 | Cessna 172로 바꿈 | CESSNA 172 체크리스트로 바뀜 | | |

단계가 이상하게 바뀌면 그때의 속도·고도·V/S를 메모한다(FLIGHT 탭 숫자).

---

## 12. ROUTE (M5)

활주로·SID/STAR·항로는 **FS2020 항법 데이터(Little Navmap DB)**로 계산한다. SimBrief는 대체 공항·순항 고도·CI·연료만 가져온다.
콘솔 시작 부분에 `[route] FS2020 항법 데이터: ...` 줄이 있어야 한다.

| # | 확인 내용 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 12-1 | 콘솔 시작 메시지 | `[route] FS2020 항법 데이터: C:\Users\...\little_navmap_msfs.sqlite` | | |
| 12-2 | SimBrief 웹사이트의 계획 입력 화면 맨 아래 **Generate Flight**로 OFP 생성 후 사용자명 또는 Pilot ID 입력 → `OFP 불러오기` (저장만 하면 "생성된 OFP가 없습니다") | DEP → ARR, ALTN, CRZ ALT, CI, BLOCK FUEL 표시 ★ | | |
| 12-3 | BLOCK FUEL 단위 | SimBrief 설정(kg/lb)과 같음 ★ | | |
| 12-4 | 활주로 | SimBrief 활주로가 FS2020에 있으면 그대로, 없으면 이유가 `활주로:` 줄에 표시 | | |
| 12-5 | 경로를 MCDU에 입력 (FBW) | SID/STAR/항로/접근 이름이 MCDU에 모두 있음 (NOT IN DATABASE 없음) | | |
| 12-6 | 경로가 SimBrief와 다를 때 | 주황 경고 표시. MCDU에서 INIT REQUEST 대신 이 화면 경로로 입력 | | |
| 12-7 | `SimBrief 없이` 출발·도착 입력 → `직접 계산` | 경로와 권장 순항 고도 표시 | | |
| 12-8 | 비행 중 FLIGHT PLAN 표 | 다음 지점에 `NEXT`, 지난 지점은 `PASSED`, 자동 스크롤 | | |
| 12-9 | 직항 지시·레이더 유도로 경로를 벗어남 | 다시 가까운 구간의 지점으로 NEXT가 넘어감 | | |
| 12-10 | FLIGHT 탭 NEXT WPT / DESTINATION | 지점 이름, 남은 거리, ETE/ETA 표시 (ETA는 지상에서는 `—`) | | |
| 12-11 | 브리지 서버 재시작 | 불러온 경로가 그대로 남아 있음 | | |
| 12-12 | `경로 지우기` | 경로가 사라지고 FLIGHT 오른쪽이 `—` | | |

★: 실제 SimBrief 계정으로는 확인하지 못했다. 값이 비거나 이상하면 그 칸을 메모한다.

**항법 데이터 확인 (ROUTE에 "찾지 못했습니다"가 나올 때)**
1. Little Navmap에서 **Scenery Library → Load Scenery Library → Microsoft Flight Simulator 2020 → Load**를 한 번 실행한다.
2. `%APPDATA%\ABarthel\little_navmap_db\little_navmap_msfs.sqlite` 파일이 있는지 확인한다.
3. 다른 곳에 있으면 `start-efb.bat --navdb=D:\경로\little_navmap_msfs.sqlite`로 실행한다.
4. 콘솔에 `Node.js 22.13 이상이 필요합니다`가 나오면 Node.js LTS를 새로 설치한다.
5. FS2020 업데이트로 항법 데이터가 바뀌면 1번을 다시 하면 된다 (파일을 옮길 필요 없음).

---

## 13. PREP (M6)

> 체크리스트 v3(2026-12-19)에서 PREP 탭이 없어졌다. 무게·연료는 CHECKLIST → FUEL & LOAD 카드, V속도는 TAKEOFF 카드에 있다. 입력 순서 목록은 MCDU 탭과 체크리스트로 대체 (20장).

ROUTE 탭에서 **SimBrief OFP를 불러온 뒤** 확인한다. 직접 계산한 경로는 무게·연료가 비어 있는 것이 정상이다.

| # | 확인 내용 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 13-1 | WEIGHT | ZFW/TOW/LW가 SimBrief OFP와 같음 (톤 또는 1000 lb) ★ | | |
| 13-2 | FUEL | BLOCK, TRIP, ALTN, RESERVE, TAXI, 착륙 시 예상이 OFP와 같음 ★ | | |
| 13-3 | TAKEOFF 속도 | SimBrief TLR이 있으면 초록 `SimBrief TLR`, V1/VR/V2가 OFP 이륙 성능과 같음 ★ | | |
| 13-4 | LANDING 속도 | TLR이 없으면 주황 `근사값`. MCDU PERF APPR의 VLS/VAPP와 비교해서 차이를 메모 | | |
| 13-5 | 기체 전환 | FBW 8단계 / 기본 A320 9단계 / Cessna 5단계로 바뀜 | | |
| 13-6 | 입력 순서대로 MCDU 입력 (FBW) | 각 값이 MCDU에서 그대로 받아들여짐 (형식 오류 없음) | | |
| 13-7 | .PLN 파일 | `문서\Tablet EFB\출발도착.pln`이 생김. MSFS 월드맵 → 불러오기로 열면 SID/STAR/접근까지 들어감 ★ | | |
| 13-8 | 체크 | 항목을 누르면 체크, 단계 칩이 다 끝나면 초록. 새로고침해도 유지 | | |
| 13-9 | 강하 시작 | 도착 준비 단계가 자동으로 선택됨 | | |
| 13-10 | 새 경로 불러오기 | 체크가 비워지고 1단계부터 | | |

★: 실제 SimBrief 계정과 MSFS에서는 확인하지 못했다. 다른 값이 나오면 OFP 화면과 같이 메모한다.

---

## 14. 음성 콜아웃 (04)

설정은 상태바 **VOICE** 버튼으로 연다. 소리는 **게임 PC에서만** 난다 (2026-11-07 고정, 태블릿 출력 제거).
V1·Rotate·Minimums는 PREP 값을 쓰므로 ROUTE에서 SimBrief OFP를 먼저 불러온다.

| # | 확인 내용 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 14-1 | VOICE 패널의 "소리 나는 곳" | `게임 PC 스피커`로 표시, 선택 버튼 없음 | | |
| 14-2 | 미리 듣기(▶) | 게임 PC 스피커/헤드셋에서 영어 음성 (Windows 음성), 태블릿에서는 소리 없음 ★ | | |
| 14-3 | 이륙 활주 | "One hundred knots" → "V1" → "Rotate" (PREP 속도에서) | | |
| 14-4 | 이륙 직후 | "Positive climb" | | |
| 14-5 | 목표 고도 1000ft 전 (상승·강하) | "One thousand to go" | | |
| 14-6 | 접근 (Cessna 또는 켜 둔 경우) | "Hundred above" → "Minimums" | | |
| 14-7 | FBW·기본 A320 기본값 | Hundred above / Minimums 꺼짐 (기체 음성과 겹치지 않음) | | |
| 14-8 | 착륙 | "Spoilers" (스포일러 펴질 때), "Seventy knots" | | |
| 14-9 | 콜아웃 끄기 / 전체 OFF | 해당 콜아웃 / 모든 콜아웃이 나오지 않음 | | |
| 14-10 | 체크리스트 버튼 지정: 조이스틱 칸 누르고 스틱 버튼 누름 | `조이스틱 n · BTN n` 표시 ★ | | |
| 14-11 | CHECKLIST 탭 | "읽는 중" 막대, 현재 항목을 소리로 읽음 | | |
| 14-12 | 지정한 조이스틱 버튼 / `확인 · 다음` | 현재 항목 체크 후 다음 항목을 읽음. 버튼은 시뮬레이터에서도 원래 기능대로 동작 ★ | | |
| 14-13 | 서버 재시작 | 음성 설정이 남아 있음 | | |

★: 게임 PC 음성(PowerShell + Windows 음성)과 조이스틱 버튼(SimConnect 입력 이벤트)은 Windows 실기에서만 확인할 수 있다.


## 15. FLY 화면 (v2: FCU + FLIGHT 통합)

| # | 확인 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 15-1 | 탭바 | `FLY · MAP · ROUTE · PREP · CHECKLIST` 다섯 개. 예전에 FCU/FLIGHT 탭을 보던 기기는 FLY로 열림 | | |
| 15-2 | 위쪽 정보 띠 (A320) | GS·바람, FUEL, NEXT WPT(거리·ETE), DEST(거리·ETA). 아래 비행 단계 막대와 겹치지 않음 | | |
| 15-3 | 위쪽 정보 띠 (Cessna) | 맨 앞에 IAS가 추가돼 5칸 | | |
| 15-4 | FCU 카드 `현재` 줄 | SPD: IAS·마하, HDG: HDG·TRK, ALT: 현재 고도, V/S: 현재 V/S. 계기와 같음 | | |
| 15-5 | 목표값 조작 | `+`/`−`, PUSH/PULL, STEP, 모드 버튼이 예전 FCU 탭과 똑같이 동작 | | |
| 15-6 | 태블릿 화면 | 기기 해상도·비율과 상관없이 스크롤·겹침 없이 한 화면에 다 들어감. 태블릿을 돌려도 바로 맞춰짐 | | |
| 15-7 | 화면 맞춤과 터치 | 화면이 줄거나 커진 상태에서도 FCU 버튼, MAP 끌기·두 손가락 확대가 누른 자리에서 정확히 동작 | | |

## 16. MAP (v2)

태블릿이 **인터넷에 연결돼 있어야** 배경 지도(OpenTopoMap)가 보인다. 연결이 없으면 바탕색 위에 경로와 항공기만 보인다.

| # | 확인 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 16-1 | MAP 탭 | 지형도와 내 항공기 아이콘. 아이콘이 진행 방향으로 돌아가 있음 | | |
| 16-2 | 경로 불러온 뒤 | 보라색 경로, 출발·도착 공항 원, 지점 마름모와 이름, T/D 주황 점 | | |
| 16-3 | 비행 중 | 지나온 구간은 회색 점선, 다음 지점까지는 굵은 선, 다음 지점은 하늘색 | | |
| 16-4 | 항공기 위치 | 시뮬레이터 VFR Map의 위치·방향과 같음 ★ | | |
| 16-5 | 따라가기 | 켜면 항공기가 화면 가운데에 계속 머묾. 손으로 지도를 끌면 자동으로 꺼짐 | | |
| 16-6 | 경로 전체 | 경로 전체가 화면에 들어오게 맞춰짐 (왼쪽 위 카드에 가리지 않음) | | |
| 16-7 | 북쪽 위 → 진행 방향 | 진행 방향이 위로 가도록 지도가 돎. 항공기는 화면 아래쪽, 지점 이름은 똑바로 서 있음 | | |
| 16-8 | 확대/축소 | `+`/`−`와 두 손가락 확대. 왼쪽 아래 축척(NM)이 바뀜 | | |
| 16-9 | 레이어 | VFR 지형 ↔ 야간(어둡게) 전환, 공항·VOR·NDB·지점 이름 켜고 끄기. 공항·VOR은 확대 7 이상에서 보임 | | |
| 16-10 | 왼쪽 위 카드 | GS, ALT(FL), TRK, NEXT 거리·ETE, T/D까지 거리, DEST 거리·ETA | | |
| 16-11 | 저사양 확인 | 1시간 비행 동안 태블릿이 느려지거나 지도가 멈추지 않음 | | |
| 16-12 | 다시 열기 | 배경·레이어·확대 정도·따라가기 설정이 남아 있음 (기기별 저장) | | |

★: 항공기 방향은 `GPS GROUND TRUE TRACK`(진북 기준)을 쓴다. 지상에서 멈춰 있으면 방향이 맞지 않을 수 있다.

## 17. MCDU 탭 (자동 입력 + 터치 키패드)

준비: README의 "MCDU 탭 준비". ROUTE 탭에서 경로를 먼저 불러온다(SimBrief로 불러오면 편명·CI·무게·V속도까지 채워진다). 콕핏은 전원이 켜진 상태(MCDU 화면이 켜져 있어야 한다)에서 시작한다.

### 17-A. 연결
| # | 확인 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 17-1 | MCDU 탭 오른쪽 위 | 기본 A320: "키패드만 (MobiFlight)". FBW + SimBridge: "화면 연결됨 (SimBridge)" ★ | | "MobiFlight WASM 모듈 없음"이면 Community 폴더 확인, 콘솔의 `[mobiflight]` 줄 복사 |
| 17-2 | 키패드 INIT, F-PLN, PERF | 콕핏 MCDU 페이지가 바뀜 ★ | | 안 바뀌면 기체 이름과 콘솔 내용을 적어 주세요 |
| 17-3 | 글자 `ABC/1.2` 입력 → CLR | 스크래치패드에 그대로 들어가고 CLR로 지워짐 | | |
| 17-4 | 줄 선택 키 L1~L6, R1~R6 | 화면 양옆 같은 위치 키가 눌림 | | |
| 17-5 | (FBW + SimBridge) 화면 | 태블릿 화면이 콕핏 MCDU와 같음. 색(하늘·초록·주황)과 작은 글자 | | |
| 17-6 | MobiFlight Connector를 켠 채로 | 아두이노 패널과 MCDU 키가 둘 다 정상 | | |

### 17-B. 자동 입력: FBW + SimBridge (6단계)
비행 계획이 빈 상태(콜드앤다크 후 전원만 켬)에서 "전체 자동 입력". "단계마다 멈추고 확인"은 켠 채로 단계마다 콕핏 MCDU를 본다.

| # | 단계 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 17-7 | INIT A | FROM/TO, FLT NBR, COST INDEX, CRZ FL이 들어감 (ROUTE SELECTION 화면은 자동으로 RETURN) | | |
| 17-8 | 출발 | F-PLN에 활주로·SID가 들어감 (TMPY → INSERT) | | 활주로 이름이 다르게 보이면 MCDU에 보이는 모양을 적어 주세요 |
| 17-9 | 항로 | AIRWAYS 페이지로 항로가 들어감. DCT 구간은 NEXT WPT로 | | "AWY/WPT MISMATCH"가 나면 그 항로와 지점 |
| 17-10 | 도착 | 접근·VIA·STAR·TRANS가 들어감 | | 접근 이름(ILS13, RNV13-Y 등)을 못 찾으면 MCDU 목록에 보이는 이름 |
| 17-11 | INIT B | ZFW/ZFWCG(없으면 flyPad 값), BLOCK | | 엔진 시동 전에만 |
| 17-12 | PERF | V1/VR/V2, FLAPS, FLEX | | |
| 17-13 | 끝난 뒤 F-PLN | 경로가 ROUTE 탭과 같음. 남은 F-PLN DISCONTINUITY는 손으로 CLR | | 걸린 시간 메모 (약 1~2분 예상) |
| 17-14 | 오류 처리 | 일부러 틀린 항로로 시험할 필요는 없음. 오류가 나면 멈추고 빨간 글씨로 MCDU 메시지 → 키패드로 고친 뒤 "계속", 또는 "다시" | | |
| 17-15 | 중지 | 입력 중 "중지" → 바로 멈춤 | | |

### 17-C. 자동 입력: 화면 없이 (기본 A320 / SimBridge 없는 FBW)
| # | 확인 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 17-16 | 기본 A320: 월드맵에서 PREP의 .PLN을 불러온 뒤 시작 | 출발·항로·도착·연료는 "건너뜀" | | |
| 17-17 | 기본 A320 INIT A | FLT NBR(L3), COST INDEX(L5), CRZ FL(L6)이 들어감 (FROM/TO는 건드리지 않음) ★ | | 다른 줄에 들어가면 어느 줄인지 |
| 17-18 | 기본 A320 PERF | V1(L1), VR(L2), V2(L3), FLAPS(R3), FLEX(R4) ★ | | |
| 17-19 | SimBridge 없는 FBW | INIT A·INIT B·PERF가 들어가고 출발·항로·도착은 "수동"으로 값만 보여 줌 | | 글자가 빠지거나 순서가 바뀌면 메모 (키 간격 조정) |

★: 키 이름과 기본 A320의 줄 위치는 커뮤니티 자료와 FBW 소스로 맞췄다. 기본 A320(Asobo)은 실기에서 처음 확인한다.

## 18. CHECKLIST 스위치 단위 + 자동 체크 (기본 A320)

> v3(20장)로 바뀌었다. 단계 이름과 줄 수가 다르지만 자동 체크 동작(18-2 ~ 18-10)은 같다.

기본 A320으로 콜드앤다크에서 시작해 한 번 비행한다. 11장(단계 자동 선택)과 같이 해도 된다.
줄 오른쪽 표시: 초록 `자동` = 스위치가 맞음, 주황 `지금 OFF` 등 = 읽을 수 있는데 아직 안 맞음, 회색 `직접` = 읽지 못하는 항목.

| # | 확인 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 18-1 | 왼쪽 목록 | A320 FLOWS 13단계 (COLD & DARK ~ SECURING), 단계마다 체크 수 | | |
| 18-2 | COCKPIT PREP에서 BAT 1·2를 켬 | `BAT 1 + 2` 줄이 주황 → 초록으로 바뀌고 저절로 체크 (1초 안) ★ | | 안 바뀌는 줄이 있으면 그 줄 이름과 콕핏 스위치 상태 |
| 18-3 | 자동 항목 전부 (아래 표) | 콕핏 스위치를 바꾸면 해당 줄이 바뀜 ★ | | |
| 18-4 | 반대로 된 표시 | 스위치는 켰는데 주황(`지금 OFF`)이거나, 끄는 항목인데 초록 | | 이런 줄은 직접으로 바꾸거나 변수를 고친다 |
| 18-5 | 체크된 뒤 스위치를 다시 바꿈 | 이미 체크된 줄은 그대로 체크 (예: COCKPIT PREP의 APU BLEED ON은 AFTER START에서 꺼도 유지) | | |
| 18-6 | 자동 체크된 줄을 눌러 풂 | 풀린 채로 남음 (스위치가 맞아도 다시 체크하지 않음). `리셋`하면 다시 자동 | | |
| 18-7 | `남은 것만 보기` | 체크된 줄이 숨겨짐. 다시 누르면 보임 | | |
| 18-8 | 긴 목록(COCKPIT PREP 14줄) | 두 칸으로 나뉘고, 넘치면 그 안에서 스크롤. 1초마다 화면이 다시 그려져도 스크롤 위치 유지 | | |
| 18-9 | MCDU 탭 자동 입력을 끝까지 | COCKPIT PREP `INIT · F-PLN · PERF`, BEFORE START `T.O DATA`가 자동 체크 | | |
| 18-10 | 음성 진행 켬 | 읽는 줄에 하늘색 테두리. 그 스위치를 켜면 저절로 체크되고 다음 줄을 읽음 | | |
| 18-11 | FBW로 바꿈 | 같은 13단계. 기어·플랩·스포일러·엔진·MCDU만 자동, 나머지는 직접 | | FBW에서 맞는 다른 줄이 있으면 메모 |

자동 항목과 쓰는 변수 (★ 기본 A320에서 실제 값 확인 필요):

| 항목 | SimVar | 
|---|---|
| BAT 1 + 2 | `ELECTRICAL MASTER BATTERY:1`, `:2` |
| EXT PWR | `EXTERNAL POWER ON:1` |
| APU MASTER SW / APU START(AVAIL) | `APU SWITCH` / `APU PCT RPM` 95% 이상 |
| APU BLEED | `BLEED AIR APU` |
| BEACON, NAV & LOGO, STROBE, LAND, NOSE(TAXI) | `LIGHT BEACON`, `LIGHT NAV`+`LIGHT LOGO`, `LIGHT STROBE`, `LIGHT LANDING`, `LIGHT TAXI` |
| SEAT BELTS | `CABIN SEATBELTS ALERT SWITCH` |
| PARKING BRAKE | `BRAKE PARKING POSITION` |
| FLAPS | `FLAPS HANDLE INDEX` (0 = UP, 1~3, 4 = FULL로 가정) |
| LDG GEAR | `GEAR HANDLE POSITION` |
| GND SPOILERS | `SPOILERS ARMED` |
| ENG 1·2 MASTER | `GENERAL ENG COMBUSTION:1`, `:2` (엔진이 실제로 돌고 있는지) |

★: STROBE는 A320에서 AUTO 위치가 있어 지상에서 OFF로 읽힐 수 있다. NOSE LT의 T.O 위치와 RWY TURN OFF는 따로 읽지 않는다(직접).

## 19. PREP 연료·무게 (SimBrief 없이)

기본 A320, ROUTE 탭에서 출발·도착만 넣어 계산(SimBrief 없이)한 뒤 CHECKLIST → FUEL & LOAD (위 카드). V속도는 TAKEOFF 카드.

| # | 확인 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 19-1 | PREP 왼쪽 | FUEL PLAN(승객·화물·대체 공항 거리·추가 연료, BLOCK)과 IN SIM 두 칸 | | |
| 19-2 | −/+ 버튼 | BLOCK과 예상 ZFW·TOW가 바로 바뀜. 다시 열어도 입력값 유지 | | |
| 19-3 | 월드맵 → 무게 및 균형에서 BLOCK만큼 연료, 승객·화물을 넣음 | IN SIM 탑재 연료가 넣은 값과 같고 "계획과 맞음"(±100kg) ★ | | 다르면 월드맵에 보이는 연료(kg)와 EFB 값 |
| 19-4 | IN SIM ZFW·TOW | 월드맵 무게 및 균형 화면의 값과 같음 ★ | | |
| 19-5 | V속도 | TAKEOFF·LANDING에 "근사값 · 시뮬레이터 무게"와 숫자 | | |
| 19-6 | MCDU 탭 | PERF 단계에 V1·VR·V2·FLAPS 1이 들어 있고 자동 입력됨 | | |
| 19-7 | 이륙 후 | IN SIM이 "이륙 전 값"으로 바뀌고 숫자가 더 이상 줄지 않음. V속도도 그대로 | | |
| 19-8 | 착륙 후 남은 연료 | 계획 FINAL RES + ALTN 근처면 근사가 맞음 | | 출발·도착, 순항고도, 출발 시 연료, 착륙 시 남은 연료를 적어 주면 계산식을 맞춘다 |
| 19-9 | SimBrief로 불러오기 | 왼쪽 위는 SimBrief FUEL, 아래는 IN SIM(SimBrief 계획과 비교) | | |

★: `TOTAL WEIGHT`, `FUEL TOTAL QUANTITY WEIGHT`(파운드)를 kg로 바꿔 쓴다. ZFW = 총중량 − 연료, TOW = 총중량 − TAXI 200kg.

## 20. CHECKLIST v3 (에어버스 전체 절차, 2026-12-19)

FBW로 콜드앤다크에서 한 번, 기본 A320으로 한 번. 체크리스트만 보고 따라 해서 이륙까지 가 본다.

| # | 확인 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 20-1 | 탭 | FLY · MAP · ROUTE · MCDU · CHECKLIST 5개 (PREP 없음). 예전에 PREP 탭을 열어 둔 기기는 CHECKLIST로 열림 | | |
| 20-2 | 왼쪽 목록 | 18단계, 묶음 제목(지상 준비 · 시동 · 택시 · 이륙 · 비행 · 접근 · 착륙 · 도착) | | |
| 20-3 | 지금 할 것 | 안 한 첫 줄에 주황 테두리, 아래에 '지금 할 것' 한 줄. 단계가 끝나면 '다음' 버튼 초록 | | |
| 20-4 | 체크리스트만 따라 해서 이륙 | 빠진 절차 없이 엔진 시동·택시·이륙이 됨 ★ | | 막힌 곳, 경고(ECAM·T.O CONFIG)가 나온 곳, 순서가 이상한 곳 |
| 20-5 | FBW 오버헤드 스캔 | 아래 표의 FBW 자동 줄이 스위치를 바꾸면 주황 ↔ 초록 ★ | | 안 바뀌는 줄 이름 |
| 20-6 | FBW 연료 펌프 | 펌프를 하나씩 끄면 L TK · CTR TK · R TK 중 맞는 줄이 '지금 1개 OFF' ★ | | 다른 줄이 바뀌면 어느 펌프 → 어느 줄인지 |
| 20-7 | FBW flyPad 줄 | GPU·쵸크, SimBrief OFP, 연료·승객, 문, 푸시백 줄이 FBW에서만 나옴 | | |
| 20-8 | 기본 A320 | flyPad 줄 대신 툴바·ATC 지상 서비스·.PLN 줄. 산소·여압·HYD 등은 흐리게 '생략 가능', 진행 숫자에서 빠짐 | | 기본 기체에서 실제로 동작하는 '생략 가능' 줄, 동작 안 하는 일반 줄 |
| 20-9 | FUEL & LOAD 카드 | 위에 연료 계획(또는 SimBrief 연료)과 IN SIM. BLOCK만큼 넣으면 '탑재 연료' 줄 자동 체크 | | |
| 20-10 | FMS PREP 카드 | MCDU 탭 단계 상태(✓ / …)와 V1·VR·V2. 'MCDU 탭에서 입력' 누르면 MCDU 탭으로. 단계가 끝나면 INIT A · F-PLN · INIT B · PERF 줄 자동 체크 | | |
| 20-11 | TAKEOFF | 위에 V속도 카드. 이륙 활주 중 100 kt · V1 · VR 줄이 속도를 넘으면 자동 체크, 기어 업·AP·플랩 0·스포일러 해제도 자동 | | |
| 20-12 | LANDING | 플랩 1 → 2 → 기어 → 3 → FULL 순서대로 자동 체크 (공중에서만) | | |
| 20-13 | 음성 진행 | 기본 기체 '생략 가능' 줄과 다른 기체 줄은 건너뛰고 읽음 | | |

FBW 자동 체크 변수 (docs.flybywiresim.com Flight Deck API 기준, ★ 실기 확인 필요):

| 항목 | 변수 |
|---|---|
| BAT 1 · 2 / EXT PWR | `L:A32NX_OVHD_ELEC_BAT_1_PB_IS_AUTO`, `_BAT_2_` / `L:A32NX_OVHD_ELEC_EXT_PWR_PB_IS_ON` |
| APU MASTER / AVAIL / BLEED | `L:A32NX_OVHD_APU_MASTER_SW_PB_IS_ON` / `L:A32NX_OVHD_APU_START_PB_IS_AVAILABLE` / `L:A32NX_OVHD_PNEU_APU_BLEED_PB_IS_ON` |
| IR 1 · 2 · 3, 정렬 | `L:A32NX_OVHD_ADIRS_IR_n_MODE_SELECTOR_KNOB` (1 = NAV), `L:A32NX_ADIRS_REMAINING_IR_ALIGNMENT_TIME` |
| STROBE / LAND L · R / NOSE | `L:LIGHTING_STROBE_0` (0 ON · 1 AUTO · 2 OFF) / `L:LIGHTING_LANDING_2`, `_3` (0 ON · 1 OFF · 2 RETRACT) / `L:LIGHTING_LANDING_1` (0 T.O · 1 TAXI · 2 OFF) |
| RWY TURN OFF | `CIRCUIT SWITCH ON:21` |
| PACK 1 · 2 / ENG BLEED 1 · 2 | `L:A32NX_OVHD_COND_PACK_n_PB_IS_ON` / `BLEED AIR ENGINE:1`, `:2` |
| 연료 펌프 | L TK `FUELSYSTEM PUMP SWITCH:2`, `:5` · R TK `:3`, `:6` · CTR `FUELSYSTEM VALVE SWITCH:9`, `:10` ★ 문서에 3번 인덱스가 겹쳐 있어 20-6으로 확인 |
| HYD | `L:A32NX_OVHD_HYD_ENG_n_PUMP_PB_IS_AUTO`, `L:A32NX_OVHD_HYD_EPUMPB_PB_IS_AUTO`, `L:A32NX_OVHD_HYD_PTU_PB_IS_AUTO` |
| PARKING BRAKE / AUTO BRK | `L:A32NX_PARK_BRAKE_LEVER_POS` / `L:A32NX_AUTOBRAKES_ARMED_MODE` (3 = MAX) |
| AP 1 / TCAS | `L:A32NX_FCU_AP_1_LIGHT_ON`, `_2_` / `L:A32NX_SWITCH_TCAS_POSITION` (2 = TA/RA) |
| 두 기체 공통 | BEACON · NAV & LOGO · SEAT BELTS · FLAPS · GEAR · SPOILERS · `SPOILERS HANDLE POSITION` · ENG MODE `TURB ENG IGNITION SWITCH EX1:1` · `GENERAL ENG COMBUSTION` |

기본 A320은 18장 표의 표준 SimVar에 `AUTOPILOT MASTER`, `SPOILERS HANDLE POSITION`, `TURB ENG IGNITION SWITCH EX1:1`이 더해졌다. FBW L:Var는 FBW일 때만 따로 요청하므로 기본 기체에는 영향이 없다.

## 21. CHECKLIST 위치 안내 (?) (2026-12-21)

실제 조종석과 그림을 비교한다. 그림은 직접 그린 도식이라 비율은 달라도 되고, **어느 패널의 몇 번째인지**가 맞아야 한다.

| # | 확인 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 21-1 | ? 버튼 | A320 · Cessna 체크리스트 모든 줄 오른쪽에 ?. 줄을 누르면 체크, ?를 누르면 체크 없이 창이 뜸 | | |
| 21-2 | 창 닫기 · 넘기기 | ✕ · 창 밖 · Esc로 닫힘. 이전 줄 · 다음 줄(← →)로 같은 단계 안에서 넘어감 | | |
| 21-3 | 오버헤드 위치 ★ | OVERHEAD SCAN을 ?로 넘겨 보며 FBW 오버헤드와 비교: ADIRS · EXT LT · FUEL · AIR COND · ELEC · HYD · SIGNS · APU 칸 위치와 칸 안 순서 | | 틀린 칸 이름과 실제 위치 |
| 21-4 | 앞쪽 위치 ★ | COCKPIT PREP · ENGINE START · TAKEOFF: EFIS · FCU · 페데스탈(ENG MASTER · MODE · 파킹 브레이크 · 트림) · AUTO BRK · ECAM 버튼 | | |
| 21-5 | flyPad ★ | FUEL & LOAD · POWER UP · BEFORE START의 flyPad 줄: Dashboard → Import SimBrief Data, Ground → Services(Ground Power Unit · Wheel Chocks) · Fuel · Payload · Pushback, Quick Controls → Align ADIRS가 실제 메뉴와 같은지 | | 다른 이름 (FBW 버전) |
| 21-6 | 기본 A320 | 연료 · 승객은 툴바 → 무게 및 균형, 지상 전원 · 푸시백은 ATC 창, .PLN은 월드맵 그림 | | ATC 메뉴 줄 이름은 어림값 |
| 21-7 | 다른 기체 기종 줄 | 기본 A320에서 '생략 가능' 줄도 ? 그림은 나옴 | | |
| 21-8 | Cessna 172 / 152 ★ | 키 · MASTER · AVIONICS · 스위치 줄 · PARK BRAKE · 스로틀 · 믹스처 · CARB HEAT · 플랩 · 트림 · 연료 선택 위치가 실제와 맞는지 (G1000 · 클래식 · 152 각각) | | 다른 자리에 있는 것 |

## 22. SimBridge 자동 실행 (2026-12-24)

FBW 기체를 탈 때 브리지가 SimBridge를 직접 켜는지 본다. 브리지 콘솔의 `[simbridge]` 줄을 같이 본다.

| # | 확인 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 22-1 | SimBridge 끈 채로 FBW 로드 ★ | 15초 안에 콘솔에 `SimBridge가 꺼져 있어 켭니다 (1/3): …fbw-simbridge.exe`, 곧 `SimBridge 접속됨`. MCDU 탭에 화면이 뜸. 창은 뜨지 않고 트레이에만 | | 실행 파일 경로 복사 |
| 22-2 | 실행 파일을 못 찾을 때 | 콘솔에 `실행 파일을 찾지 못해…` 한 번. 이때 `start-efb.bat --simbridge-exe="경로"`로 켜지는지 | | 실제 설치 경로 |
| 22-3 | 기본 A320 · Cessna | SimBridge를 켜지 않음 (콘솔에 켭니다 줄 없음) | | |
| 22-4 | 비행 중 SimBridge 종료 | 작업 관리자에서 끄면 15초~1분 30초 안에 다시 켜짐 | | |
| 22-5 | 이미 켜져 있을 때 | 두 번 켜지 않음 (켭니다 줄 없음, SimBridge 창이 둘이 되지 않음) | | |
| 22-6 | 끄기 옵션 | `start-efb.bat --no-simbridge-start`면 켜지 않음 | | |

## 23. CHECKLIST 위치 안내 · FS2020 화면 (2026-12-24)

A320 체크리스트의 ? 창이 찍은 화면으로 뜨는지, 동그라미가 실제 스위치 위에 있는지 본다. FBW와 기본 A320 둘 다.

| # | 확인 | 기대 결과 | 결과 | 메모 |
|---|---|---|---|---|
| 23-1 | 화면이 뜨는지 | ① 패널 전체 화면에 주황 네모, ② 확대 화면에 주황 동그라미. 태블릿에서 화면이 바로 뜨고 흐리지 않음 | | 느리면 메모 |
| 23-2 | 오버헤드 ★ | OVERHEAD SCAN 전체를 다음 줄로 넘기며 동그라미 자리 확인 | | 어긋난 줄 이름 |
| 23-3 | 앞쪽 ★ | COCKPIT PREP · ENGINE START · TAKEOFF · LANDING: EFIS · FCU · AUTO BRK · 기어 · 페데스탈 · MCDU | | |
| 23-4 | flyPad (FBW) | FUEL & LOAD · POWER UP: Dashboard → Import SimBrief Data, Ground → Services · Fuel · Payload 화면과 1 → 2 순서 번호 | | |
| 23-5 | 그림 그대로인 줄 | 기본 A320 연료 · 승객(툴바), ATC 줄, 푸시백(FBW), 브레이크 · 사이드스틱, Cessna 전체는 예전 그림 | | |
| 23-6 | 밝기 | 화면이 너무 어둡거나 밝지 않은지 | | |

