'use strict';

const RATE_MIN = 25;
const RATE_MAX = 100;
const RATE_STEP = 5;
const POLL_MS = 50;
const LEADS = [2, 4, 8]; // 助走の長さ（曲の上での秒数）
const LEAD_DEFAULT = 4;
const COUNTS = [4, 8]; // カウント音の回数
const BPM_MIN = 30;
const BPM_MAX = 300;
const PASS_STREAK = 3;     // 元の速さで続けて弾けたら合格とする回数
const STEP_STREAK_MAX = 10; // 1段速くするまでの回数は、1からこの数まで選べる
const STORE_KEY = 'guitar-practice';
const SAVE_EVERY_MS = 5000;
const LOG_SHOWN = 10; // 記録は新しい方からこの件数だけ出し、残りはボタンで出す

const $ = (id) => document.getElementById(id);
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

// ---- 保存 ----
// 項目ごとに重ならない id を持たせ、後で端末間の記録を突き合わせられるようにする。
// 消した曲と区間は deleted の印だけ付け、中身は残す。

function firstData() {
  const section = { id: newId(), name: 'サビ前の飛び飛び', start: 125, end: 137, rate: 100, lead: LEAD_DEFAULT };
  const song = { id: newId(), name: '星座になれたら', videoId: '0HlRy9hYLHY', sections: [section] };
  return { version: 1, device: newId(), auto: true, stepStreak: 3, songId: song.id, sectionId: section.id, songs: [song], logs: [] };
}

let canSave = true;

function load() {
  let text;
  try {
    text = localStorage.getItem(STORE_KEY);
    if (text === null) return firstData();
    return JSON.parse(text);
  } catch (error) {
    // 読めない記録を空の記録で上書きしない
    canSave = false;
    return firstData();
  }
}

function save() {
  if (!canSave) return;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(data));
  } catch (error) {
    warn('記録を保存できない（端末の空きか、ブラウザの設定が原因）');
  }
}

const data = load();
data.stepStreak = data.stepStreak || 3; // 回数を選べるようになる前の記録には無い
const alive = (list) => list.filter((item) => !item.deleted);
const currentSong = () => data.songs.find((song) => song.id === data.songId);

// 区間を選んでいない時は、曲全体を1つの区間として扱う。長さは再生して初めて分かる
const WHOLE_ID = 'whole';
const LENGTH_UNKNOWN = 36000;

function wholeOf(song) {
  if (!song.whole) song.whole = { id: WHOLE_ID, name: '曲全体', start: 0, end: LENGTH_UNKNOWN, rate: RATE_MAX, lead: 0, count: 0 };
  return song.whole;
}

const isWhole = (section) => section.id === WHOLE_ID;
const sectionsOf = (song) => alive(song.sections).sort((a, b) => a.start - b.start);
const sectionOf = (song, id) => alive(song.sections).find((section) => section.id === id) || wholeOf(song);
const currentSection = () => sectionOf(currentSong(), data.sectionId);

// 曲の長さは、動画を流した時に覚える。分かるまでは null
function lengthOf(song) {
  if (song.length) return song.length;
  return song.whole && song.whole.end !== LENGTH_UNKNOWN ? song.whole.end : null;
}

// ---- 表示 ----

function say(text) {
  $('message').textContent = text;
}

// どの画面にいても気づくよう、トップ画面にも出す
function warn(text) {
  say(text);
  $('warning').textContent = text;
}

function parseTime(text) {
  // 日本語の入力のまま打った全角の数字と「：」も受け付ける
  const match = /^(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(text.normalize('NFKC').trim());
  if (!match) return null;
  const minutes = Number(match[1] || 0);
  const seconds = Number(match[2]);
  if (match[1] !== undefined && seconds >= 60) return null;
  return minutes * 60 + seconds;
}

function formatTime(value) {
  const tenths = Math.round(value * 10);
  const seconds = (tenths % 600) / 10;
  return Math.floor(tenths / 600) + ':' + (seconds < 10 ? '0' : '') + seconds;
}

const rangeText = (section) => formatTime(section.start) + '〜' + formatTime(section.end);
// 記録に写した区間には id が無いので、曲全体かどうかは始まりと名前で見分ける
const sectionText = (section) => (section.start === 0 && section.name === '曲全体' ? section.name : rangeText(section) + (section.name ? ' ' + section.name : ''));

function element(tag, text, parent) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (parent) parent.append(node);
  return node;
}

