#!/usr/bin/env python3
"""돈줄스캐너 — 정적 웹(PWA) 빌드.

피클 미니앱 원본(products/stock-analyzer/)의 index.html·app.js·styles.css 를 그대로 복사하고,
정적 호스팅에 필요한 것만 덧붙인다.
  · <head> : manifest / apple-touch-icon / iOS·안드로이드 설치 메타 / standalone.css
  · app.js 앞 : bridge.js   (api/... 를 백엔드로 넘기거나, 없으면 내장 예시 데이터로 답한다)
  · app.js 뒤 : pwa-install.js (홈 화면 설치 배너 + 서비스워커 등록)

실행: python3 build.py          (빌드)
      python3 build.py --check  (원본과 같은지만 확인, 쓰지 않음)
"""
import hashlib
import os
import shutil
import sys

VERSION = "2.0.4"          # 자산 캐시를 확실히 갱신하기 위해 링크에 붙인다
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.environ.get("DONJUL_SRC") or "/workspace/products/stock-analyzer"
COPY = ["app.js", "styles.css"]

HEAD_EXTRA = """<link rel="manifest" href="manifest.json">
<link rel="apple-touch-icon" sizes="180x180" href="icons/apple-touch-icon-180.png">
<link rel="icon" type="image/png" sizes="192x192" href="icons/icon-192.png">
<meta name="application-name" content="돈줄스캐너">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="돈줄스캐너">
<meta name="format-detection" content="telephone=no">
<script src="config.js"></script>
<script src="invite-gate.js"></script>"""


def md5(p):
    with open(p, "rb") as f:
        return hashlib.md5(f.read()).hexdigest()


def build_source():
    page = open(os.path.join(SRC, "index.html"), encoding="utf-8").read()

    anchor = '<meta name="description"'
    i = page.find(anchor)
    if i < 0:
        raise SystemExit("index.html 에서 description 메타를 찾지 못했습니다")
    j = page.find("\n", i)
    page = page[:j + 1] + HEAD_EXTRA + "\n" + page[j + 1:]

    css = '<link rel="stylesheet" href="styles.css">'
    if css not in page:
        raise SystemExit("index.html 에서 styles.css 링크를 찾지 못했습니다")
    page = page.replace(css, css + '\n<link rel="stylesheet" href="standalone.css">')

    tag = '<script src="app.js"></script>'
    if tag not in page:
        raise SystemExit("index.html 에서 app.js 태그를 찾지 못했습니다")
    page = page.replace(tag, '<script src="bridge.js?v=%s"></script>\n<script src="app.js?v=%s"></script>' % (VERSION, VERSION) +
                        '\n<script src="pwa-install.js?v=%s" defer></script>' % VERSION)

    # 스타일·설정 스크립트도 버전을 붙여 예전 캐시가 화면을 붙잡지 않게 한다
    page = page.replace('href="styles.css"', 'href="styles.css?v=%s"' % VERSION)
    page = page.replace('href="standalone.css"', 'href="standalone.css?v=%s"' % VERSION)
    page = page.replace('<script src="config.js"></script>', '<script src="config.js?v=%s"></script>' % VERSION)
    page = page.replace('<script src="invite-gate.js"></script>', '<script src="invite-gate.js?v=%s"></script>' % VERSION)
    return page


def main():
    check_only = "--check" in sys.argv

    # 1) 원본 스크립트·스타일 복사 (피클 미니앱과 화면이 갈라지지 않게)
    drift = []
    for name in COPY:
        s, d = os.path.join(SRC, name), os.path.join(HERE, name)
        if not os.path.exists(d) or md5(s) != md5(d):
            drift.append(name)
            if not check_only:
                shutil.copyfile(s, d)
    page = build_source()
    out = os.path.join(HERE, "index.html")
    cur = open(out, encoding="utf-8").read() if os.path.exists(out) else ""
    page_changed = page != cur
    if not check_only and page_changed:
        with open(out, "w", encoding="utf-8") as f:
            f.write(page)

    if check_only:
        ok = not drift and not page_changed
        print("check:", "OK — 원본과 같습니다" if ok else
              "다름 — 복사 필요: %s / 페이지 재생성 필요: %s" % (drift or "없음", page_changed))
        return 0 if ok else 1

    for name in COPY:
        print("copy  %-12s %s" % (name, "갱신" if name in drift else "그대로"))
    print("build %-12s %s" % ("index.html", "갱신" if page_changed else "그대로"))

    need = ["manifest.json", "sw.js", "bridge.js", "invite-gate.js", "pwa-install.js", "standalone.css",
            "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png",
            "icons/apple-touch-icon-180.png"]
    missing = [n for n in need if not os.path.exists(os.path.join(HERE, n))]
    print("missing:", missing or "없음")
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
