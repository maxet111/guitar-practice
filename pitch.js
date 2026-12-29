'use strict';
// 音の高さを調べる。聞こえる山（強く鳴っている高さ）を拾い、その並びを一番よく説明する弦の高さを選ぶ。
// 先に測った「周りの音」より十分強い山だけを使うので、アンプなしの小さな音でも雑音に引っ張られにくい。

const SIZE = 16384;        // 周波数の細かさを決める長さ（足りない分は0で埋める）
const HARMONICS = 12;      // 弦の高さの何倍までを倍音とみなすか
const LOWEST = 65;
const HIGHEST = 370;
const TOP = 1400;          // これより高い音は見ない
const PLAIN = 500;         // これより高い音は軽く扱う。低い弦の高い倍音は、別の弦の倍音と紛れる
const NEAR = 30;           // 倍音とみなすずれの幅（セント）
const ENOUGH = 16;         // 周りの音の何倍あれば弦の音とみなすか
const ALONE = 40;          // 倍音が1つしか聞こえない時は、ここまで強くなければ物音とみなす
const FAINT = 7;           // 鳴っている弦が消えていく間は、ここまで弱くても追う
const START_FRAMES = 3;    // 鳴り始めは、続けてこの回数聞こえたら弦とみなす
const MOVE_FRAMES = 6;     // 鳴っている間に別の高さへ移るのに要る回数
const PAST_FRAMES = 20;    // 急に強くなったかを、この回数前まで（約1.2秒）と比べる
const LINGER_MS = 6000;    // 弦の音が消えた後、残った響きを疑う時間
const RECENT_FRAMES = 8;   // 直前のこの回数は、弾いた音がたまる途中なので比べない
const SETTLE_MS = 800;     // 弾いた音がたまりきるまで
const RISE = 3;            // 弾いたとみなす強まり方（倍）
const QUIET_FRAMES = 25;   // 周りの音を1回測るのに使う回数

const cents = (hz, base) => 1200 * Math.log2(hz / base);

// 低い音しか使わないので、何個かに1個だけ使って計算を軽くする
const thinOf = (sampleRate) => Math.max(1, Math.round(sampleRate / 6000));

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
function spectrumOf(samples, sampleRate) {
  const thin = thinOf(sampleRate);
  const count = Math.floor(samples.length / thin);
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  for (let i = 0; i < count; i += 1) {
    re[i] = samples[i * thin] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / count));
  }
  transform(re, im);
  return Float64Array.from({ length: SIZE / 2 }, (_, i) => re[i] * re[i] + im[i] * im[i]);
}

// 「周りの音」の平均。測る時間が短く、高さごとの値はたまたま小さく出ることがある。
// 近くの高さともならし、狭い幅と広い幅の大きい方を採って、小さく見積もるのを防ぐ
function averageOf(spectra) {
  const sums = new Float64Array(spectra[0].length + 1); // 端からの合計
  for (let i = 0; i < spectra[0].length; i += 1) {
    sums[i + 1] = sums[i] + spectra.reduce((sum, one) => sum + one[i], 0) / spectra.length;
  }
  const around = (i, reach) => {
    const from = Math.max(0, i - reach);
    const to = Math.min(sums.length - 1, i + reach + 1);
    return (sums[to] - sums[from]) / (to - from);
  };
  return spectra[0].map((_, i) => Math.max(around(i, 8), around(i, 40)));
}

// 「周りの音」を覚える。始めに物音が混じっても、後で静かになった高さから順に下げていく
function makeQuiet() {
  let spectra = [];
  const memory = {
    level: null, // 測り終わるまで null
    learn(spectrum) {
      spectra.push(spectrum);
      if (spectra.length < QUIET_FRAMES) return;
      const latest = averageOf(spectra);
      spectra = [];
      memory.level = memory.level ? memory.level.map((value, i) => (latest[i] < value * 0.3 ? latest[i] : value)) : latest;
    },
  };
  return memory;
}

