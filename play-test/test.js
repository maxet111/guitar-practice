'use strict';
// トップ画面の裏に置いた動画が、丸いボタン1回で動き出すかを iPhone で確かめる。題名が取れるかも一緒に見る
const VIDEO = '0HlRy9hYLHY';
const START = 121;
const $ = (id) => document.getElementById(id);
let player;

window.onYouTubeIframeAPIReady = () => {
  player = new YT.Player('player', {
    videoId: VIDEO,
    playerVars: { playsinline: 1, rel: 0, start: START, origin: location.origin },
    events: {
      onReady: () => {
        $('wait').textContent = '丸いボタンを1回だけ押すと、動画の画面に変わる';
        $('go').disabled = false;
      },
      onError: ({ data }) => { $('result').textContent = 'YouTube のエラー ' + data; },
    },
  });
};

$('go').onclick = () => {
  player.setPlaybackRate(0.8);
  player.seekTo(START, true);
  player.playVideo();
  $('top').hidden = true;
  $('top').style.display = 'none';
  $('result').textContent = '確かめている';
  const at = performance.now();
  const timer = setInterval(() => {
    const seconds = (performance.now() - at) / 1000;
    if (player.getPlayerState() === YT.PlayerState.PLAYING && player.getCurrentTime() > START + 0.3) {
      $('result').textContent = '1回で動いた（' + seconds.toFixed(1) + '秒）';
      clearInterval(timer);
    } else if (seconds > 8) {
      $('result').textContent = '1回では動かなかった（状態 ' + player.getPlayerState() + '）';
      clearInterval(timer);
    }
  }, 50);
};

fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + VIDEO))
  .then((response) => { if (!response.ok) throw new Error(response.status); return response.json(); })
  .then(({ title }) => { $('videoTitle').textContent = '題名も取れた: ' + title; })
  .catch((error) => { $('videoTitle').textContent = '題名は取れなかった（' + error.message + '）'; });

const api = document.createElement('script');
api.src = 'https://www.youtube.com/iframe_api';
api.onerror = () => { $('wait').textContent = 'YouTube に接続できない'; };
document.head.append(api);
