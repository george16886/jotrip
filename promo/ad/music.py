"""廣告片的配樂和音效（原創，程式合成，沒有版權問題）：python music.py timeline.json out.wav

輕快爵士：雙倍速的搖擺（畫面 90 BPM，樂團用 180 的感覺在跑，剪接點還是落在拍子上）、
walking bass、短促的 Rhodes 和弦、ride 鈸、彈指，鐵琴主旋律。
和弦 Cmaj9–Am9–Dm9–G13（I–vi–ii–V），半個畫面小節一個；節拍和每一段的時間都讀 timeline.json（目前 90 BPM）。
- 開場聊天：電鋼琴短和弦、彈指和鼓刷，貝斯只走兩拍；每則訊息一聲「叮」；兩行字出現時各一個鐵琴和弦
- 品牌亮相：貝斯、鼓進來，主旋律從「建立旅行」那段開始
- 換功能：鼓刷輕掃一下
- 「免費…」清單：每一行一個鐵琴音
- 結尾：一小節之後停在 Cmaj9，延長、淡出
"""
import json
import os
import sys
import wave

import numpy as np

SR = 44100
TL = json.load(open(sys.argv[1], encoding='utf8'))
out = sys.argv[2] if len(sys.argv) > 2 else 'music.wav'
DUR = TL['duration']
BEAT = 60 / TL['bpm']
BAR = 4 * BEAT
SWING = 2 / 3  # 反拍落在一拍的 2/3（三連音搖擺）
# 樂團的「一拍」是畫面的半拍（雙倍速），快的時候搖擺比較淺
FB = BEAT / 2
FBAR = 4 * FB
FSW = .6
N = int((DUR + 2) * SR)
L = np.zeros(N)
R = np.zeros(N)
rng = np.random.default_rng(5)
SC = {s['id']: s for s in TL['scenes']}
REV = SC['reveal']['start'] if 'reveal' in SC else SC['hook']['end']  # 沒有品牌亮相的影片：開場一結束樂團就進來
CTA = SC['cta']['start']


def hz(m):
    return 440 * 2 ** ((m - 69) / 12)


def add(t, sig, vol, pan=0.0):
    i = int(t * SR)
    if i >= N or i + len(sig) <= 0:
        return
    if i < 0:
        sig, i = sig[-i:], 0
    sig = sig[: N - i]
    L[i:i + len(sig)] += sig * vol * (1 - max(0, pan))
    R[i:i + len(sig)] += sig * vol * (1 + min(0, pan))


def tt(length):
    return np.arange(int(length * SR)) / SR


def env(n, tau, attack=0.004):
    e = np.exp(-np.arange(n) / SR / tau)
    a = int(attack * SR)
    if a:
        e[:a] *= np.linspace(0, 1, a)
    return e


def release(sig, length, rel=0.08):
    """length 秒之後在 rel 秒內收掉"""
    n, k = int(length * SR), int(rel * SR)
    if n >= len(sig):
        return sig
    sig = sig.copy()
    sig[n:n + k] *= np.linspace(1, 0, len(sig[n:n + k]))
    sig[n + k:] = 0
    return sig