// 周りの音より強い山を、強い順に拾う。山の頂は、隣との差から細かく求める
// 直前に聞こえた弦（last）の倍音の所だけは、消えかけの弱い山も拾う
function peaksOf(spectrum, quiet, width, last) {
  const peaks = [];
  const end = Math.min(spectrum.length - 1, Math.floor(TOP / width));
  for (let i = Math.floor(LOWEST / width); i < end; i += 1) {
    if (spectrum[i] <= spectrum[i - 1] || spectrum[i] < spectrum[i + 1] || spectrum[i] < FAINT * quiet[i]) continue;
    const [a, b, c] = [spectrum[i - 1], spectrum[i], spectrum[i + 1]].map((value) => Math.log(value + 1e-30));
    const hz = (i + (a - c) / (2 * (a - 2 * b + c) || 1)) * width;
    if (spectrum[i] < ENOUGH * quiet[i]) {
      const n = last ? Math.round(hz / last) : 0;
      if (n < 1 || n > 4 || Math.abs(cents(hz, last * n)) > 15) continue;
    }
    peaks.push({ hz, size: Math.sqrt(spectrum[i]) * Math.min(1, (PLAIN / hz) ** 2), times: spectrum[i] / quiet[i] });
  }
  // 弱い山が1つだけなら、たまたまの雑音かもしれない
  if (peaks.length < 2 && !peaks.some((peak) => peak.times >= ENOUGH)) return [];
  peaks.sort((a, b) => b.size - a.size);
  return peaks.filter((peak) => peak.size > peaks[0].size * 0.05).slice(0, 12);
}

// 戻り値は { hz, times }。times は周りの音の何倍か。弦の音が見つからなければ null
// last は直前に聞こえた高さ。音が消えていく時に、響き残った別の弦へ移りにくくするために使う
function findPitch(spectrum, quiet, sampleRate, last = 0) {
  const peaks = peaksOf(spectrum, quiet, sampleRate / thinOf(sampleRate) / SIZE, last);
  if (!peaks.length) return null;
  const total = peaks.reduce((sum, peak) => sum + peak.size, 0);
  let best = null;
  const tried = [];
  for (const peak of peaks) {
    for (let part = 1; part <= HARMONICS; part += 1) {
      const base = peak.hz / part;
      if (base < LOWEST || base > HIGHEST || tried.some((hz) => Math.abs(cents(base, hz)) < 3)) continue;
      tried.push(base);
      const match = [];
      for (let n = 1; n <= HARMONICS; n += 1) {
        const near = peaks.filter((one) => Math.abs(cents(one.hz, base * n)) < NEAR)
          .reduce((a, b) => (!a || b.size > a.size ? b : a), null);
        if (near) match.push({ n, ...near });
      }
      const found = match.reduce((sum, one) => sum + one.size, 0) / total;
      // 途中の倍音が抜けている高さは、本当の高さの何分の1かを拾っている疑いが強い
      const missing = match[match.length - 1].n - match.length;
      let score = found - missing * 0.12;
      if (last && Math.abs(cents(base, last)) < 60) score += 0.3;
      if (!best || score > best.score) best = { score, match };
    }
  }
  const times = Math.max(...best.match.map((one) => one.times));
  const same = last && Math.abs(cents(best.match[0].hz / best.match[0].n, last)) < 60;
  if (best.match.length < 2 && times < ALONE && !same) return null;
  // 低い倍音ほど弦の高さに忠実（高い倍音は、弦の硬さで少し高くずれる）
  // 響き残った別の弦と重なった倍音が1つあっても引っ張られないよう、平均ではなく、強さで重みを付けた真ん中の値を採る
  const low = best.match.filter((one, i) => one.n <= 4 || i === 0).sort((x, y) => x.hz / x.n - y.hz / y.n);
  const half = low.reduce((sum, one) => sum + one.size, 0) / 2;
  let sum = 0;
  const center = low.find((one) => { sum += one.size; return sum >= half; });
  return { hz: center.hz / center.n, times };
}

