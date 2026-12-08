#!/usr/bin/env python3
"""돈줄스캐너 — 전용 PWA 아이콘 (외부 소재 0건, 전부 코드로 그림).

밝고 세련된 금융 테마: 흰 바탕에 옅은 그라데이션, 짙은 남색 스캔 브래킷,
그 안을 뚫고 올라가는 앰버색 '돈줄' 상승선 + 스캔 점.
1024 격자에 4배 슈퍼샘플링으로 그린 뒤 Lanczos 로 줄여 작은 크기에서도 선이 살아 있게 한다.

출력: icons/icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon-180.png, icon-1024.png
"""
import math
import os

from PIL import Image, ImageDraw, ImageFilter

SS = 4                      # 슈퍼샘플 배율
G = 1024                    # 디자인 격자
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "icons")
os.makedirs(OUT, exist_ok=True)

INK = (15, 27, 46)          # 스캔 브래킷 · 짙은 남색
INK_SOFT = (15, 27, 46, 255)
AMBER = (242, 160, 44)      # 돈줄 상승선
AMBER_HI = (255, 197, 92)
TOP = (255, 255, 255)
BOT = (212, 224, 241)


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def canvas(size=G):
    return Image.new("RGBA", (size * SS, size * SS), (0, 0, 0, 0))


def px(v):
    return v * SS


def vertical_gradient(img, top, bot):
    d = ImageDraw.Draw(img)
    w, h = img.size
    for y in range(h):
        d.line([(0, y), (w, y)], fill=lerp(top, bot, y / max(1, h - 1)) + (255,))


def radial_glow(img, cx, cy, r, color, alpha=70):
    """부드러운 빛 한 덩어리."""
    w, h = img.size
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for i in range(28, 0, -1):
        t = i / 28.0
        rr = r * t
        a = int(alpha * (1 - t) ** 1.6)
        d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=color + (a,))
    layer = layer.filter(ImageFilter.GaussianBlur(px(26)))
    img.alpha_composite(layer)


def rounded_mask(size, radius):
    m = Image.new("L", (size * SS, size * SS), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size * SS - 1, size * SS - 1],
                                       radius=radius * SS, fill=255)
    return m


def stroke(d, pts, width_px, fill, alpha=255):
    """둥근 끝·둥근 연결의 굵은 선 (pts·width 는 이미 기기 픽셀)."""
    w = max(1, int(round(width_px)))
    rgb = tuple(fill[:3])
    seq = [(float(x), float(y)) for x, y in pts]
    d.line(seq, fill=rgb + (alpha,), width=w, joint="curve")
    for x, y in (seq[0], seq[-1]):
        r = w / 2.0
        d.ellipse([x - r, y - r, x + r, y + r], fill=rgb + (alpha,))


def arc_pts(cx, cy, r, a0, a1, steps=40):
        out = []
        for i in range(steps + 1):
            a = math.radians(a0 + (a1 - a0) * i / steps)
            out.append((cx + r * math.cos(a), cy + r * math.sin(a)))
        return out


