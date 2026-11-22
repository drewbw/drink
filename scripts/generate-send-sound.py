"""Soft, airy "message sent" swoosh (iMessage-like), with a gentle tonal pop at the end.

The swoosh is white noise through a time-varying state-variable band-pass filter whose centre glides
upward (about 600 Hz -> 3.4 kHz, exponential), so it reads as air moving away from you. Two cascaded
band-pass stages keep it smooth and breathy rather than hissy. Its loudness follows a raised-sine swell
that peaks a little after the middle and tails off quickly.

Just as the swoosh peaks, a soft "pop" lands: a sine blip that glides up a few semitones (like a
bubble leaving), with a 2 ms attack and a ~28 ms exponential decay, a whisper of second harmonic and a
low-pass so it stays round and warm (no synth edge). Raised-cosine fades at both ends guarantee no
clicks, and the whole thing is normalised to -6 dBFS so it sits quietly under the UI.

Usage: python scripts/generate-send-sound.py assets/sounds/send.wav
"""
import sys
import wave
import numpy as np

SR = 44100
DUR = 0.34
rng = np.random.default_rng(20261122)
n = int(SR * DUR)
t = np.arange(n) / SR


def one_pole_lowpass(x, cutoff):
    a = np.exp(-2 * np.pi * cutoff / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i, v in enumerate(x):
        acc = (1 - a) * v + a * acc
        y[i] = acc
    return y


def svf_bandpass(x, centre, q):
    """Chamberlin/Simper state-variable band-pass with a per-sample centre frequency."""
    y = np.empty_like(x)
    ic1 = ic2 = 0.0
    k = 1.0 / q
    for i, v in enumerate(x):
        g = np.tan(np.pi * min(centre[i], SR * 0.45) / SR)
        a1 = 1.0 / (1.0 + g * (g + k))
        a2 = g * a1
        a3 = g * a2
        v3 = v - ic2
        v1 = a1 * ic1 + a2 * v3
        v2 = ic2 + a2 * ic1 + a3 * v3
        ic1 = 2 * v1 - ic1
        ic2 = 2 * v2 - ic2
        y[i] = v1 * k  # unity gain at the centre
    return y


# --- Swoosh -------------------------------------------------------------------------------------
SWOOSH_END = 0.27
u = np.clip(t / SWOOSH_END, 0, 1)
# Exponential upward glide, eased so it accelerates slightly toward the end.
centre = 600 * (3400 / 600) ** (u ** 1.25)
noise = rng.standard_normal(n)
air = svf_bandpass(svf_bandpass(noise, centre, 1.6), centre * 1.08, 2.2)
air = one_pole_lowpass(air, 7000.0)
# Swell: rises over ~150 ms, then falls away by ~270 ms (asymmetric raised sine).
peak_at = 0.16
rise = np.sin(0.5 * np.pi * np.clip(t / peak_at, 0, 1)) ** 2
fall = np.cos(0.5 * np.pi * np.clip((t - peak_at) / (SWOOSH_END - peak_at), 0, 1)) ** 2
swell = np.where(t < peak_at, rise, fall)
swoosh = air * swell
swoosh /= np.max(np.abs(swoosh))

# --- Pop ----------------------------------------------------------------------------------------
POP_AT = 0.175
tp = np.clip(t - POP_AT, 0, None)
on = t >= POP_AT
f_pop = 820 * (1 + 0.32 * (1 - np.exp(-tp / 0.018)))  # glides ~5 semitones up, fast
phase = 2 * np.pi * np.cumsum(np.where(on, f_pop, 0.0)) / SR
pop_env = np.where(on, (1 - np.exp(-tp / 0.0022)) * np.exp(-tp / 0.028), 0.0)
pop = pop_env * (np.sin(phase) + 0.12 * np.sin(2 * phase + 0.4))
pop = one_pole_lowpass(pop, 3200.0)
pop /= np.max(np.abs(pop))

sig = 0.82 * swoosh + 0.34 * pop

# --- Edges and level ----------------------------------------------------------------------------
fade_in = int(0.004 * SR)
sig[:fade_in] *= 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, fade_in))
fade_out = int(0.05 * SR)
sig[-fade_out:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fade_out))
sig -= np.mean(sig)  # no DC offset
sig[0] = sig[-1] = 0.0

target = 10 ** (-6 / 20)
sig *= target / np.max(np.abs(sig))
pcm = np.round(sig * 32767).astype(np.int16)

out_path = sys.argv[1]
with wave.open(out_path, 'wb') as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())

# --- Sanity check (read back from disk) ---------------------------------------------------------
with wave.open(out_path, 'rb') as w:
    frames = w.getnframes()
    data = np.frombuffer(w.readframes(frames), dtype=np.int16).astype(np.float64) / 32768
    print(f'rate={w.getframerate()} width={w.getsampwidth() * 8}bit channels={w.getnchannels()} duration={frames / w.getframerate():.3f}s')
peak = np.max(np.abs(data))
print(f'peak={20 * np.log10(peak):.2f} dBFS clipped_samples={int(np.sum(np.abs(data) >= 0.9999))}')
print(f'first/last samples: {data[0]:.5f} / {data[-1]:.5f}')
win = int(0.02 * SR)
for ms in range(0, int(DUR * 1000), 20):
    s = int(ms * SR / 1000)
    seg = data[s:s + win]
    rms = np.sqrt(np.mean(seg ** 2)) if seg.size else 0
    db = 20 * np.log10(max(rms, 1e-9))
    print(f'  t={ms:4d}ms rms={db:7.1f} dBFS ' + '#' * max(0, int((db + 60) / 2)))
spec = np.abs(np.fft.rfft(data * np.hanning(frames)))
freqs = np.fft.rfftfreq(frames, 1 / SR)
centroid = np.sum(freqs * spec ** 2) / np.sum(spec ** 2)
print(f'spectral centroid: {centroid:.0f} Hz')
print('energy above 6 kHz: %.1f%%' % (100 * np.sum(spec[freqs > 6000] ** 2) / np.sum(spec ** 2)))
