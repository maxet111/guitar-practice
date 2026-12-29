'use strict';

const RATE_MIN = 25;
const RATE_MAX = 100;
const RATE_STEP = 5;
const POLL_MS = 50;
const STREAK_GOAL = 3; // 続けて弾けた回数。1段上げる条件と、元の速さでの合格に使う
const STORE_KEY = 'guitar-practice';
const SAVE_EVERY_MS = 5000;

const $ = (id) => document.getElementById(id);
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

// ---- 保存 ----
// 項目ごとに重ならない id を持たせ、後で端末間の記録を突き合わせられるようにする。
// 消した曲と区間は deleted の印だけ付け、中身は残す。

function firstData() {
  const section = { id: newId(), name: 'サビ前の飛び飛び', start: 125, end: 137, rate: 100 };
  const song = { id: newId(), name: '星座になれたら', videoId: '0HlRy9hYLHY', sections: [section] };
  return { version: 1, device: newId(), auto: true, songId: song.id, sectionId: section.id, songs: [song], logs: [] };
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
    say('記録を保存できない（端末の空きか、ブラウザの設定が原因）');
  }
}

const data = load();
const alive = (list) => list.filter((item) => !item.deleted);
const currentSong = () => data.songs.find((song) => song.id === data.songId);
const currentSection = () => currentSong().sections.find((section) => section.id === data.sectionId);

// ---- 表示 ----

function say(text) {
  $('message').textContent = text;
}