// 選択肢を全部ボタンで並べる。作り直しても、キー操作の位置は保つ
function showChoices(box, choices, picked, pick) {
  const focused = [...box.children].indexOf(document.activeElement);
  box.replaceChildren(...choices.map(({ value, label, side }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-pressed', value === picked);
    element('span', label, button);
    if (side) element('span', side, button);
    button.onclick = () => { if (value !== picked) pick(value); };
    return button;
  }));
  if (focused >= 0 && box.children[focused]) box.children[focused].focus({ preventScroll: true });
}

function showPicker() {
  const section = currentSection();
  const whole = isWhole(section);
  showChoices($('sections'), [
    { value: WHOLE_ID, label: '曲全体' },
    ...sectionsOf(currentSong()).map((item) => ({ value: item.id, label: item.name || '名前なし', side: rangeText(item) })),
  ], section.id, selectSection);
  $('title').textContent = currentSong().name;
  $('range').textContent = sectionText(section);
  $('editSection').hidden = whole;
  closeForm();
  showButtons();
}

function showButtons() {
  for (const id of ['play', 'restart', 'slower', 'faster', 'hit']) $(id).disabled = !ready;
}

function buildDial() {
  for (let i = 0; i <= (RATE_MAX - RATE_MIN) / RATE_STEP; i += 1) {
    const tick = document.createElement('i');
    tick.style.transform = 'rotate(' + dialTurn(i) + 'deg)';
    $('dial').insertBefore(tick, $('knob'));
  }
}

const dialTurn = (step) => -135 + step * 18;

function showRate() {
  $('rate').textContent = rate;
  element('small', '%', $('rate'));
  const now = (rate - RATE_MIN) / RATE_STEP;
  $('dial').querySelectorAll('i:not(#knob)').forEach((tick, i) => tick.classList.toggle('on', i <= now));
  $('knob').style.transform = 'rotate(' + dialTurn(now) + 'deg)';
}

const streakGoal = () => (rate === RATE_MAX || !data.auto ? PASS_STREAK : data.stepStreak);

function showStreak() {
  $('streak').replaceChildren(...Array.from({ length: streakGoal() }, (_, i) => {
    const dot = document.createElement('b');
    if (i < streak) dot.className = 'on';
    return dot;
  }));
  $('streak').setAttribute('aria-label', '続けて' + streak + '回');
}

function durationText(seconds) {
  if (seconds < 60) return Math.floor(seconds) + '秒';
  return Math.floor(seconds / 60) + '分' + Math.floor(seconds % 60) + '秒';
}

let showAllLogs = false;

function showLog() {
  const box = $('log');
  box.replaceChildren();
  const logs = [...data.logs].reverse();
  $('moreLog').hidden = showAllLogs || logs.length <= LOG_SHOWN;
  if (!logs.length) {
    element('p', '再生すると、日付、練習時間、区間、速さが残る', box);
    return;
  }
  for (const log of showAllLogs ? logs : logs.slice(0, LOG_SHOWN)) {
    const day = new Date(log.at).toLocaleDateString('ja-JP', { month: 'long', day: 'numeric', weekday: 'short' });
    const place = log.song + (log.section ? ' ' + sectionText(log.section) : '');
    const row = element('div', '', box);
    const text = element('p', '', row);
    if (log.type === 'note') {
      text.textContent = log.text;
      element('small', day + ' メモ、' + place, text);
      continue;
    }
    text.textContent = durationText(log.seconds) + '、' + log.loops + '回中' + log.hits + '回弾けた' + (log.passed ? '、合格' : '');
    element('small', day + ' ' + place, text);
    element('strong', log.rateMin === log.rateMax ? log.rateMin + '%' : log.rateMin + '〜' + log.rateMax + '%', row);
  }
}

// ---- 記録 ----

let practice = null; // 今の区間を練習している1件。区間か日付が変わったら新しくする
let savedAt = 0;

function currentPractice() {
  const now = new Date();
  if (practice && new Date(practice.at).toDateString() === now.toDateString()) return practice;
  const { name, start, end } = currentSection();
  practice = {
    id: newId(), type: 'practice', at: now.toISOString(), device: data.device,
    songId: data.songId, sectionId: data.sectionId, song: currentSong().name, section: { name, start, end },
    seconds: 0, loops: 0, hits: 0, rateMin: rate, rateMax: rate, passed: false,
  };
  data.logs.push(practice);
  return practice;
}

function saveLog() {
  savedAt = performance.now();
  save();
  showLog();
}

function addPlayedTime(ms) {
  if (adding) return; // 区間の位置を探している間は、練習に数えない
  const log = currentPractice();
  log.seconds += ms / 1000;
  log.rateMin = Math.min(log.rateMin, rate);
  log.rateMax = Math.max(log.rateMax, rate);
  if (performance.now() - savedAt > SAVE_EVERY_MS) saveLog();
}

// ---- 再生 ----

