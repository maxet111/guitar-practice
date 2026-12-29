'use strict';
// 音の高さを調べる。候補の高さごとに、その整数倍（倍音）の所にある音の強さを足し、一番強く重なる高さを選ぶ。
// 先に測った「周りの音」を差し引くので、アンプなしの小さな音でも雑音に引っ張られにくい。

const THIN = 8;            // 低い音しか使わないので、8個に1個だけ使って計算を軽くする
const SIZE = 16384;        // 周波数の細かさを決める長さ（足りない分は0で埋める）
const HARMONICS = 5;
const LOWEST = 70;
const HIGHEST = 350;
const ENOUGH = 16;         // 周りの音の何倍あれば弦の音とみなすか

function transform(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len *= 2) {
    const half = len / 2;
    for (let k = 0; k < half; k += 1) {
      const c = Math.cos(-2 * Math.PI * k / len);
      const s = Math.sin(-2 * Math.PI * k / len);
      for (let i = k; i < n; i += len) {
        const x = re[i + half] * c - im[i + half] * s;
        const y = re[i + half] * s + im[i + half] * c;
        re[i + half] = re[i] - x; im[i + half] = im[i] - y;
        re[i] += x; im[i] += y;
      }
    }
  }
}

// 高さごとの音の強さ
function spectrumOf(samples) {
  const count = Math.floor(samples.length / THIN);
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  for (let i = 0; i < count; i += 1) {
    re[i] = samples[i * THIN] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / count));
  }
  transform(re, im);
  return Float64Array.from({ length: SIZE / 2 }, (_, i) => re[i] * re[i] + im[i] * im[i]);
}

// 「周りの音」の平均。隣り合う高さともならして、たまたまの凹凸を消す
function averageOf(spectra) {
  const mean = spectra[0].map((_, i) => spectra.reduce((sum, s) => sum + s[i], 0) / spectra.length);
  return mean.map((_, i) => {
    const from = Math.max(0, i - 8);
    const part = mean.subarray(from, i + 9);
    return part.reduce((sum, value) => sum + value, 0) / part.length;
  });
}

// 戻り値は { hz, times }。times は周りの音の何倍か。弦の音が見つからなければ null
// last は直前に聞こえた高さ。音が消えていく時に、低い弦を倍音の高さと取り違えないために使う
function findPitch(spectrum, quiet, sampleRate, last = 0) {
  const width = sampleRate / THIN / SIZE;
  const at = (list, hz) => {
    const place = hz / width;
    const i = Math.floor(place);
    return list[i] + (list[i + 1] - list[i]) * (place - i);
  };
  const strength = (hz) => {
    let sum = 0;
    for (let n = 1; n <= HARMONICS; n += 1) sum += Math.max(0, at(spectrum, hz * n) - 2 * at(quiet, hz * n));
    return sum;
  };
  const step = 2 ** (3 / 1200);
  const list = [];
  for (let hz = LOWEST; hz < HIGHEST; hz *= step) list.push({ hz, power: strength(hz) });
  const top = Math.max(...list.map((one) => one.power));
  if (!top) return null;
  // 低い弦の倍音は高い弦と重なる。高い方から順に見て、間に別の倍音が鳴っていなければ、それが本当の高さ
  const rings = (hz) => hz > LOWEST * 0.9 && at(spectrum, hz) > ENOUGH * at(quiet, hz) && at(spectrum, hz) > top * 0.02;
  const between = (hz) => [1 / 2, 3 / 2, 5 / 2, 1 / 3, 2 / 3, 4 / 3, 5 / 3, 1 / 4, 3 / 4, 5 / 4].some((part) => rings(hz * part));
  let index = list.length - 1;
  for (; index > 0; index -= 1) {
    const { hz, power } = list[index];
    const peak = power >= list[index - 1].power && (index === list.length - 1 || power >= list[index + 1].power);
    if (peak && power > top * 0.5 && !between(hz)) break;
  }
  if (!index) index = list.findIndex((one) => one.power === top);
  const ratio = last ? list[index].hz / last : 0;
  if (ratio > 1.5 && Math.abs(1200 * Math.log2(ratio / Math.round(ratio))) < 20) {
    index = list.reduce((near, one, i) => (Math.abs(one.hz - last) < Math.abs(list[near].hz - last) ? i : near), 0);
  }
  let best = list[index];
  for (let shift = -3; shift <= 3; shift += 0.25) {
    const hz = list[index].hz * 2 ** (shift / 1200);
    const power = strength(hz);
    if (power > best.power) best = { hz, power };
  }
  let times = 0;
  for (let n = 1; n <= HARMONICS; n += 1) times = Math.max(times, at(spectrum, best.hz * n) / at(quiet, best.hz * n));
  return times >= ENOUGH ? { hz: best.hz, times } : null;
}
