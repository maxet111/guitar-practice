'use strict';
// 記録の引っ越し。全部の記録を1つのファイルに書き出し、別のアイコンや端末で読み込む。
// 読み込みは足し合わせず、丸ごと入れ替える。入れ替える前の記録は1つだけ端末に残し、戻せるようにする。

const BEFORE_KEY = 'guitar-practice-before';
const MOVED_KEY = 'guitar-practice-moved'; // 入れ替えて開き直した後に、設定の画面で結果を知らせる印
let incoming = null; // 読んだファイルの文字。入れ替えるボタンを押すまでは何も変えない

function sumUp({ songs, logs }) {
  const count = (type) => logs.filter((log) => log.type === type).length;
  const last = logs.reduce((late, log) => (log.at > late ? log.at : late), '');
  return '曲' + alive(songs).length + '・練習' + count('practice') + '件・メモ' + count('note') + '件'
    + (last ? '（最後は' + new Date(last).toLocaleDateString('ja-JP', { month: 'long', day: 'numeric' }) + '）' : '');
}

// このアプリの記録でなければ null
function readRecords(text) {
  let found;
  try {
    found = JSON.parse(text);
  } catch (error) {
    return null;
  }
  if (!found || found.version !== 1 || !Array.isArray(found.songs) || !Array.isArray(found.logs)) return null;
  const sound = found.songs.every((song) => song && song.id && song.videoId && typeof song.name === 'string' && Array.isArray(song.sections))
    && found.logs.every((log) => log && log.id && !Number.isNaN(Date.parse(log.at)));
  return sound && found.songs.some((song) => song.id === found.songId) ? found : null;
}

const tell = (text) => { $('moveMessage').textContent = text; };

function showMove() {
  $('moveNow').textContent = canSave ? 'いまの記録: ' + sumUp(data) : 'いまの記録は読めない状態';
  $('moveOut').disabled = !canSave;
  $('moveAsk').hidden = incoming === null;
  let before = null;
  try {
    before = readRecords(localStorage.getItem(BEFORE_KEY));
  } catch (error) { /* 保存の場所が使えない時は、戻すボタンを出さない */ }
  $('moveBack').hidden = !before;
  $('moveBackAbout').hidden = !before;
  $('moveBackAbout').textContent = before ? '戻すと: ' + sumUp(before) : '';
}

function download(file) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

async function writeOut() {
  save();
  const now = new Date();
  const two = (number) => String(number).padStart(2, '0');
  const name = 'guitar-practice_' + now.getFullYear() + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate()) + '_' + two(now.getHours()) + two(now.getMinutes()) + '.json';
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  // iPhone のホーム画面のアプリでは、ダウンロードのリンクが効かなかったり戻れなくなったりするので、共有の画面を使う
  if (navigator.maxTouchPoints > 1 && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      tell('書き出した: ' + sumUp(data));
    } catch (error) {
      tell(error.name === 'AbortError' ? '書き出しをやめた' : '書き出せなかった（' + error.name + '）');
    }
    return;
  }
  download(file);
  tell('ダウンロードに書き出した: ' + sumUp(data));
}

// 今の記録を「戻す」用に残してから入れ替える。どちらかが失敗したら、今の記録は変えない
function replaceRecords(text) {
  save();
  try {
    const now = localStorage.getItem(STORE_KEY);
    if (now !== null) localStorage.setItem(BEFORE_KEY, now);
    localStorage.setItem(STORE_KEY, text);
  } catch (error) {
    tell('入れ替えられなかった（端末の空きか、ブラウザの設定が原因）。いまの記録は変わっていない');
    return;
  }
  canSave = false; // 開き直す直前の自動の保存で、入れ替えた記録を上書きしない
  try {
    sessionStorage.setItem(MOVED_KEY, '1');
  } catch (error) { /* 知らせが出ないだけ */ }
  location.reload();
}

$('moveOut').onclick = writeOut;
$('moveIn').onclick = () => $('moveFile').click();
$('moveFile').onchange = async (event) => {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  incoming = null;
  try {
    const text = await file.text();
    const found = readRecords(text);
    if (found) incoming = text;
    tell(found ? '' : 'このアプリの記録のファイルではない。いまの記録は変わっていない');
    $('moveFound').textContent = found ? 'ファイルの記録: ' + sumUp(found) : '';
  } catch (error) {
    tell('ファイルを読めなかった。いまの記録は変わっていない');
  }
  showMove();
};
$('moveYes').onclick = () => replaceRecords(incoming);
$('moveNo').onclick = () => {
  incoming = null;
  tell('');
  showMove();
};
$('moveBack').onclick = () => replaceRecords(localStorage.getItem(BEFORE_KEY));
$('navSettings').addEventListener('click', showMove);
showMove();

let moved = null;
try {
  moved = sessionStorage.getItem(MOVED_KEY);
  sessionStorage.removeItem(MOVED_KEY);
} catch (error) { /* 知らせが出ないだけ */ }
if (moved) {
  openView('settings');
  tell('入れ替えた');
  $('moveCard').scrollIntoView({ block: 'center' });
}