let player;
let ready = false;
let wantPlay = false;  // 動画の読み込みが終わる前に、始めるボタンを押した
let loadedId = null;   // 読み込んである動画
let swapped = false;   // 動画を替えてから、まだ一度も流れていない
let tunerOpen = false;
let adding = false;    // 「区間を足す」画面で、動画を見ながら位置を探している
let rate = 100;
let jumping = false;   // 頭に戻す指示から、音が動き出すまで
let jumpTarget = 0;    // 戻す先の位置
let pickedAt = null;   // 止めている間に目盛りで選んだ位置。次の再生はここから
let dragAt = null;     // 目盛りをなぞっている間の位置
let jumpedAt = 0;
let mustJump = true;   // 区間を選び直した後、次の再生は必ず頭から
let polledAt = 0;
let loopSeconds = 0;   // 今の回で実際に流れた曲の長さ
let loopIndex = 0;     // 今が何回目か。弾けたが続いているかの判定に使う
let lastHit = -1;
let streak = 0;

// 助走を含めて、曲を流し始める位置
const playFrom = () => Math.max(0, currentSection().start - (currentSection().lead || 0));

// ---- カウント音 ----
// 動画を区間の頭で止めておき、鳴らし終わる時刻に音が出るよう、少し早めに再生の指示を出す。

let audio = null;
let counting = null;  // 鳴らしている間の状態。video は「まだ再生の指示を出していない」間 false
let startDelay = data.startDelay || 0; // 再生の指示から曲が動き出すまで（ミリ秒）。毎回測って次の回に使う

const usesCount = () => Boolean(currentSection().count && currentSong().bpm);
const beatMs = () => 60000 / currentSong().bpm / (rate / 100);

function cancelCount() {
  if (!counting) return;
  clearTimeout(counting.timer);
  counting.clicks.forEach((click) => click.stop());
  counting = null;
}

function beginCount() {
  cancelCount();
  jumping = true;
  mustJump = false;
  pickedAt = null;
  jumpTarget = currentSection().start;
  loopSeconds = 0;
  jumpedAt = performance.now();
  counting = { clicks: [], timer: null, firstAt: null, video: false };
  const state = player.getPlayerState();
  if (!swapped && (state === YT.PlayerState.PLAYING || state === YT.PlayerState.PAUSED)) {
    scheduleCount();
  } else {
    // iPhone は、ボタンを押した直後でないと最初の再生を許さない。一度流してから止める
    player.seekTo(currentSection().start, true);
    player.playVideo();
  }
  showPlay();
}

function scheduleCount() {
  player.pauseVideo();
  player.seekTo(currentSection().start, true);
  const beat = beatMs();
  const total = currentSection().count;
  const wait = 150;
  counting.firstAt = performance.now() + wait;
  counting.beat = beat;
  counting.total = total;
  for (let i = 0; i < total; i += 1) {
    const at = audio.currentTime + (wait + i * beat) / 1000;
    const click = audio.createOscillator();
    const volume = audio.createGain();
    click.frequency.value = i % 4 === 0 ? 1568 : 1046;
    volume.gain.setValueAtTime(0.5, at);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.06);
    click.connect(volume).connect(audio.destination);
    click.start(at);
    click.stop(at + 0.07);
    counting.clicks.push(click);
  }
  counting.timer = setTimeout(() => {
    counting.video = true;
    counting.videoAt = performance.now();
    jumpedAt = counting.videoAt;
    player.playVideo();
  }, Math.max(0, wait + total * beat - startDelay));
}

function finishCount(position) {
  const movedAt = performance.now() - (position - currentSection().start) * 100000 / rate;
  const delay = Math.min(1500, Math.max(0, movedAt - counting.videoAt));
  startDelay = startDelay ? (startDelay + delay) / 2 : delay;
  data.startDelay = startDelay;
  counting = null;
}

// 頭から流す。カウント音を選んでいれば、鳴らしてから流す
function startLoop() {
  if (usesCount()) {
    beginCount();
    return;
  }
  cancelCount();
  if (currentSection().count) say('曲の速さを入れると、カウント音が鳴る');
  jumpToStart();
  player.playVideo();
}

// 音は、ボタンを押した時に用意しないと鳴らせない
function wakeAudio() {
  if (!currentSection().count) return;
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  if (audio.state !== 'running') audio.resume();
}

function showPlay() {
  const playing = Boolean(counting) || player.getPlayerState() === YT.PlayerState.PLAYING;
  $('playLabel').textContent = playing ? '停止' : '再生';
  $('play').classList.toggle('playing', playing);
}

// ---- 頭出しの目盛り ----

let needle = null;

