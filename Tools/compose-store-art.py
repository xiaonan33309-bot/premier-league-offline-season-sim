"""Compose App Store marketing images (6.9-inch iPhone, 1320 x 2868) from real app captures.

Usage: python3 Tools/compose-store-art.py CAPTURES_DIR OUTPUT_DIR FONTS_DIR

CAPTURES_DIR holds StorePitch-<tag>.png, StoreLineup-<tag>.png, StoreReport-<tag>.png
(as exported by the store capture test). FONTS_DIR holds Noto Sans CJK sc/jp Black and Bold.
"""

import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1320, 2868
PURPLE = (38, 6, 82)
VIOLET = (92, 18, 150)
MAGENTA = (226, 22, 132)
MINT = (110, 240, 160)
WHITE = (255, 255, 255)

COPY = {
    "en-US": [
        ("YOUR XI.", "EVERY MATCHDAY.", "Manage a club through the real 2026/27 season", "StorePitch"),
        ("PICK THE", "STARTING XI", "Set the formation, then lead your team out", "StoreLineup"),
        ("WATCH IT", "PLAY OUT LIVE", "Numbered players, live commentary, two real halves", "StorePitch"),
        ("EVERY SHOT.", "EVERY PASS.", "Full match reports with simulated expected goals", "StoreReport"),
        ("100%", "OFFLINE", "No login, no ads. The whole match runs on your iPhone", "StoreLineup"),
    ],
    "zh-Hans": [
        ("你的首发", "每轮都由你定", "按 2026/27 真实英超赛程执教一支球队", "StorePitch"),
        ("排出", "首发十一人", "选好阵型，带队走上球场", "StoreLineup"),
        ("比赛实时", "在眼前上演", "号码球员跑位、实时解说、真实时长的上下半场", "StorePitch"),
        ("每次射门", "每脚传球", "完整赛后报告，含模拟预期进球", "StoreReport"),
        ("完全", "单机离线", "免登录、无广告，整场比赛都在 iPhone 上计算", "StoreLineup"),
    ],
    "ja": [
        ("君の11人で", "全節を戦え", "2026/27 シーズンの実際の日程でクラブを指揮", "StorePitch"),
        ("先発11人を", "選び抜け", "フォーメーションを決めてピッチへ", "StoreLineup"),
        ("試合が", "目の前で動く", "背番号付きの選手、実況、実時間の前後半", "StorePitch"),
        ("全シュート", "全パスを分析", "シミュレーション xG 付きの詳細レポート", "StoreReport"),
        ("完全", "オフライン", "ログイン不要・広告なし。試合はすべて iPhone 上で計算", "StoreLineup"),
    ],
}


def font(fonts, tag, weight, size):
    if tag == "en-US":
        name = {"Black": "/usr/share/fonts/opentype/inter/InterDisplay-Black.otf",
                "Bold": "/usr/share/fonts/opentype/inter/Inter-SemiBold.otf"}[weight]
        if Path(name).exists():
            return ImageFont.truetype(name, size)
    lang = "jp" if tag == "ja" else "sc"
    return ImageFont.truetype(str(fonts / f"NotoSansCJK{lang}-{weight}.otf"), size)


