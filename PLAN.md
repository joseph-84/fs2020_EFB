# 태블릿 터치 EFB: 상세 기획

> 상태: 디자인 v1 **승인됨 (2026-10-22)**. M1·M2 구현 완료, 실기 테스트는 주말 예정 ([TESTING.md](TESTING.md)).

## 1. 목표
- 남는 태블릿(Windows·안드로이드·아이패드 상관없음, 브라우저만 있으면 됨)을 조종석 옆 **보조 터치 화면**으로 쓴다.
- 마우스로 가상 콕핏을 조작하는 일을 줄인다. 특히 FCU 조작과 sim rate 조절이 대상이다.
- 여기서 만드는 **브리지 서버**는 04(음성 부기장) 등 이후 프로젝트의 공통 코어가 된다.

## 2. 시스템 구조
```
┌──────────── FS2020 PC ────────────┐            ┌────── 태블릿 ──────┐
│ MSFS 2020                         │            │ 브라우저           │
│   ⇅ SimConnect                    │  WebSocket │ (전체화면 / PWA)   │
│ 브리지 서버 (Node.js + TypeScript) │ ◀────────▶ │ EFB 웹 UI          │
│   - SimVar / L:Var 구독            │   (LAN)    │                    │
│   - 이벤트 전송                    │            └────────────────────┘
│   - 기체 판별, 어댑터 계층          │
│   - 웹 UI 정적 파일 서빙            │
└───────────────────────────────────┘
```
- 태블릿에는 별도 설치 없이, 브라우저로 `http://<PC IP>:<port>`에 접속한다.
- MobiFlight와는 서로 독립적이다. SimConnect는 여러 클라이언트가 동시에 접속할 수 있어 충돌하지 않는다.

### 기술 선택 (제안)
| 항목 | 선택 | 이유 |
|---|---|---|
| 브리지 | Node.js + TypeScript + `node-simconnect` | 서버와 UI를 한 언어로 작성. 순수 JS 구현이라 SimConnect DLL 의존이 적음 |
| UI | 웹(TypeScript, 경량 프레임워크) | 태블릿은 브라우저만 있으면 됨. 다른 기기로 확장하기 쉬움 |
| 통신 | WebSocket (JSON) | 실시간 양방향 통신 |
| FBW L:Var | SimConnect L:Var 읽기와 쓰기 → 안 되는 항목은 MobiFlight WASM 경유 | MobiFlight 아두이노 패널과 같은 WASM 모듈 재사용 |

### 기체 어댑터
브리지가 `TITLE`이나 aircraft path로 기체를 판별한다. UI에는 **공통 명령**만 보내고, 어댑터가 기체별 변수와 이벤트로 변환한다.

| 공통 명령 | 기본 A320 / Cessna | FBW A32NX (구현 시 FBW 문서로 검증) |
|---|---|---|
| SPD ± | `AP_SPD_VAR_INC/DEC` | `A32NX.FCU_SPD_INC/DEC` |
| HDG ± | `HEADING_BUG_INC/DEC` | `A32NX.FCU_HDG_INC/DEC` |
| ALT ± | `AP_ALT_VAR_INC/DEC` | `A32NX.FCU_ALT_INC/DEC` |
| VS ± | `AP_VS_VAR_INC/DEC` | `A32NX.FCU_VS_INC/DEC` |
| PUSH/PULL | (해당 시) | `A32NX.FCU_*_PUSH/PULL` |
| AP / LOC / APPR | `AP_MASTER`, `AP_LOC_HOLD`, `AP_APR_HOLD` | `A32NX.FCU_AP_1_PUSH`, `A32NX.FCU_LOC_PUSH`, `A32NX.FCU_APPR_PUSH` |
| Sim rate ± | `SIM_RATE_INCR/DECR` | 동일 |

## 3. 화면 구성
가로 모드 기준이다. 상단 상태바와 하단 탭바는 모든 화면에 고정한다.

- **상단 상태바:** 연결 상태 · 기체명 · 비행 단계 · Sim rate · UTC/로컬 시각
- **탭 1. FCU:** SPD / HDG / ALT / VS 큰 표시창과 ± 버튼(길게 누르면 빠르게 변경), PUSH/PULL, AP1 · A/THR · LOC · APPR 버튼
  - Cessna일 때는 HDG / ALT / VS + AP / HDG / NAV / APR 형태로 자동 전환
- **탭 2. FLIGHT:** IAS, ALT, VS, HDG, GS, 연료, 다음 웨이포인트, 남은 거리, ETA
- **탭 3. ROUTE:** SimBrief OFP 불러오기(SimBrief ID 입력), 출발·도착·대체 공항, 웨이포인트 목록과 현재 위치
- **탭 4. CHECKLIST:** 기체별 체크리스트, 비행 단계에 따라 자동 진행, 터치로 항목 체크
- **공통:** Sim rate는 상태바를 탭하면 바로 조절. 야간 모드(어두운 붉은 톤) 지원

## 4. 개발 단계 (디자인 승인 후)
| 단계 | 내용 | 완료 기준 |
|---|---|---|
| M1 | 브리지 서버: SimConnect 연결, 기체 판별, 비행 데이터 스트리밍 | 태블릿에서 고도와 속도가 실시간으로 갱신됨 |
| M2 | FCU 탭 + 기본 기체 어댑터 + Sim rate | 기본 A320과 Cessna에서 터치로 FCU 조작 가능 |
| M3 | FBW 어댑터 | FBW에서 FCU 조작과 표시가 정상 동작 |
| M4 | FLIGHT / CHECKLIST 탭 | 비행 단계 감지, 체크리스트 자동 진행 |
| M5 | ROUTE 탭 + SimBrief 연동 | OFP를 불러와 경로 표시. 경로는 FS2020 항법 데이터(Little Navmap DB)로 계산하고 SimBrief는 연료·CI·대체 공항만 쓴다 (2026-11-07 변경: 무료 SimBrief AIRAC와 심 데이터 불일치 때문) |

## 5. 대상 기기
- **브라우저가 있는 태블릿이면 OS는 상관없다** (Windows·안드로이드·아이패드). 디자인 기준은 12인치 3:2 저사양 태블릿
  - 기준 CSS 뷰포트 1440×960. 다른 해상도·비율은 화면 전체를 비례로 키우거나 줄이고, 남는 방향은 레이아웃이 늘어나 채운다 (2026-11-07)
  - 저사양 CPU를 고려해 UI는 가벼운 바닐라 TS로 만들고, 애니메이션과 렌더링 부하를 최소화한다.
  - AMOLED 번인 방지: 다크 배경 유지, 고정 밝은 요소 최소화

## 6. 확인 필요 사항
- FS2020 PC와 태블릿이 같은 네트워크(와이파이)에 있는지
- SimBrief 계정 사용 여부
- 체크리스트 원본: FBW 공식 체크리스트를 쓸지, 직접 만든 것을 쓸지
