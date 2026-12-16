#!/usr/bin/env python3
"""돈줄스캐너 — 정적 웹 빌드(카카오톡 인앱 전용 + 2중 잠금).

피클 미니앱 원본(products/stock-analyzer/)의 index.html·app.js·styles.css 를 그대로 복사하고,
정적 호스팅에 필요한 것만 덧붙인다.
  · <head> : 아이콘·봇 차단(noindex) · 서비스워커/캐시 정리(설치 차단) · config.js · invite-gate.js
  · app.js 자리 : 잠금을 통과한 창에서만 bridge.js → app.js → admin-room.js 를 불러오는 로더
  · manifest.json 링크·pwa-install.js 는 넣지 않는다(바탕화면 앱 설치 차단).

실행: python3 build.py          (빌드)
      python3 build.py --check  (원본과 같은지만 확인, 쓰지 않음)
"""
import hashlib
import os
import shutil
import sys

VERSION = "3.8.10"          # 자산 캐시를 확실히 갱신하기 위해 링크에 붙인다
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.environ.get("DONJUL_SRC") or "/workspace/products/stock-analyzer"
COPY = ["app.js", "styles.css"]

HEAD_EXTRA = """<link rel="icon" type="image/png" sizes="192x192" href="icons/icon-192.png">
<meta name="application-name" content="돈줄스캐너">
<meta name="format-detection" content="telephone=no">
<meta name="robots" content="noindex,nofollow,noarchive">
<script>
/* 바탕화면 앱(PWA) 설치 차단 — 이전 버전이 남긴 서비스워커·캐시를 모두 지운다.
   (여기서 등록하지 않으므로 새로 깔리는 일도 없다) */
(function () {
  try {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then(function (rs) {
        rs.forEach(function (r) { try { r.unregister(); } catch (e) {} });
      }).catch(function () {});
    }
  } catch (e) {}
  try {
    if (window.caches && caches.keys) {
      caches.keys().then(function (ks) {
        ks.forEach(function (k) { try { caches.delete(k); } catch (e) {} });
      }).catch(function () {});
    }
  } catch (e) {}
})();
</script>
<script src="config.js"></script>
<script src="invite-gate.js"></script>"""

LOADER = """<script>
/* 잠금을 통과하기 전에는 앱 본체(시세·차트·AI) 코드를 아예 불러오지 않는다.
   카카오톡 인앱 + 초대 링크로 통과했거나, 관리자 PIN 으로 통과한 창에서만 실행된다. */
(function () {
  if (document.documentElement.classList.contains('djs-locked')) return;
  document.write('<scr' + 'ipt src="bridge.js?v=%(v)s"></scr' + 'ipt>');
  document.write('<scr' + 'ipt src="app.js?v=%(v)s"></scr' + 'ipt>');
  document.write('<scr' + 'ipt src="admin-room.js?v=%(v)s"></scr' + 'ipt>');
})();
</script>""" % {"v": VERSION}


RADAR_MARK = "AI 급등 레이더"     # 2026-12-16 화면 최상단 코너 — 이 저장소에만 있는 변경


def _has_radar(path):
    try:
        with open(path, encoding="utf-8") as f:
            return RADAR_MARK in f.read()
    except Exception:
        return False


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
    page = page.replace(tag, LOADER)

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
    guard = []
    for name in COPY:
        s, d = os.path.join(SRC, name), os.path.join(HERE, name)
        if not os.path.exists(d) or md5(s) != md5(d):
            # 원본(미니앱)에 없는 '급등 레이더' 변경을 덮어써 되돌리지 않는다
            if name == "app.js" and _has_radar(d) and not _has_radar(s):
                guard.append(name)
                continue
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
        print("copy  %-12s %s" % (name, "갱신" if name in drift else ("보존(레이더 변경)" if name in guard else "그대로")))
    if guard:
        print("주의: 원본 미니앱에 없는 화면 변경이 있어 %s 는 그대로 둡니다(레이더 코너)." % ", ".join(guard))
    print("build %-12s %s" % ("index.html", "갱신" if page_changed else "그대로"))

    need = ["manifest.json", "sw.js", "bridge.js", "invite-gate.js", "admin-room.js", "pwa-install.js", "standalone.css",
            "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png",
            "icons/apple-touch-icon-180.png"]
    missing = [n for n in need if not os.path.exists(os.path.join(HERE, n))]
    print("missing:", missing or "없음")
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