// 1目盛りは1秒。長い区間では間を空ける
function buildScale() {
  const box = $('marks');
  box.replaceChildren();
  needle = null;
  const section = currentSection();
  if (section.end === LENGTH_UNKNOWN) {
    element('em', '再生すると、曲全体の目盛りが出る', box);
    showEntry();
    return;
  }
  const from = playFrom();
  const total = section.end - from;
  const place = (time) => (time - from) / total * 100 + '%';
  const step = total <= 40 ? 1 : total <= 200 ? 5 : 20;
  const first = Math.ceil((from - section.start) / step);
  for (let i = first; section.start + i * step <= section.end; i += 1) {
    const mark = element('i', '', box);
    mark.style.left = place(section.start + i * step);
    mark.className = i === 0 ? 'entry' : i % 4 === 0 ? 'mid' : '';
  }
  const start = element('span', formatTime(section.start), box);
  start.style.left = place(section.start);
  start.style.marginLeft = '8px';
  element('span', formatTime(section.end), box).style.right = '0';
  if (adding) showRange(place);
  needle = element('b', '', box);
  $('beats').replaceChildren(...Array.from({ length: section.count || 0 }, (_, i) => element('span', i + 1)));
  showEntry();
}

// 「区間を足す」で入れた始まりと終わりを、目盛りの上に色で示す
function showRange(place) {
  const { start, end, error } = readSectionForm();
  const { end: length } = currentSection();
  if (error || start >= length) return;
  const range = document.createElement('u');
  range.style.left = place(start);
  range.style.right = 'calc(100% - ' + place(Math.min(end, length)) + ')';
  $('marks').prepend(range);
}

function showEntry() {
  const section = currentSection();
  let beat = 0;
  let text = '';
  if (section && needle) {
    const from = playFrom();
    let position = dragAt !== null ? dragAt : pickedAt;
    if (position === null) position = !ready || mustJump ? from : jumping ? jumpTarget : player.getCurrentTime();
    needle.style.left = Math.min(1, Math.max(0, (position - from) / (section.end - from))) * 100 + '%';
    const left = section.start - position;
    if (counting && dragAt === null) {
      if (counting.firstAt !== null) {
        beat = Math.min(counting.total, Math.max(1, Math.floor((performance.now() - counting.firstAt) / counting.beat) + 1));
      }
      text = '曲が始まるまで あと' + (counting.total || section.count) + '拍';
      if (beat) text = '曲が始まるまで あと' + (counting.total - beat + 1) + '拍';
    } else if (adding) {
      text = '今の位置 ' + formatTime(position);
    } else if (left > 0) {
      // 残りは曲の上の秒数ではなく、実際に待つ秒数で出す
      text = '入りまで ' + Math.ceil(left * 100 / rate) + '秒';
    } else if (dragAt !== null || pickedAt !== null || (!mustJump && !jumping)) {
      text = '弾く所';
    }
  }
  const showBeats = Boolean(counting) && dragAt === null;
  $('marks').hidden = showBeats;
  $('beats').hidden = !showBeats;
  if (counting) [...$('beats').children].forEach((node, i) => node.classList.toggle('on', i + 1 === beat));
  if ($('entryText').textContent !== text) $('entryText').textContent = text;
}

function resetStreak() {
  loopIndex = 0;
  lastHit = -1;
  streak = 0;
  showStreak();
}

function setRate(next) {
  const limited = Math.min(RATE_MAX, Math.max(RATE_MIN, next));
  const changed = limited !== rate;
  rate = limited;
  if (changed) resetStreak();
  const recount = changed && counting && !counting.video;
  if (ready) player.setPlaybackRate(rate / 100);
  const section = currentSection();
  if (section) section.rate = rate;
  save();
  showRate();
  if (recount) beginCount();
}

function jumpTo(time) {
  jumping = true;
  mustJump = false;
  pickedAt = null;
  jumpTarget = time;
  jumpedAt = performance.now();
  loopSeconds = 0;
  player.seekTo(time, true);
}

const jumpToStart = () => jumpTo(playFrom());

// 目盛りで選んだ位置へ動かす。止まっている時は動かさず、次の再生で使う
function moveTo(time) {
  const playing = Boolean(counting) || player.getPlayerState() === YT.PlayerState.PLAYING;
  cancelCount();
  if (playing) {
    jumpTo(time);
    player.playVideo();
    return;
  }
  pickedAt = time;
  // 一度も再生していない動画は、位置を動かすだけで流れ始めるので触らない
  if (player.getPlayerState() === YT.PlayerState.PAUSED) player.seekTo(time, true);
}