function parseTime(text) {
  const match = /^(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(text.trim());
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
const sectionText = (section) => rangeText(section) + (section.name ? ' ' + section.name : '');

function element(tag, text, parent) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (parent) parent.append(node);
  return node;
}

function fillSelect(select, items, label, selectedId) {
  select.replaceChildren(...items.map((item) => new Option(label(item), item.id, false, item.id === selectedId)));
}

function showPicker() {
  fillSelect($('song'), alive(data.songs), (song) => song.name, data.songId);
  fillSelect($('section'), alive(currentSong().sections), sectionText, data.sectionId);
  const section = currentSection();
  $('section').disabled = !section;
  $('updateSection').disabled = !section;
  $('deleteSection').disabled = !section;
  $('deleteSong').disabled = alive(data.songs).length < 2;
  $('sectionName').value = section ? section.name : '';
  $('start').value = section ? formatTime(section.start) : '';
  $('end').value = section ? formatTime(section.end) : '';
  showButtons();
}

function showButtons() {
  const usable = ready && Boolean(currentSection());
  for (const id of ['play', 'restart', 'slower', 'faster', 'hit']) $(id).disabled = !usable;
}

function buildNeck() {
  const dots = { 3: 1, 5: 1, 7: 1, 9: 1, 12: 2, 15: 1 };
  for (let fret = 0; fret <= (RATE_MAX - RATE_MIN) / RATE_STEP; fret += 1) {
    const node = element('i', '', $('neck'));
    // 実物の指板と同じ比率で、右へ行くほど狭くする
    node.style.flex = (fret === 0 ? 0.6 : 2 ** (-(fret - 1) / 12)) + ' 0 0';
    if (dots[fret]) node.dataset.dots = dots[fret];
  }
}

function showRate() {
  $('rate').textContent = rate + '%';
  const now = (rate - RATE_MIN) / RATE_STEP;
  [...$('neck').children].forEach((node, fret) => {
    node.className = fret === now ? 'now' : fret < now ? 'under' : '';
  });
}

function showStreak() {
  $('streak').replaceChildren(...Array.from({ length: STREAK_GOAL }, (_, i) => {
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

function showLog() {
  const box = $('log');
  box.replaceChildren();
  if (!data.logs.length) {
    element('p', '再生すると、日付、練習時間、区間、速さがここに残る', box);
    return;
  }
  let lastDay = '';
  for (const log of [...data.logs].reverse()) {
    const at = new Date(log.at);
    const day = at.toLocaleDateString('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' });
    if (day !== lastDay) element('h3', day, box);
    lastDay = day;
    const row = element('p', '', box);
    const place = log.song + (log.section ? ' ' + sectionText(log.section) : '');
    if (log.type === 'note') {
      row.append(log.text);
      element('small', 'メモ ' + place, row);
      continue;
    }
    const speeds = log.rateMin === log.rateMax ? log.rateMin + '%' : log.rateMin + '〜' + log.rateMax + '%';
    row.append(durationText(log.seconds) + '、' + speeds + '、' + log.loops + '回中' + log.hits + '回弾けた');
    if (log.passed) element('em', ' 合格', row);
    element('small', place, row);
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
  const log = currentPractice();
  log.seconds += ms / 1000;
  log.rateMin = Math.min(log.rateMin, rate);
  log.rateMax = Math.max(log.rateMax, rate);
  if (performance.now() - savedAt > SAVE_EVERY_MS) saveLog();
}

// ---- 再生 ----

let player;
let ready = false;
let rate = 100;
let jumping = false;   // 頭に戻す指示から、音が動き出すまで
let jumpedAt = 0;
let mustJump = true;   // 区間を選び直した後、次の再生は必ず頭から
let polledAt = 0;
let loopSeconds = 0;   // 今の回で実際に流れた曲の長さ
let loopIndex = 0;     // 今が何回目か。弾けたが続いているかの判定に使う
let lastHit = -1;
let streak = 0;

function resetStreak() {
  loopIndex = 0;
  lastHit = -1;
  streak = 0;
  showStreak();
}

function setRate(next) {
  const limited = Math.min(RATE_MAX, Math.max(RATE_MIN, next));
  if (limited !== rate) resetStreak();
  rate = limited;
  if (ready) player.setPlaybackRate(rate / 100);
  const section = currentSection();
  if (section) section.rate = rate;
  save();
  showRate();
}

function jumpToStart() {
  jumping = true;
  mustJump = false;
  jumpedAt = performance.now();
  loopSeconds = 0;
  player.seekTo(currentSection().start, true);
}

function togglePlay() {
  if (player.getPlayerState() === YT.PlayerState.PLAYING) {
    player.pauseVideo();
    return;
  }
  const now = player.getCurrentTime();
  const { start, end } = currentSection();
  if (mustJump || now < start || now >= end) jumpToStart();
  player.playVideo();
}

function restart() {
  jumpToStart();
  player.playVideo();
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
  if (streak >= STREAK_GOAL) {
    if (rate === RATE_MAX) {
      log.passed = true;
      say('合格。元の速さで' + STREAK_GOAL + '回続けて弾けた');
      streak = 0;
    } else if (data.auto) {
      setRate(rate + RATE_STEP);
      say(rate + '%に上げた');
    } else {
      streak = STREAK_GOAL;
    }
  }
  saveLog();
}

function finishLoop() {
  const { start, end } = currentSection();
  // 動画の目盛りを動かして終わりに着いた時は、1回と数えない
  if (loopSeconds >= (end - start) / 2) {
    loopIndex += 1;
    currentPractice().loops += 1;
    saveLog();
  }
  jumpToStart();
}

function poll() {
  const now = performance.now();
  const elapsed = Math.min(now - polledAt, 2000);
  polledAt = now;
  const section = currentSection();
  if (!ready || !section || mustJump) return;
  const state = player.getPlayerState();
  if (state !== YT.PlayerState.PLAYING && state !== YT.PlayerState.ENDED) return;
  const position = player.getCurrentTime();

  if (jumping) {
    if (position > section.start + 0.02 && position < section.end) jumping = false;
    else if (now - jumpedAt > 3000) jumpToStart();
    return;
  }
  if (state === YT.PlayerState.PLAYING) {
    addPlayedTime(elapsed);
    loopSeconds += elapsed * rate / 100000;
  }
  // 押さないまま次の回も半分過ぎたら、続きは途切れる
  if (streak > 0 && lastHit < loopIndex - 1 && !inFirstHalf()) {
    streak = 0;
    showStreak();
  }
  if (position >= section.end || state === YT.PlayerState.ENDED) {
    finishLoop();
    if (state === YT.PlayerState.ENDED) player.playVideo();
  }
}

function onStateChange({ data: state }) {
  $('play').textContent = state === YT.PlayerState.PLAYING ? '停止' : '再生';
  if (state === YT.PlayerState.PLAYING) {
    // 動画を替えると速さが元に戻ることがある
    if (Math.round(player.getPlaybackRate() * 100) !== rate) player.setPlaybackRate(rate / 100);
    // 動画の画面から直接再生した時も、選んだ区間から始める
    if (mustJump && currentSection()) jumpToStart();
  }
  if (state === YT.PlayerState.PAUSED && practice) saveLog();
}

window.onYouTubeIframeAPIReady = () => {
  const section = currentSection();
  player = new YT.Player('player', {
    videoId: currentSong().videoId,
    playerVars: { playsinline: 1, rel: 0, start: Math.floor(section ? section.start : 0), origin: location.origin },
    events: {
      onReady: () => {
        ready = true;
        if (canSave) say('');
        // 読み込み中に別の曲を選んでいた時に合わせる
        openSelection(true);
        polledAt = performance.now();
        setInterval(poll, POLL_MS);
      },
      onStateChange,
      onError: ({ data: code }) => say('動画を再生できない（YouTube のエラー番号 ' + code + '）'),
    },
  });
};

// ---- 曲と区間 ----

function openSelection(changeVideo) {
  practice = null;
  mustJump = true;
  jumping = false;
  resetStreak();
  const section = currentSection();
  if (ready) {
    if (changeVideo) player.cueVideoById({ videoId: currentSong().videoId, startSeconds: section ? section.start : 0 });
    else player.pauseVideo();
  }
  setRate(section ? section.rate : RATE_MAX);
  showPicker();
}

function selectSong(id) {
  data.songId = id;
  const first = alive(currentSong().sections)[0];
  data.sectionId = first ? first.id : null;
  openSelection(true);
}

function selectSection(id) {
  data.sectionId = id;
  openSelection(false);
}

function readSectionForm() {
  const start = parseTime($('start').value);
  const end = parseTime($('end').value);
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

const sayEdit = (text) => { $('editMessage').textContent = text; };

$('sectionForm').onsubmit = (event) => {
  event.preventDefault();
  const values = readSectionForm();
  if (values.error) {
    sayEdit(values.error);
    return;
  }
  if (event.submitter && event.submitter.value === 'update') {
    Object.assign(currentSection(), values);
    selectSection(data.sectionId);
    sayEdit('区間を直した');
    return;
  }
  const section = { id: newId(), ...values, rate: RATE_MAX };
  currentSong().sections.push(section);
  selectSection(section.id);
  sayEdit('区間を追加した');
};

$('songForm').onsubmit = (event) => {
  event.preventDefault();
  const name = $('songName').value.trim();
  const videoId = parseVideoId($('songUrl').value);
  if (!name || !videoId) {
    sayEdit(name ? 'YouTube の動画のリンクを貼る' : '曲の名前を入れる');
    return;
  }
  const song = { id: newId(), name, videoId, sections: [] };
  data.songs.push(song);
  selectSong(song.id);
  event.target.reset();
  sayEdit('曲を追加した。次は区間を追加する');
};

confirmTwice($('deleteSection'), () => {
  currentSection().deleted = true;
  const next = alive(currentSong().sections)[0];
  selectSection(next ? next.id : null);
  sayEdit('区間を消した');
});
confirmTwice($('deleteSong'), () => {
  currentSong().deleted = true;
  selectSong(alive(data.songs)[0].id);
  sayEdit('曲を消した');
});

for (const id of ['start', 'end']) {
  $(id + 'Here').onclick = () => { if (ready) $(id).value = formatTime(player.getCurrentTime()); };
}

// ---- 操作 ----

$('song').onchange = (event) => selectSong(event.target.value);
$('section').onchange = (event) => selectSection(event.target.value);
$('play').onclick = togglePlay;
$('restart').onclick = restart;
$('hit').onclick = hit;
$('slower').onclick = () => setRate(rate - RATE_STEP);
$('faster').onclick = () => setRate(rate + RATE_STEP);
$('auto').onchange = (event) => {
  data.auto = event.target.checked;
  save();
};
$('noteForm').onsubmit = (event) => {
  event.preventDefault();
  const text = $('note').value.trim();
  if (!text) return;
  const section = currentSection();
  data.logs.push({
    id: newId(), type: 'note', at: new Date().toISOString(), device: data.device,
    songId: data.songId, sectionId: data.sectionId, song: currentSong().name,
    section: section ? { name: section.name, start: section.start, end: section.end } : null, text,
  });
  $('note').value = '';
  saveLog();
};

document.addEventListener('keydown', (event) => {
  if (event.target.closest('input, textarea, select, summary') || event.metaKey || event.ctrlKey || event.altKey || $('play').disabled) return;
  const actions = {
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

buildNeck();
$('auto').checked = data.auto;
$('autoRule').textContent = STREAK_GOAL + '回続けて弾けたら＋' + RATE_STEP + '%';
openSelection(false);
showLog();
if (!canSave) say('前の記録を読めないので、上書きしないよう保存を止めている');

const api = document.createElement('script');
api.src = 'https://www.youtube.com/iframe_api';
api.onerror = () => say('YouTube に接続できない');
document.head.append(api);
