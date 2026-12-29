'use strict';
const $ = (id) => document.getElementById(id);
const VIDEO = '0HlRy9hYLHY';
const VIDEO_START = 125;
// 6弦から1弦（レギュラー、基準440Hz）
const STRINGS = [[6, 82.407], [5, 110], [4, 146.832], [3, 195.998], [2, 246.942], [1, 329.628]]
  .map(([number, hz]) => ({ number, hz, result: null }));
const QUIET_MS = 1500;    // 始めに周りの音の大きさを測る時間
const SKIP_MS = 300;      // 弾いた瞬間は高さが安定しないので使わない
const MEASURE_MS = 4000;  // 弾いてから測る時間
const FRAME_MS = 60;
const LOUDER_DB = 6;      // 周りの音よりこれだけ大きければ弾いたとみなす

const cents = (hz, base) => 1200 * Math.log2(hz / base);
const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const signed = (value) => (value > 0 ? '+' : '') + value.toFixed(1);

// ---- 動画とカウント音（今のアプリと同じ鳴らし方） ----

let player = null;
let audio = null;

window.onYouTubeIframeAPIReady = () => {
  player = new YT.Player('player', {
    videoId: VIDEO,
    playerVars: { playsinline: 1, rel: 0, start: VIDEO_START, origin: location.origin },
    events: { onReady: () => document.querySelectorAll('.playVideo').forEach((b) => { b.disabled = false; }) },
  });
};

document.querySelectorAll('.playVideo').forEach((button) => button.addEventListener('click', () => {
  if (player.getPlayerState() === YT.PlayerState.PLAYING) {
    player.pauseVideo();
  } else {
    player.seekTo(VIDEO_START, true);
    player.playVideo();
  }
}));

document.querySelectorAll('.playCount').forEach((button) => button.addEventListener('click', () => {
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  if (audio.state !== 'running') audio.resume();
  for (let i = 0; i < 4; i += 1) {
    const at = audio.currentTime + 0.15 + i * 0.5;
    const click = audio.createOscillator();
    const volume = audio.createGain();
    click.frequency.value = i === 0 ? 1568 : 1046;
    volume.gain.setValueAtTime(0.5, at);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.06);
    click.connect(volume).connect(audio.destination);
    click.start(at);
    click.stop(at + 0.07);
  }
}));

// ---- マイク ----

const info = { mic: '未実施', video: '未回答', count: '未回答', fix: '' };
let mic = null;      // { stream, context, analyser, samples, timer, startedAt, levels, quiet }
let target = null;   // 測っている弦
let take = null;     // 弾き始めてからの記録 { startedAt, frames, peak }
let recent = [];     // 針をなめらかにするための直近の値

$('micOn').addEventListener('click', async () => {
  $('micOn').disabled = true;
  if (player && player.pauseVideo) player.pauseVideo();
  // 「再生だけ」の設定のままだと、マイクを使えない
  if (navigator.audioSession) navigator.audioSession.type = 'auto';
  // 音の処理は、ボタンを押した時に用意しないと iPhone で動かない
  const context = new (window.AudioContext || window.webkitAudioContext)();
  context.resume();
  try {
    // 声向けの加工は、弦の音を消したり揺らしたりするので切る
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    const analyser = context.createAnalyser();
    analyser.fftSize = 8192;
    // 弦の高さを決める低い音だけを通し、雑音を減らす
    const low = new BiquadFilterNode(context, { type: 'lowpass', frequency: 1000 });
    const high = new BiquadFilterNode(context, { type: 'highpass', frequency: 50 });
    context.createMediaStreamSource(stream).connect(high).connect(low).connect(analyser);
    mic = { stream, context, analyser, samples: new Float32Array(analyser.fftSize), startedAt: performance.now(), levels: [], quiet: null };
    mic.timer = setInterval(listen, FRAME_MS);
    info.mic = '使えた（' + context.sampleRate + 'Hz）';
    $('live').hidden = false;
    $('micOn').hidden = true;
    aim(STRINGS.find((string) => !string.result) || STRINGS[0]);
  } catch (error) {
    context.close();
    info.mic = '使えない（' + error.name + '）';
    $('micOn').disabled = false;
  }
  show();
});

$('micOff').addEventListener('click', () => {
  clearInterval(mic.timer);
  mic.stream.getTracks().forEach((track) => track.stop());
  mic.context.close();
  mic = null;
  take = null;
  $('live').hidden = true;
  $('micOn').hidden = false;
  $('micOn').disabled = false;
  $('micOn').textContent = 'もう一度マイクを使う';
  $('after').hidden = false;
  $('afterWait').hidden = true;
});

$('miss').addEventListener('click', () => {
  if (!target) return;
  target.result = { missed: true };
  next();
});

function aim(string) {
  target = string;
  take = null;
  show();
}

function next() {
  aim(STRINGS.find((string) => !string.result) || null);
}