function togglePlay() {
  wakeAudio();
  if (counting) {
    cancelCount();
    mustJump = true;
    player.pauseVideo();
    showPlay();
    return;
  }
  if (player.getPlayerState() === YT.PlayerState.PLAYING) {
    player.pauseVideo();
    return;
  }
  if (pickedAt !== null) {
    jumpTo(pickedAt);
    player.playVideo();
    return;
  }
  const now = player.getCurrentTime();
  if (mustJump || now < playFrom() || now >= currentSection().end) startLoop();
  else player.playVideo();
}

// チューナーやトップ画面を開く時に曲を止める。戻った後の再生は、区間の頭から
function stopSong() {
  wantPlay = false;
  if (!ready) return;
  cancelCount();
  jumping = false;
  pickedAt = null;
  mustJump = true;
  const state = player.getPlayerState();
  if (state === YT.PlayerState.PLAYING || state === YT.PlayerState.BUFFERING) player.pauseVideo();
  showPlay();
}

// トップ画面と区間を選ぶ画面から、1回押すだけで始める。iPhone のため、押した処理の中で再生の指示まで出す
function playNow() {
  wakeAudio();
  wantPlay = !ready;
  if (ready) startLoop();
}

function restart() {
  wakeAudio();
  startLoop();
}

const inFirstHalf = () => {
  const { start, end } = currentSection();
  return jumping || player.getCurrentTime() < (start + end) / 2;
};

// 前半で押したら直前の回、後半で押したら今の回を「弾けた」とみなす
function hit() {
  const index = inFirstHalf() ? loopIndex - 1 : loopIndex;
  if (index < 0 || loopSeconds === 0 && loopIndex === 0) {
    say('1回弾き終わったら押す');
    return;
  }
  if (index === lastHit) {
    say('この回はもう数えた');
    return;
  }
  streak = index === lastHit + 1 && streak > 0 ? streak + 1 : 1;
  lastHit = index;
  const log = currentPractice();
  log.hits += 1;
  say('');
  showStreak();
  if (streak >= streakGoal()) {
    if (rate === RATE_MAX) {
      log.passed = true;
      say('合格。元の速さで' + PASS_STREAK + '回続けて弾けた');
      streak = 0;
    } else if (data.auto) {
      setRate(rate + RATE_STEP);
      say(rate + '%に上げた');
    } else {
      streak = streakGoal();
    }
  }
  saveLog();
}

function finishLoop(ended) {
  const { start, end } = currentSection();
  // 動画の目盛りを動かして終わりに着いた時は、1回と数えない
  if (!adding && loopSeconds >= (end - start) / 2) {
    loopIndex += 1;
    currentPractice().loops += 1;
    saveLog();
  }
  if (usesCount()) {
    beginCount();
    return;
  }
  jumpToStart();
  if (ended) player.playVideo();
}

// 曲の長さを覚え、曲全体の終わりを動画の長さに合わせる
function learnLength() {
  const song = currentSong();
  if (!String(player.getVideoUrl()).includes(song.videoId)) return;
  const length = player.getDuration();
  if (!(length > 1)) return;
  // 動画が終わりきると YouTube のおすすめが出るので、少し手前で頭に戻す
  const end = Math.floor(length * 10 - 5) / 10;
  if (song.length === end && wholeOf(song).end === end) return;
  song.length = end;
  wholeOf(song).end = end;
  save();
  buildScale();
  showHome();
}

function poll() {
  const now = performance.now();
  const elapsed = Math.min(now - polledAt, 2000);
  polledAt = now;
  if (!ready) return;
  learnLength();
  showEntry();
  const section = currentSection();
  if (section.end === LENGTH_UNKNOWN || mustJump || (counting && !counting.video)) return;
  const state = player.getPlayerState();
  if (state !== YT.PlayerState.PLAYING && state !== YT.PlayerState.ENDED) return;
  const position = player.getCurrentTime();

  if (jumping) {
    if (position > jumpTarget + 0.02 && position < section.end) {
      jumping = false;
      if (counting) finishCount(position);
    } else if (now - jumpedAt > 3000) {
      cancelCount();
      jumpTo(jumpTarget);
    }
    return;
  }
  if (state === YT.PlayerState.PLAYING) {
    addPlayedTime(elapsed);
    if (position >= section.start) loopSeconds += elapsed * rate / 100000;
  }
  // 押さないまま次の回も半分過ぎたら、続きは途切れる
  if (streak > 0 && lastHit < loopIndex - 1 && !inFirstHalf()) {
    streak = 0;
    showStreak();
  }
  if (position >= section.end || state === YT.PlayerState.ENDED) {
    finishLoop(state === YT.PlayerState.ENDED);
  }
}

