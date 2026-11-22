"""Modal synthesis of two wine glasses clinking (warm, short, not shrill).

Each glass is modelled by its first rim bending modes (n=2..5). For a thin
cylindrical shell f_n ~ n(n^2-1)/sqrt(n^2+1), giving partial ratios of about
1 : 2.7 : 5.3 : 8.7. Real glasses are never perfectly round, so every mode is
split into a slightly detuned pair, which produces the slow natural shimmer.
Upper modes decay much faster than the fundamental, the contact itself is a
very short filtered noise tick, and a few early reflections add a sense of room.
"""
import sys
import wave
import numpy as np

SR = 44100
DUR = 0.85
rng = np.random.default_rng(20261122)
t = np.arange(int(SR * DUR)) / SR


def one_pole_lowpass(x, cutoff):
    a = np.exp(-2 * np.pi * cutoff / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i, v in enumerate(x):
        acc = (1 - a) * v + a * acc
        y[i] = acc
    return y


def glass(f0, gain, decay_scale):
    ratios = [1.0, 2.71, 5.33, 8.69]
    amps = [1.0, 0.30, 0.10, 0.035]
    taus = [0.30, 0.10, 0.045, 0.022]
    out = np.zeros_like(t)
    for r, a, tau in zip(ratios, amps, taus):
        f = f0 * r * (1 + rng.uniform(-0.004, 0.004))
        split = rng.uniform(1.2, 3.2)  # Hz between the degenerate mode pair
        for df, w in ((-split / 2, 0.82), (split / 2, 0.18)):
            phase = rng.uniform(0, 2 * np.pi)
            out += a * w * np.exp(-t / (tau * decay_scale)) * np.sin(2 * np.pi * (f + df) * t + phase)
    return gain * out


# Two glasses a major third apart (C6 and E6): bright enough to read as glass,
# low enough to stay warm.
sig = glass(1046.5, 1.0, 1.0) + glass(1318.5, 0.55, 0.85)

# Contact tick: a 2-3 ms burst of band-limited noise.
noise = rng.standard_normal(t.size) * np.exp(-t / 0.0022)
noise = np.diff(noise, prepend=0.0)              # remove rumble
noise = one_pole_lowpass(noise, 6500.0)          # keep it soft, not a hiss
sig += 0.09 * noise / np.max(np.abs(noise))

# Gentle attack (1.5 ms raised cosine) so there is no click.
attack = int(0.0015 * SR)
sig[:attack] *= 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, attack))

# Tame anything shrill.
sig = one_pole_lowpass(sig, 8500.0)

# Small-room early reflections, each darker than the direct sound.
dry = sig.copy()
for ms, g, lp in ((9, 0.10, 6000), (15, 0.07, 5000), (23, 0.05, 4200), (34, 0.03, 3500), (47, 0.02, 3000)):
    d = int(ms * SR / 1000)
    sig[d:] += g * one_pole_lowpass(dry, lp)[:-d]

# Smooth fade over the last 150 ms so the file ends at true silence.
fade = int(0.15 * SR)
sig[-fade:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fade))

# Normalise to -3 dBFS.
target = 10 ** (-3 / 20)
sig *= target / np.max(np.abs(sig))
pcm = np.round(sig * 32767).astype(np.int16)

out_path = sys.argv[1]
with wave.open(out_path, 'wb') as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())

# Sanity check (read back from disk).
with wave.open(out_path, 'rb') as w:
    n = w.getnframes()
    data = np.frombuffer(w.readframes(n), dtype=np.int16).astype(np.float64) / 32768
    print(f'rate={w.getframerate()} width={w.getsampwidth() * 8}bit channels={w.getnchannels()} duration={n / w.getframerate():.3f}s')
peak = np.max(np.abs(data))
print(f'peak={20 * np.log10(peak):.2f} dBFS clipped_samples={int(np.sum(np.abs(data) >= 0.9999))}')
win = int(0.02 * SR)
for ms in (0, 2, 10, 50, 100, 200, 300, 400, 500, 600, 700, 800, 840):
    s = int(ms * SR / 1000)
    seg = data[s:s + win] if s + win <= n else data[s:]
    rms = np.sqrt(np.mean(seg ** 2)) if seg.size else 0
    print(f'  t={ms:4d}ms rms={20 * np.log10(max(rms, 1e-9)):7.1f} dBFS')
spec = np.abs(np.fft.rfft(data * np.hanning(n)))
freqs = np.fft.rfftfreq(n, 1 / SR)
top = sorted(np.argsort(spec)[-6:])
print('strongest bins (Hz):', [round(freqs[i]) for i in top])
print('energy above 6 kHz: %.1f%%' % (100 * np.sum(spec[freqs > 6000] ** 2) / np.sum(spec ** 2)))
