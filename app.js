'use strict';

const VIDEO_ID = '0HlRy9hYLHY';
const RATE_MIN = 25;
const RATE_MAX = 100;
const RATE_STEP = 5;
const POLL_MS = 50;

const $ = (id) => document.getElementById(id);

let player;
let rate = 100;
let section = { start: 125, end: 137 };
let stats;
let jumpStartedAt = null;  // 頭に戻す指示を出した時刻。音が動き出したら null
let jumpIsLoop = false;    // 自動の繰り返しだけを計測の対象にする
let stallStartedAt = null; // 区間の途中で読み込み待ちに入った時刻

function parseTime(text) {
  const match = /^(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(text.trim());
  if (!match) return null;
  const minutes = Number(match[1] || 0);
  const seconds = Number(match[2]);
  if (match[1] !== undefined && seconds >= 60) return null;
  return minutes * 60 + seconds;
}

function say(text) {
  $('message').textContent = text;
}

function resetStats() {
  stats = { loops: 0, gaps: [], stallCount: 0, stallMs: 0 };
  jumpIsLoop = false;
  stallStartedAt = null;
  showStats();
}

function showStats() {
  const sec = (ms) => (ms / 1000).toFixed(2) + '秒';
  const { gaps } = stats;
  $('loops').textContent = stats.loops;
  $('gapLast').textContent = gaps.length ? sec(gaps[gaps.length - 1]) : '–';
  $('gapStats').textContent = gaps.length
    ? sec(gaps.reduce((a, b) => a + b, 0) / gaps.length) + ' / ' + sec(Math.max(...gaps))
    : '–';
  $('stalls').textContent = stats.stallCount + '回 / ' + (stats.stallMs / 1000).toFixed(1) + '秒';
}

function jumpToStart(isLoop) {
  jumpStartedAt = performance.now();
  jumpIsLoop = isLoop;
  stallStartedAt = null;
  player.seekTo(section.start, true);
}

function setRate(next) {
  rate = Math.min(RATE_MAX, Math.max(RATE_MIN, next));
  player.setPlaybackRate(rate / 100);
  $('rate').textContent = rate + '%';
}

function togglePlay() {
  if (player.getPlayerState() === YT.PlayerState.PLAYING) {
    player.pauseVideo();
    return;
  }
  const now = player.getCurrentTime();
  if (now < section.start || now >= section.end) jumpToStart(false);
  player.playVideo();
}

function restart() {
  jumpToStart(false);
  player.playVideo();
}

function readSection() {
  const start = parseTime($('start').value);
  const end = parseTime($('end').value);
  if (start === null || end === null) {
    say('時間は 2:05 の形で入れる');
    return;
  }
  if (end - start < 1) {
    say('終わりは、始まりより1秒以上あとにする');
    return;
  }
  section = { start, end };
  say('');
  resetStats();
}

function poll() {
  const state = player.getPlayerState();
  if (state !== YT.PlayerState.PLAYING && state !== YT.PlayerState.ENDED) return;
  const now = player.getCurrentTime();

  if (jumpStartedAt !== null) {
    // 戻った先で再生位置が進み始めるまでを「待ち」とする
    const moved = now > section.start + 0.02 && now < section.end;
    if (state !== YT.PlayerState.PLAYING || !moved) return;
    if (jumpIsLoop) {
      stats.gaps.push(performance.now() - jumpStartedAt);
      showStats();
    }
    jumpStartedAt = null;
    return;
  }

  if (now >= section.end || state === YT.PlayerState.ENDED) {
    stats.loops += 1;
    showStats();
    jumpToStart(true);
    if (state === YT.PlayerState.ENDED) player.playVideo();
  }
}

function onStateChange({ data }) {
  $('play').textContent = data === YT.PlayerState.PLAYING ? '停止' : '再生';
  if (data === YT.PlayerState.BUFFERING) {
    if (jumpStartedAt === null && stallStartedAt === null) stallStartedAt = performance.now();
    return;
  }
  if (data === YT.PlayerState.PLAYING && stallStartedAt !== null) {
    stats.stallCount += 1;
    stats.stallMs += performance.now() - stallStartedAt;
    showStats();
  }
  stallStartedAt = null;
  // 手で止めた時間を「待ち」に数えない
  if (data === YT.PlayerState.PAUSED) jumpIsLoop = false;
}

function onReady() {
  for (const id of ['play', 'restart', 'slower', 'faster']) $(id).disabled = false;
  say('');
  // 最初の再生の読み込みを途切れに数えないよう、戻す動作として扱う
  jumpStartedAt = performance.now();
  setInterval(poll, POLL_MS);
}

window.onYouTubeIframeAPIReady = () => {
  player = new YT.Player('player', {
    videoId: VIDEO_ID,
    playerVars: { playsinline: 1, rel: 0, start: section.start, origin: location.origin },
    events: {
      onReady,
      onStateChange,
      onPlaybackRateChange: ({ data }) => { $('actualRate').textContent = Math.round(data * 100) + '%'; },
      onError: ({ data }) => say('動画を再生できない（YouTube のエラー番号 ' + data + '）'),
    },
  });
};

$('play').onclick = togglePlay;
$('restart').onclick = restart;
$('slower').onclick = () => setRate(rate - RATE_STEP);
$('faster').onclick = () => setRate(rate + RATE_STEP);
$('start').onchange = readSection;
$('end').onchange = readSection;
$('reset').onclick = resetStats;

document.addEventListener('keydown', (event) => {
  if (event.target.tagName === 'INPUT' || event.metaKey || event.ctrlKey || event.altKey || $('play').disabled) return;
  const actions = {
    ' ': togglePlay,
    r: restart,
    ArrowLeft: () => setRate(rate - RATE_STEP),
    ArrowRight: () => setRate(rate + RATE_STEP),
  };
  const action = actions[event.key];
  if (!action) return;
  event.preventDefault();
  if (!event.repeat || event.key.startsWith('Arrow')) action();
});

resetStats();
const api = document.createElement('script');
api.src = 'https://www.youtube.com/iframe_api';
api.onerror = () => say('YouTube に接続できない');
document.head.append(api);