function onStateChange({ data: state }) {
  if (state === YT.PlayerState.PLAYING) {
    // ほかの画面を開く直前に出した再生の指示が、遅れて届いた
    if (tunerOpen || view) {
      player.pauseVideo();
      return;
    }
    swapped = false;
    if (counting && counting.firstAt === null) scheduleCount();
    // 数えている途中で、動画の画面から直接再生した
    else if (counting && !counting.video && performance.now() - jumpedAt > 500) cancelCount();
    // 動画を替えると速さが元に戻ることがある
    if (Math.round(player.getPlaybackRate() * 100) !== rate) player.setPlaybackRate(rate / 100);
    // 動画の画面から直接再生した時も、選んだ区間から始める
    if (pickedAt !== null) jumpTo(pickedAt);
    // 曲全体なら、動画の画面で選んだ位置からそのまま続ける
    else if (mustJump && isWhole(currentSection())) mustJump = false;
    else if (mustJump) jumpToStart();
  }
  if (state === YT.PlayerState.PAUSED && practice && !counting) saveLog();
  showPlay();
}

window.onYouTubeIframeAPIReady = () => {
  loadedId = currentSong().videoId;
  player = new YT.Player('player', {
    videoId: loadedId,
    playerVars: { playsinline: 1, rel: 0, start: Math.floor(playFrom()), origin: location.origin },
    events: {
      onReady: () => {
        ready = true;
        if (canSave) warn('');
        const start = wantPlay;
        // 読み込み中に別の曲を選んでいた時に合わせる
        openSelection();
        polledAt = performance.now();
        setInterval(poll, POLL_MS);
        if (start) playNow();
      },
      onStateChange,
      onError: ({ data: code }) => say('動画を再生できない（YouTube のエラー番号 ' + code + '）'),
    },
  });
};

// ---- 曲と区間 ----

function showLead() {
  const section = currentSection();
  showChoices($('cue'), [
    { value: 'none', label: 'なし' }, { value: 'lead', label: '助走' }, { value: 'count', label: 'カウント音' },
  ], section.count ? 'count' : section.lead ? 'lead' : 'none', (cue) => {
    setCue(cue === 'lead' ? LEAD_DEFAULT : 0, cue === 'count' ? COUNTS[0] : 0);
  });
  showChoices($('lead'), LEADS.map((value) => ({ value, label: value + '秒' })), section.lead, (lead) => setCue(lead, 0));
  showChoices($('count'), COUNTS.map((value) => ({ value, label: value + '回' })), section.count, (count) => setCue(0, count));
  $('leadBox').hidden = !section.lead;
  $('countBox').hidden = !section.count;
  $('tempo').hidden = !section.count;
  sayTempo(currentSong().bpm ? '' : '曲の速さを入れると、カウント音が鳴る');
  $('bpm').value = currentSong().bpm || '';
  buildScale();
}

function sayTempo(text) {
  $('tempoMessage').textContent = text;
}

function setCue(lead, count) {
  Object.assign(currentSection(), { lead, count });
  pickedAt = null;
  // 流している途中で変えたら、次に頭へ戻る時から効く
  if (count) wakeAudio();
  save();
  showLead();
}

function setBpm(value) {
  if (!(value >= BPM_MIN && value <= BPM_MAX)) {
    showLead();
    sayTempo('曲の速さは ' + BPM_MIN + '〜' + BPM_MAX + ' で入れる');
    return;
  }
  currentSong().bpm = value;
  showLead();
  save();
}

let taps = [];

function tapTempo() {
  const now = performance.now();
  if (taps.length && now - taps[taps.length - 1] > 2500) taps = [];
  taps.push(now);
  if (taps.length < 5) {
    sayTempo('曲に合わせて、あと' + (5 - taps.length) + '回押す');
    return;
  }
  taps = taps.slice(-17);
  // 遅くして流している時は、元の速さに直す
  const playing = ready && player.getPlayerState() === YT.PlayerState.PLAYING;
  const heard = 60000 * (taps.length - 1) / (now - taps[0]);
  setBpm(Math.round(heard / (playing ? rate / 100 : 1)));
}

function openSelection() {
  cancelCount();
  practice = null;
  mustJump = true;
  jumping = false;
  pickedAt = null;
  dragAt = null;
  resetStreak();
  if (ready) {
    const { videoId } = currentSong();
    const state = player.getPlayerState();
    if (videoId !== loadedId) {
      loadedId = videoId;
      swapped = true;
      player.cueVideoById({ videoId, startSeconds: playFrom() });
    } else if (state === YT.PlayerState.PLAYING || state === YT.PlayerState.BUFFERING) {
      player.pauseVideo();
    }
  }
  setRate(currentSection().rate);
  showLead();
  showPicker();
}

function select(songId, sectionId) {
  data.songId = songId;
  data.sectionId = sectionId;
  openSelection();
}

