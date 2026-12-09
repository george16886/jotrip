"""廣告片的配樂和音效（原創，程式合成，沒有版權問題）：python music.py timeline.json out.wav

跟 timeline.json 對齊，120 BPM（一拍 0.5 秒、一小節 2 秒）：
- 開場聊天：低音鋪底、越來越密的滴答聲，每則訊息一聲「叮咚」；「揪團出國／總是一團亂？」兩下重擊，接上升音效
- 4 秒品牌亮相：鈸＋全部樂器進來（C–G–Am–F），主旋律從 7 秒開始
- 每換一個功能：「咻」一聲
- 三個「免」：樂器停掉，每拍一下重擊和弦
- 結尾：回到完整編制，最後一個和弦延長、淡出
"""
import json
import sys
import wave

import numpy as np

SR = 44100
TL = json.load(open(sys.argv[1], encoding='utf8'))
out = sys.argv[2] if len(sys.argv) > 2 else 'music.wav'
DUR = TL['duration']
BEAT = 60 / TL['bpm']
BAR = 4 * BEAT
N = int((DUR + 1) * SR)
L = np.zeros(N)
R = np.zeros(N)
rng = np.random.default_rng(11)
SC = {s['id']: s for s in TL['scenes']}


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


def env(n, tau, attack=0.004):
    e = np.exp(-np.arange(n) / SR / tau)
    a = int(attack * SR)
    if a:
        e[:a] *= np.linspace(0, 1, a)
    return e


def tt(length):
    return np.arange(int(length * SR)) / SR


def lowpass(x, a):
    y = np.empty_like(x)
    acc = 0.0
    for i in range(len(x)):  # 一階低通（樣本不多，直接跑）
        acc += a * (x[i] - acc)
        y[i] = acc
    return y


# ---------- 音色 ----------
def bell(m, length=1.2):
    t = tt(length + .8)
    f = hz(m)
    s = np.sin(2 * np.pi * f * t) + .4 * np.sin(2 * np.pi * 2 * f * t) + .15 * np.sin(2 * np.pi * 3.01 * f * t) + .08 * np.sin(2 * np.pi * 4.2 * f * t)
    return s * env(len(t), .5)


def pluck(m, length=.5):
    t = tt(length)
    f = hz(m)
    s = 2 / np.pi * np.arcsin(np.sin(2 * np.pi * f * t)) + .3 * np.sin(2 * np.pi * 2 * f * t)
    return s * env(len(t), .14)


def saw_pad(ms, length):
    t = tt(length)
    s = np.zeros(len(t))
    for m in ms:
        for d in (-.08, .08):
            f = hz(m + d)
            s += 2 * ((t * f) % 1) - 1
    s = lowpass(s / len(ms), .06)
    a = np.minimum(1, t / .25) * np.minimum(1, (length - t) / .3)
    return s * a


def bass(m, length):
    t = tt(length)
    f = hz(m)
    s = np.sin(2 * np.pi * f * t) + .35 * np.sin(2 * np.pi * 2 * f * t) + .1 * np.sign(np.sin(2 * np.pi * f * t))
    return s * np.minimum(1, (length - t) / .02) * env(len(t), .5, .005)


def kick(big=False):
    t = tt(.35 if big else .22)
    f = 45 + (140 if big else 110) * np.exp(-t / .035)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * env(len(t), .12 if big else .07, .001)


def noise(length, tau, hp=1):
    s = rng.standard_normal(int(length * SR))
    for _ in range(hp):
        s = np.diff(s, prepend=0)
    return s * env(len(s), tau, .001)


def clap():
    s = np.zeros(int(.25 * SR))
    for k, d in enumerate((0, .011, .022)):
        n = noise(.2, .02 if k < 2 else .07)
        i = int(d * SR)
        s[i:i + len(n)] += n[: len(s) - i]
    return s


def crash(length=2.0):
    return noise(length, .7, 2) * .6


def whoosh(length=.45, up=True):
    n = rng.standard_normal(int(length * SR))
    t = np.linspace(0, 1, len(n))
    a = (t if up else 1 - t) ** 2 * np.sin(np.pi * t) ** .5
    k = .02 + .25 * (t if up else 1 - t)
    y = np.empty_like(n)
    acc = 0.0
    for i in range(len(n)):
        acc += k[i] * (n[i] - acc)
        y[i] = acc
    return y * a * 3


def riser(length):
    t = tt(length)
    f = 200 * 2 ** (t / length * 3)
    tone = np.sin(2 * np.pi * np.cumsum(f) / SR)
    nz = whoosh(length, True) / 3
    return (tone * .25 + nz) * (t / length) ** 2


def blip(m1, m2):
    s = np.zeros(int(.3 * SR))
    for k, m in enumerate((m1, m2)):
        t = tt(.18)
        x = np.sin(2 * np.pi * hz(m) * t) * env(len(t), .06, .002)
        i = int(k * .075 * SR)
        s[i:i + len(x)] += x
    return s


def boom():
    t = tt(1.2)
    f = 30 + 60 * np.exp(-t / .08)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * env(len(t), .4, .001)