def background(seed):
    small = Image.new("RGB", (W // 4, H // 4))
    px = small.load()
    angle = math.radians(25 + seed * 9)
    dx, dy = math.cos(angle), math.sin(angle)
    for y in range(H // 4):
        for x in range(W // 4):
            t = (x * dx + y * dy) / (W // 4 * abs(dx) + H // 4 * abs(dy))
            t = max(0.0, min(1.0, t))
            if t < 0.55:
                k = t / 0.55
                c = [PURPLE[i] + (VIOLET[i] - PURPLE[i]) * k for i in range(3)]
            else:
                k = (t - 0.55) / 0.45
                c = [VIOLET[i] + (MAGENTA[i] - VIOLET[i]) * k for i in range(3)]
            px[x, y] = tuple(int(v) for v in c)
    bg = small.resize((W, H), Image.BICUBIC)
    # Diagonal stripes like a mown pitch.
    stripes = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(stripes)
    for i in range(-20, 30):
        x0 = i * 180
        d.polygon([(x0, 0), (x0 + 90, 0), (x0 + 90 - H // 2, H), (x0 - H // 2, H)], fill=14)
    bg = Image.composite(Image.new("RGB", (W, H), WHITE), bg, stripes)
    # Pitch markings.
    lines = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(lines)
    a = (255, 255, 255, 46)
    cy = 1900 + seed * 40
    d.ellipse((W // 2 - 520, cy - 520, W // 2 + 520, cy + 520), outline=a, width=10)
    d.line((0, cy, W, cy), fill=a, width=10)
    d.rectangle((W // 2 - 420, H - 330, W // 2 + 420, H + 200), outline=a, width=10)
    bg.paste(lines, (0, 0), lines)
    return bg


def phone(screen, width):
    screen = screen.convert("RGB")
    scale = width / screen.width
    screen = screen.resize((width, int(screen.height * scale)), Image.LANCZOS)
    bezel = 26
    radius = 120
    w, h = screen.width + 2 * bezel, screen.height + 2 * bezel
    body = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(body)
    d.rounded_rectangle((0, 0, w - 1, h - 1), radius=radius, fill=(14, 10, 22, 255))
    d.rounded_rectangle((3, 3, w - 4, h - 4), radius=radius - 3, outline=(90, 70, 120, 255), width=3)
    mask = Image.new("L", screen.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, screen.width - 1, screen.height - 1), radius=radius - bezel, fill=255)
    body.paste(screen, (bezel, bezel), mask)
    # Dynamic Island.
    iw = int(w * 0.28)
    ImageDraw.Draw(body).rounded_rectangle(((w - iw) // 2, bezel + 26, (w + iw) // 2, bezel + 26 + 88), radius=44, fill=(0, 0, 0, 255))
    return body


def shadow(img, blur=40, offset=(0, 40), opacity=140):
    w, h = img.size
    pad = blur * 3
    sh = Image.new("RGBA", (w + 2 * pad, h + 2 * pad), (0, 0, 0, 0))
    alpha = img.split()[3].point(lambda v: v * opacity // 255)
    sh.paste((20, 0, 40, 255), (pad + offset[0], pad + offset[1]), alpha)
    sh = sh.resize((sh.width // 4, sh.height // 4)).filter(ImageFilter.GaussianBlur(blur / 4)).resize(sh.size)
    return sh, pad


def fit(draw, text, fnt_for, max_w, start):
    size = start
    while size > 40:
        f = fnt_for(size)
        if draw.textlength(text, font=f) <= max_w:
            return f
        size -= 6
    return fnt_for(size)


def compose(tag, index, line1, line2, sub, screen_path, icon, fonts):
    img = background(index)
    d = ImageDraw.Draw(img)
    top = 190
    f1 = fit(d, line1, lambda s: font(fonts, tag, "Black", s), W - 160, 170)
    f2 = fit(d, line2, lambda s: font(fonts, tag, "Black", s), W - 160, 170)
    d.text((W // 2, top), line1, font=f1, fill=WHITE, anchor="mt")
    y2 = top + f1.size + 24
    d.text((W // 2, y2), line2, font=f2, fill=MINT, anchor="mt")
    fs = fit(d, sub, lambda s: font(fonts, tag, "Bold", s), W - 200, 58)
    ys = y2 + f2.size + 50
    d.text((W // 2, ys), sub, font=fs, fill=(255, 255, 255, 235), anchor="mt")
    if index == 0:
        ic = icon.resize((190, 190), Image.LANCZOS)
        m = Image.new("L", ic.size, 0)
        ImageDraw.Draw(m).rounded_rectangle((0, 0, 189, 189), radius=44, fill=255)
        img.paste(ic, ((W - 190) // 2, ys + fs.size + 60), m)
        phone_top = ys + fs.size + 60 + 190 + 70
    else:
        phone_top = ys + fs.size + 90
    device = phone(Image.open(screen_path), 1020)
    sh, pad = shadow(device)
    x = (W - device.width) // 2
    img.paste(sh, (x - pad, phone_top - pad), sh)
    img.paste(device, (x, phone_top), device)
    return img.convert("RGB")


def main(src, out, fonts):
    src, out, fonts = Path(src), Path(out), Path(fonts)
    icon = Image.open(Path(__file__).resolve().parent.parent / "Touchline/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon.png").convert("RGB")
    for tag, slides in COPY.items():
        folder = out / tag
        folder.mkdir(parents=True, exist_ok=True)
        for i, (l1, l2, sub, screen) in enumerate(slides):
            path = src / f"{screen}-{tag}.png"
            if not path.exists():
                path = src / tag / f"{screen}.png"
            compose(tag, i, l1, l2, sub, path, icon, fonts).save(folder / f"{i + 1:02d}-{screen}.png")
            print(folder / f"{i + 1:02d}-{screen}.png")


if __name__ == "__main__":
    main(*sys.argv[1:4])
