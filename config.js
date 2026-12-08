/* 돈줄스캐너 — 백엔드 주소 설정 (딱 한 줄)
   ────────────────────────────────────────────────────────────
   비워 두면 '미리보기 모드'(내장 예시 데이터)로 동작합니다.
   실시간 시세·수급·뉴스·AI 를 켜려면 아래 주소를 백엔드 주소로 바꾸세요.

   예)  window.DONJUL_API = "https://donjul-scanner-api.onrender.com";

   백엔드는 이 폴더의 server.py (products/stock-analyzer/app.py 를 감싼 것)입니다.
   자세한 절차는 BACKEND.md 를 보세요.
*/
window.DONJUL_API = "https://donjul-api.onrender.com";

/* 관리자 PIN — 피클 미니앱의 관리자 PIN 과 같게 둡니다(실제 검증은 서버가 합니다). */
window.DONJUL_ADMIN_PIN = "100458";


/* ── 카카오톡 인앱 전용 잠금 ───────────────────────────────
   이 앱은 카카오톡 안에서 ?invite=<코드> 링크로 들어왔을 때만 열린다.
   · 주소의 invite 값 == DONJUL_INVITE
   · navigator.userAgent 에 KAKAOTALK 포함(대소문자 무관)
   둘 다 맞아야 앱 화면이 열리고, 입장 여부는 sessionStorage 에만 남는다(창 닫으면 초기화).
   일반 브라우저·주소 복사·바탕화면 바로가기·?invite 없이 열기는 모두 차단 화면만 보인다.
   관리자 PIN(100458)은 어디서든 통과한다(대표님 본인용).
   코드를 바꾸려면 아래 값을 바꿔 다시 배포한다(이미 뿌린 링크가 즉시 무효).
   ※ DONJUL_INVITE_ON 은 예전 이름과의 호환용으로만 남겨 둔다(항상 켜짐 고정). */
window.DONJUL_INVITE = "donjul-vip-2026";
window.DONJUL_INVITE_ON = true;

/* ── 2차 잠금 · 방 입장 비밀번호 ─────────────────────────────
   카카오톡 링크로 들어온 사람도 이 비밀번호를 한 번 더 넣어야 열린다.
   방 공지에 이 비밀번호를 적어 두고, 바꿀 때는 아래 값만 바꿔 다시 배포하면 된다.
   관리자 PIN(100458)을 넣어도 바로 통과한다. */
window.DONJUL_ROOM_PW = "1004";
window.DONJUL_ROOM_ON = true;

window.DONJUL_SITE = "https://wewinjps.github.io/donjul-scanner/";