// 続けて聞く時に使う。一瞬だけ別の高さに聞こえても飛ばず、しばらく続いた時だけ移る。
// 弾いていないのに残っている響き（ほかの弦や、ギターの部品）には移らない。弾いた音は急に強くなるので、それで見分ける
function makeFollower() {
  let held = null;  // 今追っている高さ { hz, time, since }
  let others = [];  // 追っている高さから外れて、続けて聞こえた高さ { hz, plucked }
  let past = [];    // 少し前までの音の強さ
  return (spectrum, quiet, sampleRate, time) => {
    const width = sampleRate / thinOf(sampleRate) / SIZE;
    const strength = (list, hz) => {
      let sum = 0;
      for (let n = 1; n <= 4; n += 1) {
        const reach = 2 ** (NEAR / 1200);
        const to = Math.min(list.length - 1, Math.ceil(hz * n * reach / width));
        let top = 0;
        for (let i = Math.floor(hz * n / reach / width); i <= to; i += 1) top = Math.max(top, list[i]);
        sum += top;
      }
      return sum;
    };
    // 弾いた時に一緒に鳴り出した響きも、少し後には強まらなくなる。直前の強さと比べれば、新しく弾いた音と分けられる
    const earlier = past.slice(0, -RECENT_FRAMES);
    const plucked = (hz) => strength(spectrum, hz) > RISE * Math.max(0, ...earlier.map((list) => strength(list, hz)));
    const before = past[past.length - MOVE_FRAMES * 2];
    past = [...past, spectrum].slice(-PAST_FRAMES);

    const last = held && time - held.time < 600 ? held.hz : 0;
    let heard = findPitch(spectrum, quiet, sampleRate, last);
    // 前の弦が鳴り続けていても次の弦に気づけるよう、新しく強くなった音だけでも調べる
    if (last && before && time - held.since > SETTLE_MS) {
      const added = findPitch(spectrum.map((value, i) => Math.max(0, value - before[i] * RISE)), quiet, sampleRate);
      if (added && Math.abs(cents(added.hz, last)) > 60 && plucked(added.hz)) heard = added;
    }
    if (!heard) {
      others = [];
      return null;
    }
    const near = (hz) => Math.abs(cents(heard.hz, hz)) < 60;
    if (!last || !near(last)) {
      if (!others.length || !near(others[others.length - 1].hz)) others = [];
      others.push({ hz: heard.hz, plucked: plucked(heard.hz) });
      if (others.length < (last ? MOVE_FRAMES : START_FRAMES)) return null;
      const fresh = !held || time - held.time > LINGER_MS;
      if (!fresh && !near(held.hz) && !others.some((one) => one.plucked)) return null;
    }
    const since = held && near(held.hz) ? held.since : time;
    others = [];
    held = { hz: heard.hz, time, since };
    return heard;
  };
}

// マイクを使い始める。ボタンを押した時に呼ばないと、iPhone で動かない
async function openEar() {
  // 「再生だけ」の設定のままだと、マイクを使えない
  if (navigator.audioSession) navigator.audioSession.type = 'auto';
  const context = new (window.AudioContext || window.webkitAudioContext)();
  context.resume();
  const release = () => {
    context.close();
    // iPhone では、使った後の音が小さいままになった（2026-12-29 相棒の実機）。「再生だけ」の設定に戻す
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
  };
  let stream;
  try {
    // 声向けの加工は、弦の音を消したり揺らしたりするので切る
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (error) {
    release();
    throw error;
  }
  const { sampleRate } = context;
  const analyser = context.createAnalyser();
  // 約0.7秒分をまとめて聞く。短いと、低い弦の倍音と、響き残った別の弦を分けられない
  analyser.fftSize = Math.min(32768, 2 ** Math.round(Math.log2(sampleRate * 0.7)));
  // 弦の高さを決める低い音だけを通し、雑音を減らす
  const low = new BiquadFilterNode(context, { type: 'lowpass', frequency: 1000 });
  const lower = new BiquadFilterNode(context, { type: 'lowpass', frequency: 1500 });
  const high = new BiquadFilterNode(context, { type: 'highpass', frequency: 50 });
  context.createMediaStreamSource(stream).connect(high).connect(low).connect(lower).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  return {
    sampleRate,
    track: stream.getAudioTracks()[0],
    hear() {
      analyser.getFloatTimeDomainData(samples);
      return samples;
    },
    close() {
      stream.getTracks().forEach((track) => track.stop());
      release();
    },
  };
}
