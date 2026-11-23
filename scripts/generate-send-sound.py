"""
Natural "message sent" swoosh: an airy, iMessage-like quick swoop built only from filtered noise.

No oscillators at all. White noise (fixed seed, so it is reproducible) runs through a broad
band-pass (TPT state-variable filter, Q 1.1) whose centre glides up from 600 Hz to 3 kHz on an
eased log curve, blended with a little high-passed "air". A smooth asymmetric envelope (quick
raised-cosine rise, longer exponential-like tail, final raised-cosine fade that lands on exactly 0)
shapes it. A gentle tanh soft-clip tames noise crest peaks so loudness matches the old file, then it
is DC-blocked, top-rolled-off and normalised to a -6 dBFS peak. Mono, 44.1 kHz, 16-bit PCM WAV.

usage: python make_send_swoosh.py OUT.wav
"""
import sys
import wave
import numpy as np

FS = 44100
DUR = 0.26           # seconds
PEAK_DBFS = -6.0
F0, F1 = 600.0, 3000.0
SWEEP_END = 0.19     # the glide reaches 3 kHz here, then holds while the tail fades
Q = 1.1

n = int(FS * DUR)
t = np.arange(n) / FS
rng = np.random.default_rng(20261123)
noise = rng.standard_normal(n)

# Cutoff glide: eased (smoothstep) in log-frequency, so it sweeps evenly to the ear.
u = np.clip(t / SWEEP_END, 0.0, 1.0)
u = u * u * (3 - 2 * u)
fc = F0 * (F1 / F0) ** u

# Time-varying TPT state-variable filter (stable under modulation).
bp = np.empty(n)
hp = np.empty(n)
ic1 = ic2 = 0.0
k = 1.0 / Q
for i in range(n):
    g = np.tan(np.pi * fc[i] / FS)
    a1 = 1.0 / (1.0 + g * (g + k))
    a2 = g * a1
    a3 = g * a2
    x = noise[i]
    v3 = x - ic2
    v1 = a1 * ic1 + a2 * v3
    v2 = ic2 + a2 * ic1 + a3 * v3
    ic1 = 2 * v1 - ic1
    ic2 = 2 * v2 - ic2
    bp[i] = v1
    hp[i] = x - k * v1 - v2

# Mostly the moving band, a touch of high "air" that grows as it swoops away.
air_mix = 0.06 + 0.10 * u
sig = bp + air_mix * hp

# Gentle one-pole low-pass (~7.5 kHz) so the noise never hisses harshly.
a = np.exp(-2 * np.pi * 7500 / FS)
y = np.empty(n)
acc = 0.0
for i in range(n):
    acc = (1 - a) * sig[i] + a * acc
    y[i] = acc
sig = y

# Asymmetric envelope: 45 ms raised-cosine rise, smooth decaying tail, 50 ms raised-cosine fade to 0.
attack = 0.045
fade = 0.05
env = np.ones(n)
rise = t < attack
env[rise] = 0.5 - 0.5 * np.cos(np.pi * t[rise] / attack)
tail = t >= attack
env[tail] = np.exp(-((t[tail] - attack) / 0.11) ** 1.6)
fade_start = DUR - fade
f = t >= fade_start
env[f] *= 0.5 + 0.5 * np.cos(np.pi * (t[f] - fade_start) / fade)
sig = sig * env

# DC block, soft-clip crest peaks, normalise.
sig = sig - sig.mean() * env / env.mean()  # remove DC in proportion to the envelope (keeps ends at 0)
sig = sig / np.max(np.abs(sig))
sig = np.tanh(0.8 * sig) / np.tanh(0.8)
sig = sig * (10 ** (PEAK_DBFS / 20))
sig[0] = 0.0
sig[-1] = 0.0

pcm = np.round(sig * 32767).astype('<i2')
with wave.open(sys.argv[1], 'wb') as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(FS)
    w.writeframes(pcm.tobytes())

# Report: levels, end samples, and a tonality check (largest spectral peak over the local median).
active = sig[np.abs(sig) > 0.01]
spec = np.abs(np.fft.rfft(sig * np.hanning(n)))
med = np.convolve(spec, np.ones(101) / 101, mode='same')
ratio = np.max(spec[50:] / np.maximum(med[50:], 1e-12))
print(f'samples={n} dur={n / FS * 1000:.0f}ms peak={20 * np.log10(np.max(np.abs(sig))):.2f}dBFS '
      f'activeRMS={20 * np.log10(np.sqrt(np.mean(active ** 2))):.2f}dB '
      f'first={pcm[:3].tolist()} last={pcm[-3:].tolist()} maxStep={np.max(np.abs(np.diff(pcm.astype(int))))} '
      f'peakOverLocalMean={ratio:.1f}')
