#!/usr/bin/env python3
"""돈줄스캐너 게이트 — 모바일 소프트 키보드 가림 검증.

카카오톡 인앱(UA) + 초대 링크로 방 비밀번호 화면을 띄운 뒤,
visualViewport.height 를 실제 키보드처럼 줄여(390x844 화면에서 420px)
비밀번호 입력칸과 [입장] 버튼이 "키보드 위 보이는 영역" 안에 완전히 들어오는지 측정한다.
"""
import json
import os
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = 8791
BASE = "http://127.0.0.1:%d/" % PORT
TOKEN = "donjul-vip-2026"
UA_KAKAO = ("Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/131.0.0.0 Mobile Safari/537.36 KAKAOTALK/25.1.0")
UA_WEB = ("Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) "
          "Chrome/131.0.0.0 Mobile Safari/537.36")

SIM_KB = """
(h) => {
  const vv = window.visualViewport;
  const H = window.innerHeight;
  try {
    Object.defineProperty(vv, 'height', { configurable: true, get: () => h });
    Object.defineProperty(vv, 'offsetTop', { configurable: true, get: () => 0 });
  } catch (e) { return 'define_failed: ' + e; }
  vv.dispatchEvent(new Event('resize'));
  window.dispatchEvent(new Event('resize'));
  return { innerHeight: H, vvHeight: vv.height };
}
"""

MEASURE = """
() => {
  const box = document.getElementById('djsGate');
  const inp = box && box.querySelector('input');
  const btn = box && box.querySelector('button');
  const kb = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect();
    return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height), w: Math.round(b.width) }; };
  const bb = box ? box.getBoundingClientRect() : null;
  const ri = r(inp), rb = r(btn);
  const vis = (o) => !!o && o.top >= -1 && o.bottom <= kb + 1 && o.h > 0;
  return {
    keyboardTop: Math.round(kb),
    gateClass: box ? box.className : null,
    gate: bb ? { top: Math.round(bb.top), bottom: Math.round(bb.bottom), h: Math.round(bb.height) } : null,
    input: ri, button: rb,
    inputVisible: vis(ri), buttonVisible: vis(rb),
    inputValueVisible: inp ? getComputedStyle(inp).visibility : null,
    scrollH: box ? box.scrollHeight : 0,
    activeTag: document.activeElement ? document.activeElement.id || document.activeElement.tagName : null
  };
}
"""


def run():
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"],
                           cwd=HERE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.0)
    out = {"base": BASE, "cases": []}
    try:
        with sync_playwright() as p:
            br = p.chromium.launch()
            for name, ua, url, vp in [
                ("room-390x844-kb", UA_KAKAO, "?invite=%s" % TOKEN, {"width": 390, "height": 844}),
                ("room-390x500", UA_KAKAO, "?invite=%s" % TOKEN, {"width": 390, "height": 500}),
                ("blocked-390x844-kb", UA_WEB, "", {"width": 390, "height": 844}),
            ]:
                ctx = br.new_context(user_agent=ua, viewport=vp, is_mobile=True, has_touch=True,
                                     device_scale_factor=2)
                pg = ctx.new_page()
                errors = []
                pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.goto(BASE + url, wait_until="domcontentloaded")
                pg.wait_for_selector("#djsGate", timeout=8000)
                time.sleep(0.6)
                case = {"case": name, "viewport": vp, "url": url, "errors": errors}
                case["before"] = pg.evaluate(MEASURE)

                # 입력칸 포커스 → 키보드 올라옴(visualViewport 축소)
                pg.eval_on_selector("#djsGate input", "el => el.focus()")
                sim = pg.evaluate(SIM_KB, min(420, vp["height"] - 40))
                time.sleep(0.7)   # focus 시 scrollIntoView(280ms)까지 반영
                case["simulate"] = sim
                case["after"] = pg.evaluate(MEASURE)
                png = os.path.join(HERE, "verify", "40-%s.png" % name)
                os.makedirs(os.path.dirname(png), exist_ok=True)
                pg.screenshot(path=png)
                case["shot"] = os.path.relpath(png, "/workspace")

                # 오답 입력 시 오류 문구가 키보드 위에서 보이는지
                if name.startswith("room"):
                    pg.eval_on_selector("#djsGate input", "el => { el.value = '9999'; }")
                    pg.click("#djsGate button")
                    time.sleep(0.4)
                    case["after_wrong"] = pg.evaluate(MEASURE)
                    case["wrong_err"] = pg.eval_on_selector("#djsGate .dg-err", "el => el.textContent")
                out["cases"].append(case)
                ctx.close()
            br.close()
    finally:
        srv.terminate()

    ok = True
    for c in out["cases"]:
        a = c["after"]
        good = a["inputVisible"] and a["buttonVisible"] and a["gate"]["bottom"] <= a["keyboardTop"] + 1
        c["pass"] = bool(good)
        ok = ok and good and not c["errors"]
        print("%-22s gate=%s  input=%s  button=%s  kbTop=%s  is-kb=%s  -> %s"
              % (c["case"], a["gate"], a["input"], a["button"], a["keyboardTop"],
                 "is-kb" in (a["gateClass"] or ""), "PASS" if good else "FAIL"))
    out["all_pass"] = ok
    with open(os.path.join(HERE, "verify", "keyboard-result.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print("ALL PASS" if ok else "SOME FAILED")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(run())