# ---------- 和弦 ----------
CHORDS = [(48, [60, 64, 67]), (43, [59, 62, 67]), (45, [57, 60, 64]), (41, [57, 60, 65])]  # C G Am F
MEL = [  # 每小節 8 個八分音符，None 是休止
    [76, None, 79, 81, 79, None, 76, 74], [74, None, 79, None, 81, 79, 74, None],
    [72, None, 76, 81, 79, None, 76, None], [77, 76, 77, 79, 81, None, 79, None],
    [84, None, 83, 81, 79, None, 76, 79], [83, None, 81, 79, 74, None, 79, None],
    [81, None, 79, 76, 72, None, 76, 79], [77, None, 79, 81, 84, None, None, None],
]

# ---------- 開場（0–4 秒） ----------
H = TL['hook']
add(0, saw_pad([45, 52, 57, 60], 3.9), .3)
add(0, bass(33, 3.9), .3)
for k in range(32):  # 十六分音符的滴答，越來越大聲
    t = k * BEAT / 4
    if t >= H['slam1']:
        break
    add(t, noise(.03, .008, 2), .04 + .08 * t / H['slam1'], .3 if k % 2 else -.3)
for i, (_, _, t) in enumerate(H['msgs']):
    add(t, blip(84 + (i % 3) * 2, 91 + (i % 2) * 2), .4, -.25 if i % 2 else .25)
for t in (H['slam1'], H['slam2']):
    add(t, kick(True), 1.3)
    add(t, boom(), 1.0)
    add(t, noise(.4, .12, 1), .25)
add(H['slam2'] + .1, riser(4 - H['slam2'] - .12), .6)

# ---------- 主段落（4 秒到三個「免」之前，結尾再一次） ----------
def groove(t0, t1, melody_from=None):
    bars = int(round((t1 - t0) / BAR))
    for b in range(bars):
        s = t0 + b * BAR
        root, notes = CHORDS[b % 4]
        add(s, saw_pad([n - 12 for n in notes] + [notes[0]], BAR), .07)
        arp = [notes[0], notes[1], notes[2], notes[1] + 12, notes[2] + 12, notes[1] + 12, notes[2], notes[1]]
        for k in range(8):
            add(s + k * BEAT / 2, pluck(arp[k]), .075, .35 if k % 2 else -.35)
        for k in range(8):  # 貝斯：八分音符，反拍高八度
            add(s + k * BEAT / 2, bass(root + (12 if k % 2 else 0), BEAT / 2 * .9), .22)
        for k in range(4):
            add(s + k * BEAT, kick(), .55)
            add(s + k * BEAT + BEAT / 2, noise(.06, .02, 2), .05, .2)  # 反拍 hi-hat
            if k % 2:
                add(s + k * BEAT, clap(), .16)
        for k in range(16):
            add(s + k * BEAT / 4, noise(.025, .006, 2), .018 if k % 2 else .028, -.2)
        if melody_from is not None and s >= melody_from:
            mel = MEL[int(round((s - melody_from) / BAR)) % 8]
            for k, m in enumerate(mel):
                if m is not None:
                    add(s + k * BEAT / 2, bell(m), .13, .1)


stamps = SC['stamps']
groove(4, stamps['start'], melody_from=SC['create']['start'])
add(4, crash(2.5), .22)
add(4, kick(True), .6)
add(4, bell(84, 2), .18)
add(4.05, bell(88, 2), .12)

# 每次換鏡頭「咻」一聲（剛好在剪接點達到最大聲）
for s in TL['scenes']:
    if s['kind'] in ('phone', 'themes') and s['start'] > 4:
        add(s['start'] - .3, whoosh(.45), .22, .3)
# 三種外觀：閃亮刷弦
th = SC['themes']['start']
for k, m in enumerate([72, 76, 79, 84, 88, 91, 96]):
    add(th + k * .04, bell(m, .6), .06)

# ---------- 三個「免」：每拍一下重擊 ----------
for i, _ in enumerate(stamps['words']):
    t = stamps['start'] + i * BEAT
    root, notes = CHORDS[i % 4]
    add(t, kick(True), .7)
    add(t, boom(), .3)
    add(t, clap(), .2)
    for m in notes:
        add(t, pluck(m + 12, .45), .12)
        add(t, bass(root, .45), .12)
add(stamps['start'] + 1.0, riser(1.0), .28)

# ---------- 結尾 ----------
cta = SC['cta']
add(cta['start'], crash(3), .22)
add(cta['start'], kick(True), .6)
groove(cta['start'], cta['start'] + 2 * BAR, melody_from=cta['start'])
end_t = cta['start'] + 2 * BAR
add(end_t, saw_pad([48, 55, 60, 64, 67], DUR - end_t + .5), .14)
add(end_t, bass(36, DUR - end_t), .25)
for k, m in enumerate([72, 76, 79, 84]):
    add(end_t + k * .08, bell(m, 2), .12)
add(end_t, kick(True), .5)

# ---------- 混音 ----------
mix = np.stack([L, R], axis=1)[: int(DUR * SR)]
# 簡單的殘響：幾個不同延遲的回音
wet = np.zeros_like(mix)
for d, g in ((.031, .22), (.047, .18), (.071, .14), (.113, .1), (.173, .07)):
    k = int(d * SR)
    wet[k:, 0] += mix[:-k, 1] * g
    wet[k:, 1] += mix[:-k, 0] * g
mix = mix + wet
fo = int(1.5 * SR)
mix[-fo:] *= np.linspace(1, 0, fo)[:, None] ** 1.5
mix = np.tanh(mix * 1.3)
mix *= .89 / max(1e-9, np.abs(mix).max())
pcm = (mix * 32767).astype('<i2')
with wave.open(out, 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())
print(f'已產生 {out}（{DUR:.1f} 秒）')
