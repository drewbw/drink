import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const sampleRate = 44100;

function renderWav(path, seconds, synth) {
  const sampleCount = Math.ceil(seconds * sampleRate);
  const pcm = Buffer.alloc(sampleCount * 2);
  let randomState = 0x4452494e;
  const noise = () => {
    randomState = (1664525 * randomState + 1013904223) >>> 0;
    return (randomState / 0xffffffff) * 2 - 1;
  };

  for (let index = 0; index < sampleCount; index += 1) {
    const time = index / sampleRate;
    const edgeFade = Math.min(1, time / 0.006, (seconds - time) / 0.025);
    const sample = Math.tanh(synth(time, noise) * 1.35) * Math.max(0, edgeFade);
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 32767), index * 2);
  }

  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, Buffer.concat([header, pcm]));
}

const tone = (time, start, frequency, decay, phase = 0) => {
  const local = time - start;
  return local < 0 ? 0 : Math.sin(2 * Math.PI * frequency * local + phase) * Math.exp(-local * decay);
};

const output = resolve('assets/sounds');

renderWav(resolve(output, 'new_order.wav'), 1.08, (time, noise) => {
  const glass = 0.42 * tone(time, 0, 1046.5, 5.1)
    + 0.18 * tone(time, 0, 2093, 7.8, 0.35)
    + 0.09 * tone(time, 0, 3139.5, 10.5, 0.8);
  const lift = 0.34 * tone(time, 0.19, 1318.5, 4.8)
    + 0.13 * tone(time, 0.19, 2637, 8.3, 0.25);
  const sparkle = time < 0.055 ? noise() * 0.035 * Math.exp(-time * 58) : 0;
  return glass + lift + sparkle;
});

renderWav(resolve(output, 'order_delivered.wav'), 0.94, (time, noise) => {
  const first = 0.29 * tone(time, 0, 783.99, 7.2)
    + 0.08 * tone(time, 0, 1567.98, 10.5, 0.2);
  const second = 0.31 * tone(time, 0.135, 987.77, 6.4)
    + 0.08 * tone(time, 0.135, 1975.53, 10.1, 0.4);
  const resolve = 0.4 * tone(time, 0.285, 1174.66, 5.2)
    + 0.12 * tone(time, 0.285, 2349.32, 8.8, 0.3);
  const click = time < 0.035 ? noise() * 0.045 * Math.exp(-time * 85) : 0;
  return first + second + resolve + click;
});

renderWav(resolve(output, 'bell.wav'), 1.1, (time) =>
  .32 * tone(time, 0, 1318.51, 5.5) + .1 * tone(time, 0, 2637.02, 8.5)
  + .23 * tone(time, .16, 1760, 6) + .05 * tone(time, .16, 3520, 10));
renderWav(resolve(output, 'tap.wav'), .09, (time) => .16 * tone(time, 0, 880, 65) + .06 * tone(time, 0, 1760, 90));
renderWav(resolve(output, 'transition.wav'), .24, (time) => .12 * Math.sin(2 * Math.PI * (500 * time + 500 * time * time)) * Math.exp(-time * 19));
console.log('Generated notification bells, tap, and transition sounds.');
