# 백엔드 연결 — 실시간 시세를 켜는 방법

GitHub Pages는 **정적 호스팅**이라 서버 코드를 실행하지 못합니다.
그래서 지금 사이트는 내장 예시 데이터로 동작하고, 화면 맨 위에 `미리보기 모드 · 예시 데이터` 띠가 떠 있습니다.

실시간 시세·수급·뉴스·AI 전략까지 켜려면 **API 서버 하나만** 따로 띄우고, 사이트의 `config.js` 한 줄을 바꾸면 됩니다.
사이트는 계속 GitHub Pages에 있고, 페이지가 API 서버를 직접 부릅니다(CORS 허용).

```
[폰 브라우저]  →  GitHub Pages (화면: HTML/CSS/JS)
                      │  fetch("https://<API서버>/api/scan?d=...")
                      ↓
                API 서버 (Flask · app.py)  →  네이버 금융·Nasdaq 공개 데이터
```

## 준비된 파일

| 파일 | 역할 |
| --- | --- |
| `server.py` | `app.py` 를 감싸 CORS 만 붙인 실행 파일 (app.py 수정 없음) |
| `requirements.txt` | flask · requests · gunicorn |
| `render.yaml` | Render 무료 플랜 배포 설정 |
| `config.js` | 사이트가 부를 API 주소 (`window.DONJUL_API`) |

`app.py` 는 **이 공개 저장소에 올리지 않습니다** (관리자 PIN·내부 로직이 들어 있습니다).
API 서버를 띄울 때는 `products/stock-analyzer/app.py` 와 이 폴더의 `server.py`·`requirements.txt`·`render.yaml` 을
**비공개 저장소 하나**에 모아 두고 그 저장소를 Render 에 연결하세요.
(`.gitignore` 에 `app.py` 가 들어 있어, 실수로 같이 커밋되지 않습니다.)

## A. Render 무료 플랜 (가장 간단)

1. https://render.com 가입(GitHub 로그인) → **New → Web Service** → API 서버용 저장소(비공개) 선택
2. 설정
   - **Runtime**: Python
   - **Build Command**: `pip install -r requirements.txt`
   - **Start Command**: `gunicorn server:app --bind 0.0.0.0:$PORT --timeout 60`
   - **Plan**: Free
3. 배포가 끝나면 주소가 나옵니다 (예: `https://donjul-scanner-api.onrender.com`)
4. 이 폴더의 `config.js` 를 한 줄 고칩니다.

```js
window.DONJUL_API = "https://donjul-scanner-api.onrender.com";
```

5. `./deploy.sh "API 연결"` 로 다시 올리면 끝. 띠가 사라지고 실시간 데이터로 바뀝니다.

> Render 무료 플랜은 **15분 동안 아무도 안 부르면 잠들고**, 첫 요청에 30초쯤 걸립니다.
> 데모·베타 단계에서는 충분하고, 유료(월 $7)로 올리면 항상 켜져 있습니다.

## B. PythonAnywhere 무료

1. https://www.pythonanywhere.com 가입 → **Web → Add a new web app → Flask**
2. `app.py`·`server.py`·`requirements.txt` 를 업로드하고, WSGI 설정 파일에서 `from server import app as application` 로 연결3. 무료 주소는 `https://<아이디>.pythonanywhere.com` — 항상 켜져 있지만 하루 CPU 시간 제한이 있습니다.

## C. 이미 쓰는 서버·집 PC

```bash
pip install -r requirements.txt
python3 server.py          # 0.0.0.0:8000
```

집 PC라면 Cloudflare Tunnel 같은 것으로 https 주소를 붙여 `config.js` 에 넣으면 됩니다.

## 지금 배포된 서버 (2026-12-09)

| 항목 | 값 |
| --- | --- |
| 주소 | **https://donjul-api.onrender.com** |
| 저장소 | `wewinjps/donjul-api` (Private) |
| Render | 서비스 `donjul-api` · Free · Singapore · Python 3.12.6 |
| 시작 명령 | `gunicorn server:app --bind 0.0.0.0:$PORT --timeout 60` |

`server.py` 는 `app = A.app` 한 줄로 gunicorn 에 WSGI 앱을 노출한다(이 줄이 없으면
`Failed to find attribute 'app' in 'server'` 로 배포가 실패한다).
CORS 는 브라우저가 요청한 헤더(`Access-Control-Request-Headers`)를 그대로 되돌려 주므로
사이트의 `Cache-Control: no-store` 요청도 통과한다.

## 확인 방법

브라우저에서 직접 열어 보세요.

```
https://donjul-api.onrender.com/api/health      → {"ok": true, ...}
https://donjul-api.onrender.com/api/load        → {"app": {"name": "돈줄스캐너", ...}, ...}
https://donjul-api.onrender.com/api/rank?market=KR&sort=score → 실시간 87종목
https://donjul-api.onrender.com/api/analyze?symbol=005930     → 삼성전자 180일 분석
```

`Access-Control-Allow-Origin` 헤더가 붙어 있으면 사이트에서 바로 동작합니다.

## 선착순 50명 제한도 그대로

백엔드를 연결해도 `app.py` 의 데모 인원 제한(기본 선착순 50명)이 그대로 작동합니다.
`?d=` 로 오는 기기 ID 를 세고, 50명이 차면 데이터 API 가 마감 응답을 돌려줍니다.
관리자 PIN(`100458`)으로 앱의 🔒 화면에서 인원·상한·목록을 관리할 수 있습니다.
