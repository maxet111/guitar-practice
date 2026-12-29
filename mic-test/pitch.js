'use strict';
// 音の高さを調べる（YIN という方法）。波形を少しずつずらして、元と最もよく重なる幅を1周期とみなす。
// 戻り値は { hz, clear }。clear は 0〜1 で、1 に近いほどはっきりした音。見つからなければ null
function findPitch(samples, sampleRate, lowest = 60, highest = 400) {
  const maxLag = Math.min(Math.floor(sampleRate / lowest), Math.floor(samples.length / 2));
  const minLag = Math.floor(sampleRate / highest);
  const width = samples.length - maxLag;
  const score = new Float32Array(maxLag + 1);
  score[0] = 1;
  let total = 0;
  for (let lag = 1; lag <= maxLag; lag += 1) {
    let sum = 0;
    for (let i = 0; i < width; i += 1) {
      const gap = samples[i] - samples[i + lag];
      sum += gap * gap;
    }
    total += sum;
    score[lag] = total ? sum * lag / total : 1;
  }
  for (let lag = minLag; lag < maxLag; lag += 1) {
    if (score[lag] > 0.15) continue;
    // 雑音の小さな凹みで止まらないよう、しきい値を下回っている間の一番深い所を選ぶ
    let best = lag;
    for (; lag < maxLag && score[lag] <= 0.15; lag += 1) if (score[lag] < score[best]) best = lag;
    if (best === maxLag - 1) return null;
    const [a, b, c] = [score[best - 1], score[best], score[best + 1]];
    const bend = a - 2 * b + c;
    const exact = best + (bend ? (a - c) / 2 / bend : 0);
    return { hz: sampleRate / exact, clear: 1 - b };
  }
  return null;
}
