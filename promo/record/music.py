"""合成宣傳影片的背景音樂（原創，沒有版權問題）：python music.py <秒數> <輸出.wav>

112 BPM、C 大調，C–G–Am–F 和弦進行；鐘聲主旋律、撥弦琶音、貝斯、輕鼓和沙鈴。
前 2 小節只有伴奏，最後 2.5 秒淡出。
"""
import sys
import wave

import numpy as np

SR = 44100
BPM = 112
BEAT = 60 / BPM
BAR = 4 * BEAT

dur = float(sys.argv[1]) if len(sys.argv) > 1 else 75
out = sys.argv[2] if len(sys.argv) > 2 else 'music.wav'
N = int(dur * SR) + SR
mix = np.zeros(N)
rng = np.random.default_rng(7)


def hz(m):
    return 440 * 2 ** ((m - 69) / 12)


def add(t, sig, vol):
    i = int(t * SR)
    if i >= N:
        return
    sig = sig[: N - i]
    mix[i:i + len(sig)] += sig * vol


def env(n, tau, attack=0.005):
    t = np.arange(n) / SR
    e = np.exp(-t / tau)
    a = int(attack * SR)
    if a:
        e[:a] *= np.linspace(0, 1, a)
    return e


def bell(m, length):
    n = int((length + 0.6) * SR)
    t = np.arange(n) / SR
    f = hz(m)
    s = np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * 2 * f * t) + 0.12 * np.sin(2 * np.pi * 3.01 * f * t)
    return s * env(n, 0.45)


def pluck(m):
    n = int(0.6 * SR)
    t = np.arange(n) / SR
    f = hz(m)
    tri = 2 / np.pi * np.arcsin(np.sin(2 * np.pi * f * t))
    return tri * env(n, 0.18)


def bass(m, length):
    n = int(length * SR)
    t = np.arange(n) / SR
    s = np.sin(2 * np.pi * hz(m) * t) + 0.2 * np.sin(2 * np.pi * 2 * hz(m) * t)
    e = np.minimum(1, np.arange(n)[::-1] / (0.03 * SR)) * env(n, 0.8, 0.01)
    return s * e


def kick():
    n = int(0.18 * SR)
    t = np.arange(n) / SR
    f = 50 + 90 * np.exp(-t / 0.03)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, 0.06, 0.001)


def noise(length, tau, hp=True):
    n = int(length * SR)
    s = rng.standard_normal(n)
    if hp:
        s = np.diff(s, prepend=0)
    return s * env(n, tau, 0.001)


# 和弦（根音、和弦音）
CHORDS = [(48, [60, 64, 67]), (43, [59, 62, 67]), (45, [57, 60, 64]), (41, [57, 60, 65])]
RHY = [(0, 1), (1, 0.5), (1.5, 0.5), (2, 1), (3, 1)]
MELODY = [
    [76, 79, 81, 79, 76], [74, 79, 81, 79, 74], [72, 76, 81, 79, 76], [72, 77, 81, 79, 77],
    [79, 76, 79, 84, 79], [83, 81, 79, 74, 79], [81, 79, 76, 72, 76], [77, 76, 74, 72, 72],
]

bars = int(dur / BAR) + 1
for b in range(bars):
    t0 = b * BAR
    root, notes = CHORDS[b % 4]
    last = t0 + BAR > dur - 2.5
    # 撥弦琶音：八分音符
    arp = notes + [notes[1] + 12, notes[2], notes[1], notes[0] + 12, notes[2]]
    for k in range(8):
        add(t0 + k * BEAT / 2, pluck(arp[k % len(arp)]), 0.10)
    # 貝斯：第 1、3 拍
    for k in (0, 2):
        add(t0 + k * BEAT, bass(root, BEAT * 1.8), 0.28)
    # 鼓：大鼓 1、3 拍，拍手 2、4 拍，沙鈴每個反拍
    if b >= 1:
        for k in (0, 2):
            add(t0 + k * BEAT, kick(), 0.45)
        for k in (1, 3):
            add(t0 + k * BEAT, noise(0.12, 0.04), 0.07)
    for k in range(8):
        add(t0 + k * BEAT / 2, noise(0.04, 0.012), 0.025 if k % 2 else 0.012)
    # 主旋律：第 3 小節開始
    if b >= 2:
        mel = MELODY[(b - 2) % 8]
        for (beat, ln), m in zip(RHY, mel):
            if (b - 2) % 8 == 7 and beat == 3:
                ln = 2
            add(t0 + beat * BEAT, bell(m, ln * BEAT), 0.16)

mix = mix[: int(dur * SR)]
# 淡入淡出、正規化
fi, fo = int(0.3 * SR), int(2.5 * SR)
mix[:fi] *= np.linspace(0, 1, fi)
mix[-fo:] *= np.linspace(1, 0, fo) ** 1.5
mix = np.tanh(mix * 1.2)
mix *= 0.8 / max(1e-9, np.abs(mix).max())
pcm = (mix * 32767).astype('<i2')
stereo = np.repeat(pcm[:, None], 2, axis=1)
with wave.open(out, 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(stereo.tobytes())
print(f'已產生 {out}（{dur:.1f} 秒）')
