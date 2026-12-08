/* 돈줄스캐너 — 백엔드 주소 설정 (딱 한 줄)
   ────────────────────────────────────────────────────────────
   비워 두면 '미리보기 모드'(내장 예시 데이터)로 동작합니다.
   실시간 시세·수급·뉴스·AI 를 켜려면 아래 주소를 백엔드 주소로 바꾸세요.

   예)  window.DONJUL_API = "https://donjul-scanner-api.onrender.com";

   백엔드는 이 폴더의 server.py (products/stock-analyzer/app.py 를 감싼 것)입니다.
   자세한 절차는 BACKEND.md 를 보세요.
*/
window.DONJUL_API = "";

/* 관리자 PIN — 피클 미니앱의 관리자 PIN 과 같게 둡니다(실제 검증은 서버가 합니다). */
window.DONJUL_ADMIN_PIN = "100458";


/* ── 카톡 전용 초대 게이트 ────────────────────────────────
   ON=true 이면 ?invite=<코드> 없이 들어온 사람은 차단 화면만 본다.
   관리자 PIN(100458)으로는 언제든 들어올 수 있다.
   코드를 바꾸려면 아래 값을 바꿔 다시 배포한다(이미 뿌린 링크가 즉시 무효). */
window.DONJUL_INVITE = "donjul-vip-2026";
window.DONJUL_INVITE_ON = true;
window.DONJUL_SITE = "https://wewinjps.github.io/donjul-scanner/";
