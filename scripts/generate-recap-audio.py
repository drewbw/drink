"""The drink2 recap's soundtrack and sound effects, synthesised from scratch (no samples, nothing borrowed).

  python3 scripts/generate-recap-audio.py assets/recap   (needs numpy)

Music: an original eight-bar loop at 104 BPM in A minor (Am - F - C - G), built to loop seamlessly: four-on-the-floor
kick, claps on two and four, offbeat hats, a sidechained bass, a warm detuned pad and a plucked arpeggio with a
dotted-eighth echo. Effects: an opening riser, a slide whoosh, a counter tick, a landing hit and a reveal shimmer.
"""
import os
import sys
import wave

import numpy as np

SR = 44100
rng = np.random.default_rng(2026)
OUT = sys.argv[1] if len(sys.argv) > 1 else 'assets/recap'
os.makedirs(OUT, exist_ok=True)


def write_wav(path, stereo):
    stereo = np.clip(stereo, -1, 1)
    data = (stereo * 32767).astype('<i2')
    with wave.open(path, 'wb') as f:
        f.setnchannels(data.shape[1] if data.ndim == 2 else 1)
        f.setsampwidth(2)
        f.setframerate(SR)
        f.writeframes(data.tobytes())


def lowpass(x, cutoff):
    """One-pole low pass; `cutoff` may be a per-sample array for sweeps."""
    cutoff = np.broadcast_to(np.asarray(cutoff, dtype=float), x.shape)
    a = np.exp(-2 * np.pi * cutoff / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i in range(len(x)):
        acc = (1 - a[i]) * x[i] + a[i] * acc
        y[i] = acc
    return y


def highpass(x, cutoff):
    return x - lowpass(x, cutoff)


def saw(freq, n, phase=0.0):
    t = np.arange(n) / SR
    p = (freq * t + phase) % 1.0
    # A gently band-limited saw: smooth the wrap with a tiny polynomial (polyBLEP).
    dt = freq / SR
    y = 2 * p - 1
    m = p < dt
    y[m] -= (p[m] / dt) ** 2 - 2 * (p[m] / dt) + 1  # noqa
    m = p > 1 - dt
    y[m] += ((p[m] - 1) / dt) ** 2 + 2 * ((p[m] - 1) / dt) + 1
    return y


def env(n, attack, release, curve=4.0):
    t = np.arange(n) / SR
    a = np.clip(t / max(attack, 1e-4), 0, 1)
    r = np.exp(-curve * t / max(release, 1e-4))
    return a * r


def note(name):
    names = {'C': -9, 'C#': -8, 'D': -7, 'D#': -6, 'E': -5, 'F': -4, 'F#': -3, 'G': -2, 'G#': -1, 'A': 0, 'A#': 1, 'B': 2}
    octave = int(name[-1])
    return 440.0 * 2 ** ((names[name[:-1]] + (octave - 4) * 12) / 12)


# ---------- Music ----------
BPM = 104
BEAT = 60 / BPM
BAR = 4 * BEAT
BARS = 8
N = int(round(BAR * BARS * SR))
mixL = np.zeros(N)
mixR = np.zeros(N)
CHORDS = [  # one chord per bar, twice through: Am F C G
    ('A2', ['A3', 'C4', 'E4', 'A4']), ('F2', ['F3', 'A3', 'C4', 'F4']),
    ('C3', ['C4', 'E4', 'G4', 'C5']), ('G2', ['G3', 'B3', 'D4', 'G4']),
] * 2


def place(buf, sig, at, gain=1.0):
    i = int(round(at * SR)) % N
    end = i + len(sig)
    if end <= N:
        buf[i:end] += sig * gain
    else:  # wrap, so the loop's tail rings into its own start
        buf[i:] += sig[:N - i] * gain
        buf[:end - N] += sig[N - i:] * gain


def kick():
    n = int(.42 * SR)
    t = np.arange(n) / SR
    f = 46 + 110 * np.exp(-t / .045)
    ph = 2 * np.pi * np.cumsum(f) / SR
    body = np.sin(ph) * np.exp(-t / .16)
    click = lowpass(rng.standard_normal(n), 3000) * np.exp(-t / .004) * .25
    return np.tanh((body + click) * 1.6) * .9


def clap():
    n = int(.3 * SR)
    t = np.arange(n) / SR
    noise = highpass(lowpass(rng.standard_normal(n), 5200), 900)
    bursts = sum(np.exp(-np.clip(t - d, 0, None) / .006) * (t >= d) for d in (0, .011, .022))
    tail = np.exp(-t / .07)
    return noise * (bursts * .5 + tail * .5) * .55


def hat(open_=False):
    n = int((.16 if open_ else .05) * SR)
    t = np.arange(n) / SR
    noise = highpass(rng.standard_normal(n), 7000)
    return noise * np.exp(-t / (.05 if open_ else .012)) * .22


K, CL, H, HO = kick(), clap(), hat(), hat(True)
# The sidechain: everything melodic ducks under each kick, the "pump".
pump = np.ones(N)
for b in range(BARS * 4):
    i = int(round(b * BEAT * SR))
    n = int(.32 * SR)
    t = np.arange(n) / SR
    duck = 1 - .72 * np.exp(-t / .11)
    end = min(N, i + n)
    pump[i:end] = np.minimum(pump[i:end], duck[:end - i])

drums = np.zeros(N)
for bar in range(BARS):
    for beat in range(4):
        at = bar * BAR + beat * BEAT
        place(drums, K, at)
        if beat in (1, 3):
            place(drums, CL, at)
        place(drums, H, at + BEAT / 2)  # offbeat hats
        if beat == 3 and bar % 2 == 1:
            place(drums, HO, at + BEAT * .75, .8)
    # A small fill into every fourth bar.
    if bar % 4 == 3:
        for k in range(4):
            place(drums, H, bar * BAR + 3 * BEAT + k * BEAT / 4, .6)

bass = np.zeros(N)
pad_l = np.zeros(N)
pad_r = np.zeros(N)
pluck = np.zeros(N)
for bar, (root, chord) in enumerate(CHORDS):
    start = bar * BAR
    # Bass: an eighth-note pulse on the root, octave jump on the last eighth.
    for k in range(8):
        f = note(root) * (2 if k == 7 else 1)
        n = int(BEAT / 2 * SR)
        sig = lowpass(saw(f, n) + .5 * saw(f * 1.005, n), 520) * env(n, .004, .22, 3) * .55
        place(bass, sig, start + k * BEAT / 2)
    # Pad: the whole chord, detuned saws, swelling in, a slow filter breath across the bar.
    n = int(BAR * SR)
    t = np.arange(n) / SR
    swell = np.clip(t / .35, 0, 1) * np.clip((BAR - t) / .25, 0, 1)
    cutoff = 900 + 700 * np.sin(np.pi * t / BAR)
    for j, nm in enumerate(chord):
        f = note(nm)
        left = saw(f * .997, n, rng.random()) + saw(f * 1.004, n, rng.random())
        right = saw(f * 1.003, n, rng.random()) + saw(f * .996, n, rng.random())
        place(pad_l, lowpass(left, cutoff) * swell * .09, start)
        place(pad_r, lowpass(right, cutoff) * swell * .09, start)
    # Arpeggio: sixteenths up and down the chord, an octave up, short and bright.
    order = [0, 1, 2, 3, 2, 1, 2, 3]
    for k in range(16):
        f = note(chord[order[k % 8]]) * 2
        n = int(.22 * SR)
        tt = np.arange(n) / SR
        tone = (np.sin(2 * np.pi * f * tt) + .35 * np.sin(2 * np.pi * 2 * f * tt) + .12 * np.sin(2 * np.pi * 3 * f * tt))
        sig = tone * env(n, .002, .09, 2.2) * (.16 if k % 4 == 0 else .11)
        place(pluck, sig, start + k * BEAT / 4)

# A dotted-eighth echo on the arpeggio, panned across.
delay = int(round(BEAT * .75 * SR))
echo_l = np.roll(pluck, delay) * .38
echo_r = np.roll(pluck, delay * 2) * .22

L = drums * .9 + bass * pump + pad_l * pump + pluck * .9 + echo_l
R = drums * .9 + bass * pump + pad_r * pump + pluck * .7 + echo_r
# Gentle glue: a soft clip and a touch of overall low pass, then normalise to -1 dBFS.
L, R = np.tanh(L * 1.25), np.tanh(R * 1.25)
peak = max(np.abs(L).max(), np.abs(R).max())
L, R = L / peak * .89, R / peak * .89
# WAV, not AAC: an AAC file carries a sliver of encoder silence that can click at the loop point on Android.
write_wav(os.path.join(OUT, 'music.wav'), np.stack([L, R], axis=1))

# ---------- Effects ----------
def mono(x, peak=.9):
    return (x / max(np.abs(x).max(), 1e-9) * peak)[:, None]


def riser():
    n = int(1.8 * SR)
    t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    sweep = lowpass(noise, 200 + 7000 * (t / t[-1]) ** 2.2) * (t / t[-1]) ** 1.6
    tone = np.sin(2 * np.pi * np.cumsum(110 + 330 * (t / t[-1]) ** 2) / SR) * (t / t[-1]) ** 2 * .35
    return mono(sweep + tone, .8)


def whoosh():
    n = int(.55 * SR)
    t = np.arange(n) / SR
    shape = np.sin(np.pi * np.clip(t / .55, 0, 1)) ** 1.5
    cutoff = 600 + 4200 * np.sin(np.pi * t / .55)
    return mono(highpass(lowpass(rng.standard_normal(n), cutoff), 250) * shape, .7)


def tick():
    n = int(.03 * SR)
    t = np.arange(n) / SR
    return mono(np.sin(2 * np.pi * 2400 * t) * np.exp(-t / .006) + highpass(rng.standard_normal(n), 4000) * np.exp(-t / .002) * .3, .6)


def impact():
    n = int(1.6 * SR)
    t = np.arange(n) / SR
    f = 38 + 70 * np.exp(-t / .08)
    sub = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / .5)
    crack = lowpass(rng.standard_normal(n), 2500) * np.exp(-t / .03) * .6
    air = highpass(rng.standard_normal(n), 3000) * np.exp(-t / .35) * .12
    return mono(np.tanh((sub + crack + air) * 1.4), .95)


def shimmer():
    n = int(2.2 * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for k, nm in enumerate(['A5', 'C6', 'E6', 'A6', 'C7']):
        f = note(nm)
        start = int(k * .07 * SR)
        tt = t[:n - start]
        out[start:] += (np.sin(2 * np.pi * f * tt) + .3 * np.sin(2 * np.pi * 2.01 * f * tt)) * np.exp(-tt / .6) * .5
    return mono(out, .7)


for name, sig in [('riser', riser()), ('whoosh', whoosh()), ('tick', tick()), ('impact', impact()), ('shimmer', shimmer())]:
    write_wav(os.path.join(OUT, f'{name}.wav'), sig)
print('written to', OUT)
