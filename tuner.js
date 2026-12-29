'use strict';
// チューナー。マイクで弦の音を聞き、ずれを針で示す。音の聞き取りは pitch.js

const TUNINGS = [
  { label: 'レギュラー', notes: ['E', 'A', 'D', 'G', 'B', 'E'], steps: [-29, -24, -19, -14, -10, -5] },
  { label: '半音下げ', notes: ['E♭', 'A♭', 'D♭', 'G♭', 'B♭', 'E♭'], steps: [-30, -25, -20, -15, -11, -6] },
  { label: 'ドロップD', notes: ['D', 'A', 'D', 'G', 'B', 'E'], steps: [-31, -24, -19, -14, -10, -5] },
]; // 6弦から1弦。steps は基準の高さ（A）から半音いくつ分か
const REF_MIN = 436;
const REF_MAX = 445;
const HIT = 3;           // 「合った」の幅（セント）
const LISTEN_MS = 60;
const WARM_MS = 900;     // マイクが動き出してから、聞く長さの分がたまるまで
const QUIET_FRAMES = 25; // 周りの音を測る回数（約1.5秒）
const SURE_FRAMES = 4;   // 続けてこの回数同じ弦に聞こえたら、その弦とみなす
const SMOOTH = 7;        // 針は直近のこの回数の真ん中の値で動かす
const HOLD_MS = 1500;    // 音が消えた後も、針を残しておく時間

data.tuner = data.tuner || { tuning: 0, ref: 440 };

let ear = null;     // 開いている間のマイク
let session = 0;    // 許可を待つ間に閉じた時、後から届いたマイクを捨てるため
let fixed = null;   // 固定した弦（0が6弦）
let now = null;     // 今聞こえている弦
let tunerOpenedBy = null;

const middleOf = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const stringHz = (i) => data.tuner.ref * 2 ** (TUNINGS[data.tuner.tuning].steps[i] / 12);
const stringNo = (i) => 6 - i + '弦';

function nearestString(hz) {
  let best = 0;
  for (let i = 1; i < 6; i += 1) if (Math.abs(cents(hz, stringHz(i))) < Math.abs(cents(hz, stringHz(best)))) best = i;
  return best;
}

// ---- 聞く ----

async function startEar() {
  const mine = session += 1;
  forget();
  showTrouble('マイクの許可を待っている', '', false);
  let opened;
  try {
    opened = await openEar();
  } catch (error) {
    if (mine !== session) return;
    const texts = {
      NotAllowedError: 'マイクが許可されていない。端末かブラウザの設定で許可すると使える',
      NotFoundError: 'マイクが見つからない。つなぐと使える',
    };
    showTrouble('マイクを使えない', texts[error.name] || 'ほかのアプリがマイクを使っていると、使えないことがある', true);
    return;
  }
  if (mine !== session) {
    opened.close();
    return;
  }
  ear = { ...opened, startedAt: performance.now(), spectra: [], quiet: null, quietPower: 0 };
  ear.track.onended = () => pauseEar();
  ear.timer = setInterval(listen, LISTEN_MS);
  showReading();
}

function stopEar() {
  session += 1;
  if (!ear) return;
  clearInterval(ear.timer);
  ear.close();
  ear = null;
}

// 電話や、アプリの切り替えで止まった時
function pauseEar() {
  if (!tunerOpen) return;
  stopEar();
  forget();
  showTrouble('マイクが止まった', '', true);
}

let recent = []; // 直近に聞こえた { string, hz }
let heardAt = 0;

function forget() {
  recent = [];
  now = null;
}

const powerOf = (spectrum) => spectrum.reduce((sum, value) => sum + value, 0);

// 始めに周りの音を測る。その間に弾いてしまっても、後で静かになったら測り直す
function learnQuiet(spectrum) {
  ear.spectra = [...ear.spectra, spectrum].slice(-QUIET_FRAMES);
  if (ear.spectra.length < QUIET_FRAMES) return;
  const power = Math.max(...ear.spectra.map(powerOf));
  if (ear.quiet && power > ear.quietPower * 0.5) return;
  ear.quiet = averageOf(ear.spectra);
  ear.quietPower = power;
}

function listen() {
  const time = performance.now();
  if (time - ear.startedAt < WARM_MS) return;
  const spectrum = spectrumOf(ear.hear(), ear.sampleRate);
  learnQuiet(spectrum);
  if (!ear.quiet) return;
  const last = recent.length && time - heardAt < 600 ? recent[recent.length - 1].hz : 0;
  const heard = findPitch(spectrum, ear.quiet, ear.sampleRate, last);
  if (heard) {
    heardAt = time;
    recent = [...recent, { string: fixed === null ? nearestString(heard.hz) : fixed, hz: heard.hz }].slice(-SMOOTH);
    const tail = recent.slice(-SURE_FRAMES);
    if (tail.length === SURE_FRAMES && tail.every((one) => one.string === tail[0].string)) now = tail[0].string;
  } else if (time - heardAt > HOLD_MS) {
    forget();
  }
  showReading();
}

