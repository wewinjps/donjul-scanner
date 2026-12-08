#!/usr/bin/env python3
"""돈줄스캐너 — 정적 웹(github.io)에서 부를 수 있는 API 서버.

피클 미니앱의 app.py 를 그대로 쓰되, 브라우저가 다른 출처(github.io)에서 부를 수 있도록
CORS 헤더만 덧붙인다. app.py 는 한 줄도 고치지 않는다.

로컬 실행:   python3 server.py            (http://127.0.0.1:8000)
운영 실행:   gunicorn server:app          (Render·Fly·PythonAnywhere 등)
"""
import os

from flask import request

import app as A

# gunicorn(server:app) 이 부를 WSGI 앱. app.py 는 한 줄도 고치지 않는다.
app = A.app

# github.io 어디서든, 그리고 로컬 개발 주소에서 온 요청만 허용한다.
ALLOW_HOSTS = ("github.io", "localhost", "127.0.0.1")


def _allow_preflight():
    """브라우저 프리플라이트(OPTIONS)는 잠금·인원 게이트보다 먼저 통과.

    허용 헤더는 브라우저가 요청한 목록(Access-Control-Request-Headers)을 그대로 되돌려 준다.
    사이트가 Cache-Control: no-store 를 붙여 부르기 때문에 고정 목록으로는 막힌다.
    """
    if request.method == "OPTIONS":
        resp = ("", 204)
        return resp
    return None


# app.py 가 등록한 게이트(잠금·인원)보다 앞에 세운다.
A.app.before_request_funcs.setdefault(None, []).insert(0, _allow_preflight)


@A.app.after_request
def _cors(resp):
    origin = request.headers.get("Origin") or ""
    if origin and any(h in origin for h in ALLOW_HOSTS):
        resp.headers["Access-Control-Allow-Origin"] = origin
        resp.headers["Vary"] = "Origin"
        resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        req_headers = (request.headers.get("Access-Control-Request-Headers") or "").strip()
        resp.headers["Access-Control-Allow-Headers"] = req_headers or "Content-Type, Cache-Control, Pragma"
        resp.headers["Access-Control-Max-Age"] = "86400"
    resp.headers.setdefault("Cache-Control", "no-store")
    return resp


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    A.app.run(host="0.0.0.0", port=port, debug=False, threaded=True)