const selectSection = (id) => select(data.songId, id);

function readSectionForm() {
  const start = parseTime($('start').value);
  const end = parseTime($('end').value);
  if (!$('start').value.trim() || !$('end').value.trim()) return { error: '始まりと終わりの時間を入れる' };
  if (start === null || end === null) return { error: '時間は 2:05 の形で入れる' };
  if (end - start < 1) return { error: '終わりは、始まりより1秒以上あとにする' };
  return { name: $('sectionName').value.trim(), start, end };
}

function parseVideoId(text) {
  const match = /(?:youtu\.be\/|[?&]v=|\/(?:embed|shorts|live)\/)([\w-]{11})(?![\w-])/.exec(text);
  return match && match[1];
}

// 1回目で確かめ、2回目で消す
function confirmTwice(button, action) {
  const label = button.textContent;
  let timer = null;
  const back = () => {
    clearTimeout(timer);
    timer = null;
    button.textContent = label;
  };
  button.onclick = () => {
    if (timer === null) {
      button.textContent = 'もう一度押すと消える（記録は残る）';
      timer = setTimeout(back, 4000);
      return;
    }
    back();
    action();
  };
}

// ---- 登録の欄 ----
// ボタンを押した時だけ一覧の下に開く

let editing = false; // 今の区間を直しているか、新しく足しているか

function openSectionForm(edit) {
  const section = currentSection();
  editing = edit;
  $('start').value = edit ? formatTime(section.start) : '';
  $('end').value = edit ? formatTime(section.end) : '';
  $('sectionName').value = edit ? section.name : '';
  $('saveSection').textContent = edit ? '直した内容で保存' : '区間を追加';
  $('deleteSection').hidden = !edit;
  saySection('');
  $('sectionButtons').hidden = true;
  $('sectionForm').hidden = false;
}

function closeForm() {
  $('sectionForm').hidden = true;
  $('sectionButtons').hidden = false;
}

const saySection = (text) => { $('sectionMessage').textContent = text; };

$('sectionForm').onsubmit = (event) => {
  event.preventDefault();
  const values = readSectionForm();
  if (values.error) {
    saySection(values.error);
    return;
  }
  if (editing) {
    Object.assign(currentSection(), values);
    selectSection(data.sectionId);
    return;
  }
  const section = { id: newId(), ...values, rate: RATE_MAX, lead: LEAD_DEFAULT };
  currentSong().sections.push(section);
  if (adding) {
    save();
    openSong(data.songId);
    return;
  }
  selectSection(section.id);
};

confirmTwice($('deleteSection'), () => {
  currentSection().deleted = true;
  const next = alive(currentSong().sections)[0];
  selectSection(next ? next.id : WHOLE_ID);
});
for (const id of ['start', 'end']) {
  $(id + 'Here').onclick = () => {
    if (!ready) return;
    $(id).value = formatTime(pickedAt === null ? player.getCurrentTime() : pickedAt);
    if (adding) buildScale();
  };
  $(id).oninput = () => { if (adding) buildScale(); };
}

// ---- 操作 ----

$('addSection').onclick = () => openSectionForm(false);
$('editSection').onclick = () => openSectionForm(true);
$('closeSection').onclick = closeForm;
$('play').onclick = togglePlay;
$('restart').onclick = restart;
$('hit').onclick = hit;
$('slower').onclick = () => setRate(rate - RATE_STEP);
$('faster').onclick = () => setRate(rate + RATE_STEP);

const TABS = ['区間', '入りの合図', 'メモと記録'];

function showTab() {
  const tab = data.tab || 0;
  showChoices($('tabs'), TABS.map((label, value) => ({ value, label })), tab, (next) => {
    data.tab = next;
    save();
    closeForm();
    showTab();
    document.querySelector('.pages').scrollTop = 0;
  });
  document.querySelectorAll('.page').forEach((page, i) => { page.hidden = i !== tab; });
}

// トップのメモを押した時。メモと記録を開き、そのメモが見える所まで送る
function openNote(note) {
  const index = [...data.logs].reverse().indexOf(note);
  data.tab = TABS.length - 1;
  save();
  showTab();
  showAllLogs = showAllLogs || index >= LOG_SHOWN;
  showLog();
  openSheet($('sheetOpen').offsetParent ? $('sheetOpen') : $('sheetToggle'));
  $('log').children[index].scrollIntoView({ block: 'nearest' });
}

let openedBy = null;

function showSheet(open) {
  $('sheet').hidden = !open;
  $('controls').hidden = open;
  document.querySelector('main').classList.toggle('settings', open);
}

function openSheet(from) {
  showSheet(true);
  openedBy = from;
  closeForm();
  scrollTo(0, 0);
  $('sheetClose').focus();
}

