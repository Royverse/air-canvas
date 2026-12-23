// Before and after, on the same made-up camera frames: node test/compare.js
import { writing, film } from './hands.js';
import { runBefore } from './before.js';
import { runNow, score } from './measure.js';

const cases = {
  'Clean camera': {},
  'Short dropouts': { drop: 0.06 },
  'Fingertips misread': { flicker: 0.08 },
  'Stray jumps': { spike: 0.03 },
  'Far from the camera': { palm: 0.1, noise: 0.002 },
  'Close to the camera': { palm: 0.34 },
  'All of it': { drop: 0.05, flicker: 0.05, spike: 0.02 },
};
const seeds = [1, 2, 3, 4, 5, 6];
const speeds = { slow: 0.3, brisk: 0.8 };
const pct = (v) => `${(v * 100).toFixed(2)}`.padStart(6);

console.log('Writing "Hair", 7 pen strokes. Lengths are % of the picture height; letters are 20% tall.\n');
console.log(`${'case'.padEnd(30)}| ${'pieces of ink'.padEnd(15)}| ${'error'.padEnd(15)}| ${'worst stray'.padEnd(15)}| ${'shake'.padEnd(15)}| letter missing`);
for (const [pace, speed] of Object.entries(speeds)) for (const [name, faults] of Object.entries(cases)) {
  const { frames, strokes } = writing('Hair', { speed, x: 0.15 });
  const mean = (run) => {
    const all = seeds.map((seed) => score(run(film(frames, { seed, ...faults })), strokes));
    return Object.fromEntries(['count', 'error', 'worst', 'shake', 'missed'].map((k) => [k, all.reduce((a, s) => a + s[k], 0) / all.length]));
  };
  const a = mean((f) => runBefore(f));
  const b = mean((f) => runNow(f).strokes);
  const both = (k, f = pct) => `${f(a[k])} -> ${f(b[k])}`.padEnd(15);
  console.log(`${`${name}, ${pace}`.padEnd(30)}| ${both('count', (v) => v.toFixed(1).padStart(4))}| ${both('error')}| ${both('worst')}| ${both('shake')}| ${both('missed')}`);
}