// ---- 表示 ----

function showWords(word, how) {
  if ($('tunerWord').textContent !== word) $('tunerWord').textContent = word;
  if ($('tunerHow').textContent !== how) $('tunerHow').textContent = how;
}

function showString(i) {
  $('tunerNote').textContent = i === null ? '' : TUNINGS[data.tuner.tuning].notes[i];
  $('tunerNote').classList.toggle('flat', $('tunerNote').textContent.length > 1);
  $('tunerNumber').textContent = i === null ? '' : stringNo(i);
  [...$('tunerStrings').children].forEach((button, k) => button.classList.toggle('now', k === i));
}

function showTrouble(word, how, retry) {
  $('tuner').className = 'trouble';
  $('tunerRetry').hidden = !retry;
  showString(fixed);
  showWords(word, how);
}

function showReading() {
  if (!ear) return;
  $('tunerRetry').hidden = true;
  const box = $('tuner');
  const frames = now === null ? [] : recent.filter((one) => one.string === now);
  if (!frames.length) {
    box.className = '';
    showString(fixed);
    if (!ear.quiet) showWords('弾かずに待つ', '周りの音を測っている');
    else showWords(fixed === null ? '弦を1本弾く' : stringNo(fixed) + 'を弾く', '');
    return;
  }
  const off = cents(middleOf(frames.map((one) => one.hz)), stringHz(now));
  const hit = Math.abs(off) <= HIT;
  box.className = hit ? 'heard hit' : 'heard';
  $('tunerNeedle').style.transform = 'rotate(' + Math.max(-50, Math.min(50, off)) + 'deg)';
  showString(now);
  // 「合った」の幅を少し外れただけの時に、幅の中の数字を出さない
  const size = Math.max(HIT + 1, Math.round(Math.abs(off)));
  if (hit) showWords('合った', 'このまま次の弦へ');
  else if (off < 0) showWords('低い ' + size, '弦を締める');
  else showWords('高い ' + size, '弦を緩める');
}

function showTunerSettings() {
  const { tuning, ref } = data.tuner;
  showChoices($('tunings'), TUNINGS.map(({ label }, value) => ({ value, label })), tuning, (next) => changeTuner({ tuning: next }));
  showChoices($('tunerStrings'), TUNINGS[tuning].notes.map((note, value) => ({ value, label: note, side: stringNo(value) })), fixed, fixString);
  $('tunerAuto').textContent = fixed === null ? '弦は自動で見分ける。押すと固定' : stringNo(fixed) + 'に固定中';
  $('tunerFree').hidden = fixed === null;
  $('ref').textContent = ref;
  element('small', ' Hz', $('ref'));
  $('refLess').disabled = ref <= REF_MIN;
  $('refMore').disabled = ref >= REF_MAX;
  if (ear) showReading();
  else showString(fixed);
}

function changeTuner(change) {
  Object.assign(data.tuner, change);
  save();
  forget();
  showTunerSettings();
}

function fixString(i) {
  fixed = i;
  forget();
  showTunerSettings();
}

// ---- 開け閉め ----

function openTuner(event) {
  tunerOpenedBy = event.currentTarget;
  tunerOpen = true;
  stopSong();
  fixed = null;
  $('tuner').hidden = false;
  document.querySelector('main').inert = true;
  document.body.style.overflow = 'hidden';
  startEar();
  showTunerSettings();
  $('tunerClose').focus();
}

function closeTuner() {
  stopEar();
  tunerOpen = false;
  $('tuner').hidden = true;
  document.querySelector('main').inert = false;
  document.body.style.overflow = '';
  tunerOpenedBy.focus();
}

document.querySelectorAll('.openTuner').forEach((button) => { button.onclick = openTuner; });
$('tunerClose').onclick = closeTuner;
$('tunerRetry').onclick = startEar;
$('tunerFree').onclick = () => {
  fixString(null);
  $('tunerStrings').firstChild.focus({ preventScroll: true });
};
$('refLess').onclick = () => changeTuner({ ref: data.tuner.ref - 1 });
$('refMore').onclick = () => changeTuner({ ref: data.tuner.ref + 1 });
document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && tunerOpen) closeTuner(); });
// 裏に回っている間はマイクを使わない
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseEar(); });