function toggleSheet(event) {
  if ($('sheet').hidden) {
    openSheet(event.currentTarget);
    return;
  }
  showSheet(false);
  openedBy.focus();
}
for (const id of ['sheetToggle', 'sheetOpen']) $(id).onclick = toggleSheet;
$('sheetClose').onclick = (event) => {
  if (adding) openSong(data.songId);
  else toggleSheet(event);
};

// 「区間を足す」。「区間とメモ」と同じ場所に、登録の欄だけを出す
function setAdding(on) {
  adding = on;
  document.querySelector('main').classList.toggle('adding', on);
  $('sheetTitle').textContent = on ? '区間を足す' : '区間とメモ';
  $('sheetClose').textContent = on ? 'やめる' : '練習に戻る';
  document.querySelectorAll('.page').forEach((page, i) => { page.hidden = i !== (on ? 0 : data.tab || 0); });
  showSheet(on);
  if (on) openSectionForm(false);
  else closeForm();
}

function showWideScale() {
  const hide = Boolean(data.hideWideScale);
  showChoices($('wideScale'), [{ value: false, label: '出す' }, { value: true, label: '隠す' }], hide, (next) => {
    data.hideWideScale = next;
    save();
    showWideScale();
  });
  document.querySelector('main').classList.toggle('noScale', hide);
}

// 0回は「自動では上げない」
function showStepStreak() {
  const count = data.auto ? data.stepStreak : 0;
  $('stepStreak').textContent = count ? count + '回' : '上げない';
  $('streakLess').disabled = count === 0;
  $('streakMore').disabled = count === STEP_STREAK_MAX;
}

function changeStepStreak(by) {
  const count = (data.auto ? data.stepStreak : 0) + by;
  data.auto = count > 0;
  if (count) data.stepStreak = count;
  resetStreak();
  save();
  showStepStreak();
}
$('streakLess').onclick = () => changeStepStreak(-1);
$('streakMore').onclick = () => changeStepStreak(1);

function timeAt(event) {
  const box = $('scale').getBoundingClientRect();
  const from = playFrom();
  const { end } = currentSection();
  const inset = 15; // 目盛りの左右の余白と縁
  const share = Math.min(1, Math.max(0, (event.clientX - box.left - inset) / (box.width - inset * 2)));
  // 端まで動かしても、すぐ頭に戻らないよう少し手前で止める
  return Math.min(end - 0.3, from + share * (end - from));
}

$('scale').onpointerdown = (event) => {
  if (!ready || !needle || event.button !== 0) return;
  $('scale').setPointerCapture(event.pointerId);
  dragAt = timeAt(event);
  showEntry();
};
$('scale').onpointermove = (event) => {
  if (dragAt === null) return;
  dragAt = timeAt(event);
  showEntry();
};
$('scale').onpointerup = () => {
  if (dragAt === null) return;
  const time = dragAt;
  dragAt = null;
  moveTo(time);
  showEntry();
};
$('scale').onpointercancel = () => {
  dragAt = null;
  showEntry();
};
$('moreLog').onclick = () => {
  showAllLogs = true;
  showLog();
};
$('bpm').onchange = (event) => setBpm(Number(event.target.value));
$('tap').onclick = tapTempo;
$('noteForm').onsubmit = (event) => {
  event.preventDefault();
  const text = $('note').value.trim();
  if (!text) return;
  const section = currentSection();
  data.logs.push({
    id: newId(), type: 'note', at: new Date().toISOString(), device: data.device,
    songId: data.songId, sectionId: data.sectionId, song: currentSong().name,
    section: { name: section.name, start: section.start, end: section.end }, text,
  });
  $('note').value = '';
  saveLog();
};

document.addEventListener('keydown', (event) => {
  if (tunerOpen || view || event.target.closest('input, textarea') || event.metaKey || event.ctrlKey || event.altKey || $('play').disabled) return;
  // 設定のボタンでは、スペースはそのボタンを押す
  if (event.key === ' ' && event.target.closest('#sheet button')) return;
  const actions = adding ? { ' ': togglePlay } : {
    ' ': togglePlay,
    r: restart,
    o: hit,
    ArrowLeft: () => setRate(rate - RATE_STEP),
    ArrowRight: () => setRate(rate + RATE_STEP),
  };
  const action = actions[event.key];
  if (!action) return;
  event.preventDefault();
  if (!event.repeat || event.key.startsWith('Arrow')) action();
});

// iPhone でアプリを切り替えた時に、最後の数秒も残す
addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

buildDial();
showWideScale();
showStepStreak();
showTab();
showLog();
if (!canSave) warn('前の記録を読めないので、上書きしないよう保存を止めている');
