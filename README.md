# 돈줄스캐너 — 독립 웹 버전 (카카오톡 인앱 전용 · 2중 잠금)

돈이 흐르는 줄을 먼저 읽는 주식분석기 **돈줄스캐너**의 독립 웹 버전입니다.
피클(Pickle) 앱 안의 미니앱과 **같은 화면·같은 코드**로 동작합니다.

- 주소: https://wewinjps.github.io/donjul-scanner/
- 버전: v3.1.0
- 저장소: https://github.com/wewinjps/donjul-scanner

## 접속 방법 (2중 잠금)

1. **1단계 · 카카오톡 전용** — 카카오톡 방에 올린 링크
   `https://wewinjps.github.io/donjul-scanner/?invite=donjul-vip-2026` 를 **카카오톡 안에서** 누른다.
   - 일반 브라우저(Chrome·Safari) 주소창, 주소 복사, 바탕화면 바로가기, `?invite` 없이 열기는 모두 차단된다.
   - 판정: 주소의 `invite` 값 == `config.js` 의 `DONJUL_INVITE` **그리고** `navigator.userAgent` 에 `KAKAOTALK` 포함(대소문자 무관).
2. **2단계 · 방 입장 비밀번호** — 1단계를 통과해도 바로 열리지 않고 `🔒 방 입장 비밀번호를 입력하세요` 화면이 한 번 더 뜬다.
   기본 비밀번호는 **`1004`** (`config.js` 의 `DONJUL_ROOM_PW`).
3. **관리자 PIN `100458`** — 어느 화면에서든 PIN을 넣으면 1·2단계를 한 번에 통과한다(대표님 본인용).

통과 기록은 **sessionStorage 에만** 남는다(창/탭을 닫으면 다시 물어본다). `localStorage` 영구 저장은 쓰지 않는다.

## 바탕화면 앱 설치 차단

- `manifest.json` 링크·`apple-mobile-web-app` 메타·📲 설치 배너(`pwa-install.js` 의 배너 코드)를 넣지 않는다.
- 서비스워커를 등록하지 않으며, 예전에 등록된 서비스워커·캐시는 `sw.js`·`pwa-install.js`·`index.html` 이 **스스로 해제·삭제**한다.
- 그래서 홈 화면에 담아 두고 쓰던 사람도, 그 바로가기로 열면 1단계 차단 화면만 보인다.
- 검색 노출도 막는다(`<meta name="robots" content="noindex,nofollow,noarchive">`).

## 지금 이 사이트는 '미리보기 모드'입니다

GitHub Pages는 정적 호스팅이라 서버(백엔드)가 없습니다. 그래서 기본값은 **내장 예시 데이터**로
화면 전체를 동작시키며, 화면 위에 **`미리보기 모드 · 예시 데이터`** 띠가 항상 떠 있습니다.

- 보이는 시세·수급·뉴스는 **예시 값**입니다. 투자 판단에 쓰지 마세요.
- `?full=1` 로 열면 **선착순 마감 화면**을 미리 볼 수 있습니다.
- 관리자 화면(🔒)의 베타 인원·방 비밀번호 설정은 이 브라우저 안에서만 동작합니다.

**실시간 시세·수급·뉴스·AI 전략**까지 켜려면 백엔드를 연결하세요 → [BACKEND.md](BACKEND.md)
(`products/stock-analyzer/app.py` 를 무료 호스팅에 올리고 `config.js` 한 줄만 바꾸면 됩니다.)

## 관리자 화면(🔒)에서 바꾸는 값

| 항목 | 어디서 | 모두에게 적용하려면 |
| --- | --- | --- |
| 방 입장 비밀번호(2차 잠금) 보기·변경·켜기/끄기 | 앱 안 🔒 → 방 입장 비밀번호 (PIN 필요) | `config.js` 의 `DONJUL_ROOM_PW` 수정 → 재배포 |
| 카톡 초대 링크 코드 | (끄기 없음) | `config.js` 의 `DONJUL_INVITE` 수정 → 재배포 |
| 관리자 PIN | 🔒 → PIN 변경 | 백엔드/`config.js` 의 `DONJUL_ADMIN_PIN` |

## 구성

| 파일 | 역할 |
| --- | --- |
| `index.html` | 앱 한 장 (피클 미니앱 `index.html` + 잠금·아이콘만 주입, 앱 본체는 잠금 통과 후 로드) |
| `app.js`, `styles.css` | 피클 미니앱과 **바이트 동일** (빌드가 복사) |
| `invite-gate.js` | 1단계 카톡 인앱 판정 + 2단계 방 비밀번호 + 차단 화면 + 관리자 PIN |
| `admin-room.js` | 🔒 관리자 화면의 방 입장 비밀번호(2차 잠금) 제어 |
| `bridge.js` | `api/...` 를 백엔드로 넘기거나, 없으면 내장 예시 데이터로 응답 |
| `standalone.css` | 미리보기 띠 등 독립 웹용 스타일 |
| `pwa-install.js` | (이름 유지) 예전 설치 배너 대신 **서비스워커·캐시 정리만** 한다 |
| `sw.js` | 서비스워커 자체 해제(self-destruct) — 캐시 없음 |
| `manifest.json` | 더 이상 링크하지 않는다(파일만 남겨 둠) |
| `icons/` | 192/512/maskable-512/apple-180/1024 + `preview-sheet.png` |
| `build.py` | 미니앱 원본 → 정적 웹 빌드 (`--check` 로 원본과 같은지 확인) |
| `deploy.sh` | 빌드 → 커밋 → 푸시 → Pages 활성화 |

## 다시 배포하기

```bash
./deploy.sh "돈줄스캐너 v3.1.1 — ..."
```

`build.py` 가 `products/stock-analyzer/` 에서 `index.html`·`app.js`·`styles.css` 를 다시 가져와
잠금·아이콘 설정을 주입하므로, **웹과 미니앱 화면이 갈라지지 않습니다.**

## 데이터·개인정보

- 계정·로그인·결제·광고가 없습니다. 0원 앱입니다.
- 미리보기 모드에서는 어떤 데이터도 서버로 보내지 않습니다(모든 계산이 브라우저 안).
- 백엔드를 연결하면 시세 조회만 그 서버를 거칩니다. AI 키는 각자 기기 브라우저에만 저장됩니다.
- 실명·연락처는 사이트 어디에도 넣지 않습니다. (표기: `© 2026 DonjulScanner Lab · 김하늘`)