function listen() {
  mic.analyser.getFloatTimeDomainData(mic.samples);
  const now = performance.now();
  const power = mic.samples.reduce((sum, value) => sum + value * value, 0) / mic.samples.length;
  const level = 10 * Math.log10(power + 1e-12);

  if (mic.quiet === null) {
    $('task').textContent = '周りの音を測っている。弾かずに待つ';
    // 立ち上がりの無音は、周りの音の大きさに入れない
    if (now - mic.startedAt > 500) mic.levels.push(level);
    if (now - mic.startedAt < QUIET_MS) return;
    mic.quiet = middle(mic.levels);
  }

  const heard = level > mic.quiet + LOUDER_DB ? findPitch(mic.samples, mic.context.sampleRate) : null;
  showNeedle(heard);
  if (!target) {
    $('task').textContent = '6本とも終わり。針の動きを見たら、マイクを止める';
    return;
  }
  if (!take) {
    $('task').textContent = target.number + '弦を1回弾いて、鳴らしたまま待つ';
    if (!heard) return;
    // 前に弾いた弦の余韻を、次の弦と間違えない
    if (nearest(heard.hz) !== target && now - (mic.doneAt || 0) < 2500) return;
    take = { startedAt: now, frames: [], peak: level };
  }
  $('task').textContent = target.number + '弦を測っている';
  take.peak = Math.max(take.peak, level);
  const age = now - take.startedAt;
  if (heard && age > SKIP_MS) take.frames.push({ age, hz: heard.hz });
  if (age > MEASURE_MS) finishTake(now);
}

function nearest(hz) {
  return STRINGS.reduce((best, string) => (Math.abs(cents(hz, string.hz)) < Math.abs(cents(hz, best.hz)) ? string : best));
}

function finishTake(now) {
  const right = take.frames.filter((frame) => nearest(frame.hz) === target);
  const loud = take.peak - mic.quiet;
  mic.doneAt = now;
  if (right.length < 5) {
    // 物音や別の弦だけなら、記録せずに待ち直す
    target.other = take.frames.length ? middle(take.frames.map((frame) => frame.hz)) : null;
    take = null;
    show();
    return;
  }
  // 針と同じく直近5回の真ん中の値でならし、弾いて1秒後からの揺れ幅を見る
  const values = right.map((frame) => cents(frame.hz, target.hz));
  const smooth = values.map((_, i) => middle(values.slice(Math.max(0, i - 4), i + 1)));
  const settled = smooth.filter((_, i) => right[i].age > 1000).sort((a, b) => a - b);
  const swing = settled.length < 10 ? null
    : (settled[Math.floor(settled.length * 0.95)] - settled[Math.floor(settled.length * 0.05)]) / 2;
  target.result = {
    offset: middle(settled.length ? settled : smooth),
    swing,
    seconds: (right[right.length - 1].age) / 1000,
    wrong: take.frames.length - right.length,
    all: take.frames.length,
    loud,
  };
  target.other = null;
  next();
}

function showNeedle(heard) {
  if (!heard) {
    recent = [];
    $('needle').hidden = true;
    $('reading').textContent = '';
    return;
  }
  recent = [...recent, heard.hz].slice(-5);
  const hz = middle(recent);
  const string = nearest(hz);
  const offset = cents(hz, string.hz);
  $('needle').hidden = false;
  $('needle').style.left = 50 + Math.max(-50, Math.min(50, offset)) + '%';
  $('reading').textContent = string.number + '弦　' + signed(offset);
}

// ---- 使った後の答え ----

document.querySelectorAll('[data-ask]').forEach((box) => {
  ['同じ', '小さい', '大きい', '鳴らない'].forEach((answer) => {
    const button = document.createElement('button');
    button.textContent = answer;
    button.addEventListener('click', () => {
      info[box.dataset.ask] = answer;
      if (answer !== '同じ') $('fixBox').hidden = false;
      show();
    });
    box.append(button);
  });
});

$('fix').addEventListener('click', () => {
  const before = '前は 動画:' + info.video + '・カウント音:' + info.count;
  if (navigator.audioSession) {
    navigator.audioSession.type = 'playback';
    info.fix = '試した（' + before + '）';
  } else {
    info.fix = 'この端末では使えない';
  }
  if (audio) audio.resume();
  if (navigator.audioSession) info.video = info.count = '未回答';
  show();
});

// ---- 表示 ----

function rowOf(cells) {
  const row = document.createElement('tr');
  cells.forEach((text) => { row.insertCell().textContent = text; });
  return row;
}

function show() {
  const home = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const device = /iPhone/.test(navigator.userAgent) ? 'iPhone' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'その他';
  const rows = [
    ['開き方', device + '・' + (home ? 'ホーム画面から' : 'ブラウザ')],
    ['マイク', info.mic],
    ['使った後の動画の音', info.video],
    ['使った後のカウント音', info.count],
  ];
  if (info.fix) rows.push(['音を戻す処理', info.fix]);
  $('info').replaceChildren(...rows.map(rowOf));
  $('results').replaceChildren(...STRINGS.map(({ number, result, other }) => {
    if (!result) return rowOf([number + '弦', other ? '別の音 ' + other.toFixed(0) + 'Hz' : '', '', '', '']);
    if (result.missed) return rowOf([number + '弦', '反応なし' + (other ? '（別の音 ' + other.toFixed(0) + 'Hz）' : ''), '', '', '']);
    return rowOf([
      number + '弦', signed(result.offset), result.swing === null ? '短くて不明' : '±' + result.swing.toFixed(1),
      result.seconds.toFixed(1) + '秒' + (result.wrong ? '（誤り' + Math.round(result.wrong / result.all * 100) + '%）' : ''),
      '+' + result.loud.toFixed(0) + 'dB',
    ]);
  }));
  $('strings').replaceChildren(...STRINGS.map((string) => {
    const button = document.createElement('button');
    button.textContent = string.number + '弦';
    button.setAttribute('aria-pressed', String(string === target));
    button.addEventListener('click', () => { string.result = null; aim(string); });
    return button;
  }));
  document.querySelectorAll('[data-ask]').forEach((box) => [...box.children].forEach((button) => {
    button.setAttribute('aria-pressed', String(button.textContent === info[box.dataset.ask]));
  }));
}

show();
