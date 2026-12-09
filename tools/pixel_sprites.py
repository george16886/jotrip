"""像素風主題的圖：從 Garmin-Pixel-Cat 的字元畫（shared/art/sprites.txt）轉成 SVG，寫進 pixel.css 的 sprites 區塊

用法：python tools/pixel_sprites.py [sprites.txt 的路徑]
沒給路徑時用 D:/Garmin-Pixel-Cat/0_develop/shared/art/sprites.txt。改完記得把 pixel.css 也複製到 Travel-Plan。
"""
import os
import re
import sys
from urllib.parse import quote

SRC = sys.argv[1] if len(sys.argv) > 1 else "D:/Garmin-Pixel-Cat/0_develop/shared/art/sprites.txt"
CSS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "pixel.css")

# 顏色對照：咪幾同網頁圖鑑（build_web.py 的 MIJI），天氣同錶面（Sprites.wxColor），魚乾用錶面達標時的金色
MIJI = {"G": "#555555", "L": "#AAAAAA", "W": "#FFFFFF", "K": "#000000", "E": "#AAFF55", "D": "#55AA00",
        "Y": "#FFFF55", "N": "#FF5555", "B": "#55FFFF", "P": "#FFAAAA"}
WX = {"Y": "#FFAA00", "B": "#55AAFF", "Z": "#FFFF55", "L": "#AAAAAA", "D": "#555555", "W": "#FFFFFF"}
FISH = {"#": "#FFAA00", "E": "#FFFFFF"}

# CSS 變數名稱 → (圖名, 配色, 拿掉外框, 左右翻轉)
WANT = {
    "miji": ("MIJI_NORMAL", MIJI, True, False),
    "miji-happy": ("MIJI_HAPPY", MIJI, True, False),
    "fish": ("FISH", FISH, False, True),  # 原圖頭朝左（面向右邊的貓），頁首的魚在貓左邊，翻過來
    "wx-sun": ("WX_0", WX, False, False),
    "wx-partly": ("WX_1", WX, False, False),
    "wx-cloudy": ("WX_2", WX, False, False),
    "wx-rain": ("WX_3", WX, False, False),
    "wx-thunder": ("WX_4", WX, False, False),
    "wx-snow": ("WX_5", WX, False, False),
    "wx-fog": ("WX_6", WX, False, False),
}


def load(path):
    arts, name = {}, None
    for line in open(path, encoding="utf-8"):
        line = line.rstrip("\n")
        if line.startswith("== "):
            name = line[3:].strip()
            arts[name] = []
        elif name and line and not line.startswith("# "):
            arts[name].append(line)
        elif not line:
            name = None
    return arts


def no_outline(rows):
    """同 build_web.py：從外面連進來的黑框（K）拿掉，深色底上才不會一圈黑；眼睛、嘴巴的 K 留著"""
    g = [list(r) for r in rows]
    h, w = len(g), len(g[0])
    changed = True
    while changed:
        changed = False
        for y in range(h):
            for x in range(w):
                if g[y][x] != "K":
                    continue
                if any(not (0 <= y + dy < h and 0 <= x + dx < w) or g[y + dy][x + dx] == "."
                       for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                    g[y][x] = "."
                    changed = True
    return ["".join(r) for r in g]


def svg(rows, pal):
    """每種顏色一條 path，同一列連續的格子合成一段；crispEdges 放大也不糊"""
    w, h = max(len(r) for r in rows), len(rows)
    paths = {}
    for y, r in enumerate(rows):
        x = 0
        while x < len(r):
            c = r[x]
            if c == ".":
                x += 1
                continue
            n = 1
            while x + n < len(r) and r[x + n] == c:
                n += 1
            paths.setdefault(pal[c], []).append(f"M{x} {y}h{n}v1h-{n}z")
            x += n
    body = "".join(f"<path fill='{c}' d='{''.join(d)}'/>" for c, d in paths.items())
    return f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 {w} {h}' shape-rendering='crispEdges'>{body}</svg>"


def main():
    arts = load(SRC)
    out = []
    for var, (name, pal, strip, flip) in WANT.items():
        rows = arts[name]
        if strip:
            rows = no_outline(rows)
        if flip:
            rows = [r[::-1] for r in rows]
        uri = quote(svg(rows, pal), safe="=:/' ")
        out.append(f'  --px-{var}: url("data:image/svg+xml,{uri}");')
    block = "/* sprites:start（tools/pixel_sprites.py 產生，不要手動修改） */\nbody.theme-pixel {\n" + "\n".join(out) + "\n}\n/* sprites:end */"
    css = open(CSS, encoding="utf-8").read()
    css, n = re.subn(r"/\* sprites:start.*?/\* sprites:end \*/", lambda _: block, css, flags=re.S)
    if n != 1:
        sys.exit("pixel.css 裡找不到 sprites:start / sprites:end")
    open(CSS, "w", encoding="utf-8", newline="\n").write(css)
    print(f"寫入 {len(out)} 張圖到 {CSS}")


if __name__ == "__main__":
    main()