def draw_art(size=G, inset=1.0, maskable=False):
    """아이콘 한 장. inset<1 이면 그림을 가운데로 줄인다(마스커블 안전영역)."""
    S = size * SS
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))

    # ── 바탕
    bg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    vertical_gradient(bg, TOP, BOT)
    radial_glow(bg, S * 0.82, S * 0.12, S * 0.62, (255, 186, 92), 58)
    radial_glow(bg, S * 0.08, S * 0.92, S * 0.5, (120, 168, 255), 30)
    if not maskable:
        bg.putalpha(rounded_mask(size, 232))
    img.alpha_composite(bg)

    art = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(art)

    # 그림 좌표계: 1024 격자 → inset 만큼 가운데로, 그 다음 슈퍼샘플 픽셀
    def T(x, y):
        return ((512 + (x - 512) * inset) * SS, (512 + (y - 512) * inset) * SS)

    def SZ(v):
        return v * inset * SS

    # ── 스캔 브래킷 (네 모서리)
    L, R, Tp, Bt = 236, 788, 236, 788
    arm = 150          # 꺾쇠 길이
    bw = 40
    corners = [
        [(L, Tp + arm), (L, Tp + bw / 2), (L + bw / 2, Tp), (L + arm, Tp)],      # 좌상
        [(R - arm, Tp), (R - bw / 2, Tp), (R, Tp + bw / 2), (R, Tp + arm)],      # 우상
        [(L, Bt - arm), (L, Bt - bw / 2), (L + bw / 2, Bt), (L + arm, Bt)],      # 좌하
        [(R - arm, Bt), (R - bw / 2, Bt), (R, Bt - bw / 2), (R, Bt - arm)],      # 우하
    ]
    shadow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    for c in corners:
        stroke(sd, [T(*p) for p in c], SZ(bw), (30, 52, 90), 90)
    shadow = shadow.filter(ImageFilter.GaussianBlur(px(14)))
    art.alpha_composite(shadow)
    for c in corners:
        stroke(d, [T(*p) for p in c], SZ(bw), INK_SOFT)

    # ── 스캔 점선 그리드 (아주 옅게)
    for gx in range(0, 11):
        for gy in range(0, 11):
            x = 300 + gx * 42
            y = 300 + gy * 42
            if x > 726 or y > 726:
                continue
            if L + 40 < x < R - 40 and Tp + 40 < y < Bt - 40:
                a = 16 if (gx + gy) % 2 == 0 else 0
                if a:
                    r = SZ(3.2)
                    cx, cy = T(x, y)
                    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=INK + (a,))

    # ── 돈줄 상승선
    line = [(330, 668), (452, 556), (532, 610), (676, 436)]
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    stroke(gd, [T(*p) for p in line], SZ(56), AMBER, 200)
    glow = glow.filter(ImageFilter.GaussianBlur(px(20)))
    art.alpha_composite(glow)
    stroke(d, [T(*p) for p in line], SZ(54), AMBER)

    # 밝은 하이라이트(선 위쪽 얇게)
    hi = [(x, y - 6) for x, y in line]
    stroke(d, [T(*p) for p in hi], SZ(16), AMBER_HI, 210)

    # ── 끝점: 스캔 점 + 동심 링
    ex, ey = T(676, 436)
    for rr, a, wd in ((SZ(74), 70, 10), (SZ(50), 110, 9)):
        box = [ex - rr, ey - rr, ex + rr, ey + rr]
        d.ellipse(box, outline=AMBER + (a,), width=max(2, int(round(SZ(wd)))))
    r = SZ(26)
    d.ellipse([ex - r, ey - r, ex + r, ey + r], fill=AMBER + (255,))
    r2 = SZ(11)
    d.ellipse([ex - r2, ey - r2, ex + r2, ey + r2], fill=(255, 255, 255, 235))

    # ── 시작점 점
    sx, sy = T(330, 668)
    r = SZ(20)
    d.ellipse([sx - r, sy - r, sx + r, sy + r], fill=INK_SOFT)

    img.alpha_composite(art)
    return img


def save(img, size, name):
    out = img.resize((size * 4, size * 4), Image.LANCZOS).resize((size, size), Image.LANCZOS)
    p = os.path.join(OUT, name)
    out.save(p, "PNG", optimize=True)
    print("%-30s %dx%d %d KB" % (name, size, size, os.path.getsize(p) // 1024))
    return p


if __name__ == "__main__":
    base = draw_art(G, inset=1.0, maskable=False)
    save(base, 1024, "icon-1024.png")
    save(base, 512, "icon-512.png")
    save(base, 192, "icon-192.png")
    save(base, 180, "apple-touch-icon-180.png")

    # 마스커블: 바탕은 꽉 차게, 그림은 안전영역(가운데 78%)으로
    mk = Image.new("RGBA", (G * SS, G * SS), (0, 0, 0, 0))
    vertical_gradient(mk, TOP, BOT)
    radial_glow(mk, G * SS * 0.82, G * SS * 0.12, G * SS * 0.62, (255, 186, 92), 58)
    art = draw_art(G, inset=0.78, maskable=True)
    mk.alpha_composite(art)
    save(mk, 512, "icon-maskable-512.png")

    # 확인용 콘택트 시트
    sheet = Image.new("RGB", (1180, 420), (238, 241, 246))
    x = 30
    for name, size in (("icon-1024.png", 320), ("icon-512.png", 200),
                       ("icon-192.png", 120), ("apple-touch-icon-180.png", 96),
                       ("icon-maskable-512.png", 200)):
        im = Image.open(os.path.join(OUT, name)).convert("RGBA")
        im = im.resize((size, size), Image.LANCZOS)
        sheet.paste(im, (x, 60), im)
        x += size + 34
    sheet.save(os.path.join(OUT, "preview-sheet.png"))
    print("preview-sheet.png")