def eighth(k):
    """一小節裡第 k 個八分音符（0–7）的時間，反拍搖擺"""
    return (k // 2 + (SWING if k % 2 else 0)) * BEAT


def f8(k):
    """樂團小節（雙倍速）裡第 k 個八分音符的時間"""
    return (k // 2 + (FSW if k % 2 else 0)) * FB


# ---------- 音色 ----------
def rhodes(m, length):
    t = tt(length + 1.2)
    f = hz(m)
    idx = 1.6 * np.exp(-t / .25)  # 起音時亮、之後變圓
    s = np.sin(2 * np.pi * f * t + idx * np.sin(2 * np.pi * f * t))
    s += .12 * np.sin(2 * np.pi * 14 * f * t) * np.exp(-t / .03)  # 敲擊的「叮」
    s *= 1 + .18 * np.sin(2 * np.pi * 4.5 * t)  # 顫音
    return release(s * env(len(t), 1.4, .003), length, .25)


def vibes(m, length=1.0):
    t = tt(length + 1.5)
    f = hz(m)
    s = np.sin(2 * np.pi * f * t) + .25 * np.sin(2 * np.pi * 4 * f * t) * np.exp(-t / .15) + .1 * np.sin(2 * np.pi * 10 * f * t) * np.exp(-t / .04)
    s *= 1 + .3 * np.sin(2 * np.pi * 5.5 * t)  # 鐵琴的馬達顫音
    return release(s * env(len(t), 1.3, .002), length + .3, .4)


def upright(m, length):
    t = tt(length + .1)
    f = hz(m)
    s = np.sin(2 * np.pi * f * t) + .45 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t / .12) + .15 * np.sin(2 * np.pi * 3 * f * t) * np.exp(-t / .05)
    return release(s * env(len(t), .55, .008), length, .05)


def ride(accent=1.0):
    t = tt(1.2)
    s = np.zeros(len(t))
    for f in (3520, 4170, 5310, 6280, 7470):  # 不成倍數的金屬泛音
        s += np.sign(np.sin(2 * np.pi * f * t + rng.uniform(0, 6)))
    s = s / 5 * .5 + np.diff(rng.standard_normal(len(t)), prepend=0) * .5
    ping = np.sin(2 * np.pi * 2650 * t) * np.exp(-t / .06) * .6
    return (s * env(len(t), .45, .001) + ping) * accent


def chick():
    t = tt(.08)
    return np.diff(rng.standard_normal(len(t)), n=2, prepend=[0, 0]) * env(len(t), .015, .002) * .3


def brush(length=.35, tau=.12):
    n = rng.standard_normal(int(length * SR))
    y = np.empty_like(n)
    acc = 0.0
    for i in range(len(n)):  # 一階低通，聲音比較柔
        acc += .35 * (n[i] - acc)
        y[i] = acc
    return y * env(len(y), tau, .03)


def snap():
    """彈指：很短、很亮的一聲"""
    t = tt(.06)
    n = np.diff(rng.standard_normal(len(t)), prepend=0)
    return (n * .7 + np.sin(2 * np.pi * 2300 * t) * .5) * env(len(t), .012, .001)


def kick():
    t = tt(.25)
    f = 48 + 50 * np.exp(-t / .03)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * env(len(t), .09, .002)


def swell(length):
    """鈸聲慢慢變大（反過來的鈸）"""
    r = ride(1)[: int(length * SR)]
    return r[::-1] * np.linspace(0, 1, len(r)) ** 2


def ding(m):
    t = tt(.4)
    return np.sin(2 * np.pi * hz(m) * t) * env(len(t), .12, .002) + .3 * np.sin(2 * np.pi * 2 * hz(m) * t) * env(len(t), .05, .002)


# ---------- 和弦 ----------
# (貝斯根音, 電鋼琴的無根音型)
CHORDS = [
    (36, [64, 67, 71, 74]),  # Cmaj9
    (33, [60, 64, 67, 71]),  # Am9
    (38, [65, 69, 72, 76]),  # Dm9
    (31, [65, 71, 76, 81]),  # G13
]
# 鐵琴主旋律：每小節 (第幾個八分音符, 音, 長度幾個八分音符)
MEL = [
    [(1, 76, 1), (2, 79, 1), (3, 81, 2), (6, 79, 1), (7, 76, 1)],
    [(0, 72, 3), (4, 76, 1), (5, 74, 1), (6, 72, 2)],
    [(1, 77, 1), (2, 81, 1), (3, 84, 2), (6, 83, 1), (7, 81, 1)],
    [(0, 79, 4), (5, 77, 1), (6, 76, 1), (7, 74, 1)],
    [(0, 76, 1), (1, 79, 1), (2, 84, 2), (4, 83, 1), (5, 81, 1), (6, 79, 2)],
    [(1, 81, 1), (2, 79, 1), (3, 76, 1), (4, 72, 4)],
    [(0, 77, 1), (1, 76, 1), (2, 74, 1), (3, 72, 1), (4, 74, 2), (6, 77, 2)],
    [(0, 76, 6)],
]


def walk(root, nxt):
    """walking bass：根音、三音、五音，最後一拍半音接到下一個和弦"""
    third = root + (3 if root in (33, 38) else 4)
    approach = nxt - 1 if nxt % 12 == 0 else nxt + 1
    return [root, third, root + 7, approach if abs(approach - root) < 12 else nxt - 1]


def comp(s, notes, k_pat, vol=.085):
    """電鋼琴短促的和弦（staccato），k_pat：這一小節（雙倍速）在第幾個八分音符彈"""
    for k, ln in k_pat:
        for j, m in enumerate(notes):
            add(s + f8(k) + j * .005, rhodes(m, ln * FB), vol, -.25)


# 每兩小節換一種彈法，聽起來比較活
COMP = [((0, .5), (3, .6)), ((1, .5), (5, 1.4)), ((0, .45), (2, .45), (7, .9)), ((3, .5), (6, .5))]


def band(t0, t1, melody_from=None):
    """全部樂器，從 t0 到 t1；一個樂團小節是畫面的半小節"""
    b = 0
    while t0 + b * FBAR < t1 - 1e-6:
        s = t0 + b * FBAR
        root, notes = CHORDS[b % 4]
        nxt = CHORDS[(b + 1) % 4][0]
        comp(s, notes, COMP[(b // 2 + b) % 4])
        for k, m in enumerate(walk(root, nxt)):
            if s + k * FB < t1:
                add(s + k * FB, upright(m, FB * .85), .19)
        # ride：1、2、2 的反拍、3、4、4 的反拍（spang-a-lang）
        for k, acc in ((0, 1), (2, .8), (3, .55), (4, .9), (6, .8), (7, .55)):
            if s + f8(k) < t1:
                add(s + f8(k), ride(acc), .045, .35)
        for k in (1, 3):  # 2、4 拍：hi-hat、彈指、鼓刷
            add(s + k * FB, chick(), .45, .2)
            add(s + k * FB, snap(), .14, -.4)
            add(s + k * FB, brush(.18, .05), .05, -.15)
        add(s, kick(), .07)
        if b % 2:
            add(s + f8(5), kick(), .035)
        if melody_from is not None and s >= melody_from - 1e-6:
            mi = int(round((s - melody_from) / FBAR)) % 8
            for k, m, ln in MEL[mi]:
                if s + f8(k) < t1:
                    add(s + f8(k), vibes(m, ln * FB / 2), .12, .2)
        b += 1


# ---------- 開場：只有電鋼琴和鼓刷 ----------
H = TL['hook']
b = 0
while b * FBAR < REV - 1e-6:
    s0 = b * FBAR
    root, notes = CHORDS[(b + 1) % 4]  # 從 Am9 開始
    comp(s0, notes, ((0, .5), (3, .6)) if b % 2 == 0 else ((1, .5), (5, .9)), .06)
    for k in (0, 2):
        if s0 + k * FB < REV:
            add(s0 + k * FB, upright(root + (7 if k else 0), FB * 1.7), .13)
    for k in (1, 3):
        if s0 + k * FB < REV:
            add(s0 + k * FB, snap(), .12, -.4)
            add(s0 + k * FB, brush(.18, .05), .035, .1)
    b += 1
for i, (_, _, t) in enumerate(H['msgs']):
    add(t, ding(88 + (i % 3) * 3), .12, -.3 if i % 2 else .3)
for t, ms in ((H['slam1'], [69, 72, 76, 79]), (H['slam2'], [71, 74, 77, 81])):
    for k, m in enumerate(ms):
        add(t + k * .05, vibes(m, 1.2), .1)
add(REV - 1.2, swell(1.2), .1, .3)

# ---------- 主段落 ----------
# 主旋律從第一個功能開始（品牌亮相之後那段）
band(REV, CTA, melody_from=SC['reveal']['end'] if 'reveal' in SC else REV)
add(REV, ride(1.2), .07)
# 換功能：鼓刷輕掃
for s in TL['scenes']:
    if s['kind'] in ('phone', 'themes') and s['start'] > REV:
        add(s['start'] - .2, brush(.5, .2), .1, .3)
# 六種外觀：鐵琴往上刷
if 'themes' in SC:
    for k, m in enumerate([72, 76, 79, 83, 86, 88]):
        add(SC['themes']['start'] + k * .06, vibes(m, .5), .05)
# 「免費…」清單：每一行一個鐵琴音
stamps = SC['stamps']
for i, m in enumerate([79, 81, 84, 88]):
    add(stamps['start'] + .1 + i * stamps['gap'], vibes(m, .5), .09)

# ---------- 結尾：一小節之後停在 Cmaj9 ----------
band(CTA, CTA + BAR)
end_t = CTA + BAR
for j, m in enumerate([48, 55, 64, 67, 71, 74]):
    add(end_t + j * .03, rhodes(m, DUR - end_t + .5), .07)
add(end_t, upright(36, 1.5), .2)
add(end_t, ride(1), .06)
for k, m in enumerate([76, 79, 83, 86]):
    add(end_t + .1 + k * .12, vibes(m, 1.5), .07, .2)

# ---------- 混音 ----------
mix = np.stack([L, R], axis=1)[: int(DUR * SR)]
wet = np.zeros_like(mix)  # 小房間的殘響
for d, g in ((.023, .2), (.041, .17), (.067, .14), (.103, .11), (.149, .08), (.211, .05)):
    k = int(d * SR)
    wet[k:, 0] += mix[:-k, 1] * g
    wet[k:, 1] += mix[:-k, 0] * g
mix = mix + wet
# 人聲（timeline 的 voices：[{file, at, vol}]，44.1 kHz 16-bit wav，路徑從 timeline 的資料夾算）：唸的時候配樂壓低
for v in TL.get('voices', []):
    with wave.open(os.path.join(os.path.dirname(os.path.abspath(sys.argv[1])), v['file']), 'rb') as w:
        assert w.getframerate() == SR and w.getsampwidth() == 2, v['file'] + ' 要先轉成 44.1 kHz 16-bit'
        x = np.frombuffer(w.readframes(w.getnframes()), '<i2').reshape(-1, w.getnchannels()).mean(1) / 32768
    i = int(v['at'] * SR)
    x = x[: max(0, len(mix) - i)]
    t = np.arange(len(mix)) / SR
    mix *= np.interp(t, [v['at'] - .25, v['at'], v['at'] + len(x) / SR, v['at'] + len(x) / SR + .4], [1, .25, .25, 1])[:, None]
    mix[i:i + len(x)] += (x / max(1e-9, np.abs(x).max()) * v.get('vol', .8))[:, None]
fo = int(2.0 * SR)
mix[-fo:] *= np.linspace(1, 0, fo)[:, None] ** 1.5
mix = np.tanh(mix * 1.1)
mix *= .89 / max(1e-9, np.abs(mix).max())
pcm = (mix * 32767).astype('<i2')
with wave.open(out, 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())
print(f'已產生 {out}（{DUR:.1f} 秒）')
