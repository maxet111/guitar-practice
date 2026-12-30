'use strict';
// メニューと、曲の一覧、区間を選ぶ画面、曲の追加と変更、共通の設定。練習画面（main）の上に重ねて出す。
// トップに出す物の中身は dashboard.js
// 動画は練習画面に置いたまま隠しているだけなので、丸いボタンを押した処理の中で再生の指示を出せる。

let view = null; // 今出している画面。null は練習画面

const VIEWS = { top: 'topView', pick: 'pickView', songs: 'songsView', song: 'songView', form: 'songForm', settings: 'settingsView' };

function showLayers() {
  document.querySelector('main').inert = tunerOpen || view !== null;
  $('home').inert = tunerOpen;
  document.body.style.overflow = tunerOpen || view ? 'hidden' : '';
  showNav();
}

// ---- メニュー ----

function showNav() {
  const from = view === 'pick' ? pickFrom : view;
  const now = tunerOpen ? 'navTuner' : from === 'top' ? 'navTop' : from === 'settings' ? 'navSettings' : 'navSongs';
  for (const node of $('navItems').children) {
    node.classList.toggle('on', node.id === now);
    if (node.id === now) node.setAttribute('aria-current', 'page');
    else node.removeAttribute('aria-current');
  }
  document.body.classList.toggle('folded', Boolean(data.menuHidden));
  document.body.classList.toggle('noFold', Boolean(data.noHide));
}

function foldMenu(hide) {
  data.menuHidden = hide;
  save();
  showNav();
  $(hide ? 'stripMenu' : 'navHide').focus({ preventScroll: true });
}

function openView(next) {
  if (tunerOpen) hideTuner();
  stopSong();
  if (adding || !$('sheet').hidden) setAdding(false);
  view = next;
  $('home').hidden = false;
  for (const name of Object.keys(VIEWS)) $(VIEWS[name]).hidden = name !== next;
  showLayers();
  showHome();
  const box = $(VIEWS[next]);
  box.scrollTop = 0;
  box.querySelectorAll('section').forEach((section) => { section.scrollTop = 0; });
  box.querySelector('h1').focus({ preventScroll: true });
}

function closeHome() {
  view = null;
  $('home').hidden = true;
  showLayers();
  scrollTo(0, 0);
}

function showHome() {
  if (view === 'top') showTop();
  if (view === 'songs') showList();
  if (view === 'pick') showPick();
  if (view === 'song') showSong();
}

// ---- 部品 ----

const tidy = (text) => text.normalize('NFKC').toLowerCase().trim();
const byName = (a, b) => a.localeCompare(b, 'ja');
const songAbout = (song) => [song.artist, (song.genres || []).join('・')].filter(Boolean).join('　');

function button(parent, className, press) {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = className;
  node.onclick = press;
  parent.append(node);
  return node;
}

// 目盛りの間（秒）
const tickStep = (total) => (total > 900 ? 60 : total > 420 ? 20 : 10);

// 曲全体の目盛り。色の付いた所が区間で、黒い線は始まる所
function showRuler(box, song, sections, now) {
  const length = lengthOf(song);
  const total = length || 240;
  const step = tickStep(total);
  const x = (time) => (Math.min(time, total) / total * 300).toFixed(1);
  let shapes = '';
  if (length) {
    for (const { start, end } of sections) shapes += '<rect x="' + x(start) + '" y="0" width="' + Math.max(5, x(end) - x(start)) + '" height="27"/>';
  }
  for (let time = 0; time <= total; time += step) shapes += '<path d="M' + x(time) + ' 27v-' + (time % (step * 6) ? 6 : 13) + '"/>';
  if (length && now !== undefined) shapes += '<path class="now" d="M' + x(now) + ' 0v27"/>';
  box.innerHTML = '<svg aria-hidden="true" viewBox="-2 0 304 27" preserveAspectRatio="none">' + shapes + '</svg>';
}

function addGauge(parent, value) {
  const at = (radius, angle) => (23 + radius * Math.cos(angle)).toFixed(1) + ' ' + (23 + radius * Math.sin(angle)).toFixed(1);
  let ticks = '';
  for (let i = 0; i < 9; i += 1) {
    const angle = (135 + 270 * i / 8) * Math.PI / 180;
    const on = value !== null && RATE_MIN + (RATE_MAX - RATE_MIN) * i / 8 <= value;
    ticks += '<path' + (on ? ' class="on"' : '') + ' d="M' + at(16, angle) + 'L' + at(22, angle) + '"/>';
  }
  const box = element('i', '', parent);
  box.className = 'gauge';
  box.innerHTML = '<svg aria-hidden="true" viewBox="0 0 46 46">' + ticks + '</svg>';
  element('b', value === null ? '—' : value, box);
}

function addRow(parent, { rate: value, name, about, press }) {
  const row = element('div', '', parent);
  row.className = 'row';
  const main = button(row, 'open', press);
  addGauge(main, value);
  const text = element('span', '', main);
  element('b', name, text);
  if (about) element('small', about, text);
  return row;
}

// ---- トップ ----

// 最後に練習した曲と区間。まだ無ければ、最後に足した曲の全体
function lastPractice() {
  for (let i = data.logs.length - 1; i >= 0; i -= 1) {
    const log = data.logs[i];
    const song = log.type === 'practice' && alive(data.songs).find((item) => item.id === log.songId);
    if (!song) continue;
    const section = sectionOf(song, log.sectionId);
    if (!isWhole(section) || sectionText(log.section) === '曲全体') return { song, section, done: true };
  }
  const song = alive(data.songs).reduce((last, item) => ((item.addedAt || '') >= (last.addedAt || '') ? item : last));
  return { song, section: wholeOf(song), done: false };
}

// 一番遅い区間の速さ。まだ練習していない区間は数えない
function slowestRate(song) {
  const done = new Set(data.logs.filter((log) => log.type === 'practice' && log.songId === song.id).map((log) => log.sectionId));
  const rates = [...alive(song.sections), wholeOf(song)].filter((section) => done.has(section.id)).map((section) => section.rate);
  return rates.length ? Math.min(...rates) : null;
}

function selectLast() {
  const { song, section } = lastPractice();
  select(song.id, section.id);
}

function openTop() {
  selectLast();
  openView('top');
}

function showTop() {
  const { song, section, done } = lastPractice();
  const whole = isWhole(section);
  $('heroLabel').textContent = done ? '前回の続き' : 'まだ練習していない曲';
  $('heroSong').textContent = song.name;
  $('heroSection').textContent = whole ? '曲全体' : section.name || '名前なし';
  $('heroRange').textContent = (whole ? '最初から最後まで' : rangeText(section)) + (done ? '　' + section.rate + '%' : '');
  showRuler($('heroRuler'), song, whole ? [] : [section], whole ? undefined : section.start);
  // 出す物を選んだ後は、目盛りの分も図に使う
  $('heroRuler').hidden = pickedItems().length > 0;
  showItems();
}

// ---- 曲の一覧 ----

const NOT_YET = 'まだ決めていない';
const opened = new Set(); // 開いてある名前

function addSongRow(parent, song, about) {
  const row = addRow(parent, { rate: slowestRate(song), name: song.name, about, press: () => openSong(song.id) });
  const more = button(row, 'more', () => openForm(song));
  more.setAttribute('aria-label', song.name + 'の曲名などを変える');
  more.append(...Array.from({ length: 3 }, () => document.createElement('i')));
}

function showList() {
  const by = data.listBy || 'artist';
  showChoices($('listBy'), [{ value: 'name', label: '曲名' }, { value: 'artist', label: 'アーティスト' }, { value: 'genre', label: 'ジャンル' }], by, (next) => {
    data.listBy = next;
    save();
    showList();
  });
  const box = $('songList');
  box.replaceChildren();
  const songs = alive(data.songs).sort((a, b) => byName(a.name, b.name));
  const word = tidy($('find').value);
  $('listBy').hidden = Boolean(word);
  if (word || by === 'name') {
    const found = songs.filter((song) => tidy(song.name).includes(word) || tidy(song.artist || '').includes(word));
    for (const song of found) addSongRow(box, song, songAbout(song) || NOT_YET);
    if (!found.length) element('p', '見つからない。別の言葉で探すか、「＋ 追加」で足せる', box);
    return;
  }
  const groups = new Map();
  for (const song of songs) {
    const names = by === 'artist' ? [song.artist || ''] : song.genres && song.genres.length ? song.genres : [''];
    for (const name of names) groups.set(name, [...(groups.get(name) || []), song]);
  }
  for (const name of [...groups.keys()].sort((a, b) => (a && b ? byName(a, b) : a ? 1 : -1))) {
    const key = by + ':' + name;
    const open = opened.has(key);
    const head = button(box, 'group', () => {
      if (open) opened.delete(key);
      else opened.add(key);
      const at = [...box.querySelectorAll('.group')].indexOf(head);
      showList();
      box.querySelectorAll('.group')[at].focus({ preventScroll: true });
    });
    head.setAttribute('aria-expanded', open);
    element('b', name || NOT_YET, head);
    element('span', groups.get(name).length + '曲', head);
    element('i', open ? '−' : '＋', head).setAttribute('aria-hidden', 'true');
    if (!open) continue;
    for (const song of groups.get(name)) {
      const other = by === 'artist' ? (song.genres || []).join('・') : song.artist;
      addSongRow(box, song, other || (by === 'artist' ? 'ジャンルはまだ' : 'アーティストはまだ'));
    }
  }
}

$('find').oninput = showList;
// 選んだ区間の練習をすぐ始める
function startSection(songId, sectionId) {
  select(songId, sectionId);
  closeHome();
  playNow();
}

$('heroPlay').onclick = () => {
  closeHome();
  playNow();
};

// ---- 区間を選ぶ ----

// 開いた時に動画を読み込んでおき、区間を1回押すだけで始まるようにする
function openSong(id) {
  select(id, WHOLE_ID);
  openView('song');
}

function showSong() {
  const song = currentSong();
  const sections = sectionsOf(song);
  $('songTitle').textContent = song.name;
  $('songAbout').textContent = songAbout(song);
  showRuler($('songRuler'), song, sections);
  const box = $('songSections');
  box.replaceChildren();
  for (const section of [wholeOf(song), ...sections]) {
    const whole = isWhole(section);
    const row = addRow(box, {
      rate: section.rate,
      name: whole ? '曲全体' : section.name || '名前なし',
      about: whole ? '最初から最後まで' : rangeText(section),
      press: () => startSection(song.id, section.id),
    });
    const play = element('i', '', row.firstChild);
    play.className = 'go';
    play.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
  }
}

$('newSection').onclick = () => {
  closeHome();
  setAdding(true);
  buildScale();
  $('sheetClose').focus();
};

// ---- 曲を追加、曲名などを変える ----

let editingSong = null; // 直している曲。追加の時は null
let formFrom = 'songs';   // 「やめる」と保存で戻る画面

// 登録済みの名前のボタンと、新しい名前の欄。many なら、いくつでも選べる
function makePicker(box, { label, add, field, many }) {
  let names = [];
  let picked = [];
  let typing = false;
  const take = (text) => {
    const name = text.trim();
    typing = false;
    if (!name) return;
    const known = names.find((item) => tidy(item) === tidy(name)) || name;
    if (known === name && !names.includes(name)) names.push(name);
    picked = many ? [...new Set([...picked, known])] : [known];
  };
  const show = () => {
    box.replaceChildren();
    const title = element('p', label, box);
    title.className = 'label';
    const list = element('div', '', box);
    list.className = 'chips';
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', label);
    names.forEach((name, i) => {
      const on = picked.includes(name);
      const chip = button(list, 'pill', () => {
        picked = on ? picked.filter((item) => item !== name) : many ? [...picked, name] : [name];
        show();
        box.querySelectorAll('.chips button')[i].focus({ preventScroll: true });
      });
      chip.textContent = name;
      chip.setAttribute('aria-pressed', on);
    });
    if (!typing) {
      button(list, 'pill', () => {
        typing = true;
        show();
        box.querySelector('input').focus();
      }).textContent = add;
      return;
    }
    const row = element('div', '', box);
    row.className = 'field';
    const input = document.createElement('input');
    input.setAttribute('aria-label', field);
    input.autocomplete = 'off';
    const done = () => {
      take(input.value);
      show();
      box.querySelector('.chips button:last-child').focus({ preventScroll: true });
    };
    input.onkeydown = (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      done();
    };
    row.append(input);
    button(row, 'act', done).textContent = '入れる';
  };
  return {
    reset(known, now) {
      names = [...new Set([...known, ...now])].sort(byName);
      picked = [...now];
      typing = false;
      show();
    },
    // 「入れる」を押す前の文字も拾う
    read() {
      const input = box.querySelector('input');
      if (input) take(input.value);
      return picked;
    },
  };
}

const artistPicker = makePicker($('artistBox'), { label: 'アーティスト', add: '＋ 新しい名前', field: '新しいアーティストの名前' });
const genrePicker = makePicker($('genreBox'), { label: 'ジャンル（いくつでも）', add: '＋ 新しい種類', field: '新しいジャンルの名前', many: true });

let words = [];       // 動画の題名を区切った言葉
let pickedWords = []; // 選んだ言葉の番号
let typedName = '';   // 自分で打った曲名。押した言葉は、この後ろに足す
let linkId = null;    // 貼ったリンクの動画
let sameOk = false;   // 同じ動画でも、別の曲として足すと決めた

const splitTitle = (title) => title.split(/[\s()（）[\]［］【】「」『』〈〉《》<>＜＞]+/).filter((word) => /[\p{L}\p{N}]/u.test(word));

function showWords() {
  $('wordBox').hidden = !words.length;
  $('words').replaceChildren();
  words.forEach((word, i) => {
    const on = pickedWords.includes(i);
    const chip = button($('words'), 'word', () => {
      pickedWords = on ? pickedWords.filter((item) => item !== i) : [...pickedWords, i].sort((a, b) => a - b);
      $('songName').value = [typedName, ...pickedWords.map((item) => words[item])].filter(Boolean).join(' ');
      showWords();
      $('words').children[i].focus({ preventScroll: true });
    });
    chip.textContent = word;
    chip.setAttribute('aria-pressed', on);
  });
}

$('songName').oninput = () => {
  typedName = $('songName').value.trim();
  pickedWords = [];
  showWords();
};

const sameSong = () => (editingSong ? null : alive(data.songs).find((song) => song.videoId === linkId));

function showSame() {
  const song = sameOk ? null : sameSong();
  $('same').hidden = !song;
  $('fields').hidden = Boolean(song);
  $('saveSong').hidden = Boolean(song);
  $('sameSong').replaceChildren();
  if (!song) return;
  const count = alive(song.sections).length;
  addRow($('sameSong'), {
    rate: slowestRate(song), name: song.name, press: () => openSong(song.id),
    about: [song.artist, '区間 ' + count + 'つ'].filter(Boolean).join('　'),
  });
}

async function readLink() {
  const id = parseVideoId($('songUrl').value);
  $('linkMessage').textContent = id || !$('songUrl').value.trim() ? '' : 'YouTube の動画のリンクではないみたい';
  if (id === linkId) return;
  linkId = id;
  sameOk = false;
  words = [];
  // 前のリンクの題名から入れた言葉は、残さない
  if (pickedWords.length) $('songName').value = typedName;
  pickedWords = [];
  showWords();
  showSame();
  if (!id) return;
  $('linkMessage').textContent = '動画の題名を調べている';
  let title = '';
  try {
    const response = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id));
    if (response.ok) title = (await response.json()).title || '';
  } catch (error) {
    // 題名が取れなくても、曲名を自分で打てば追加できる
  }
  // 待つ間に、リンクを貼り替えたか、画面を閉じた
  if (id !== linkId) return;
  words = splitTitle(title);
  $('linkMessage').textContent = words.length ? '' : '題名が取れなかった。曲名は自分で打つ';
  showWords();
}

function openForm(song) {
  formFrom = view;
  editingSong = song;
  const songs = alive(data.songs);
  $('songForm').reset();
  $('formTitle').textContent = song ? '曲名などを変える' : '曲を追加';
  $('formSong').textContent = song ? song.name : '';
  $('saveSong').textContent = song ? '保存する' : '追加する';
  $('linkBox').hidden = Boolean(song);
  $('deleteBox').hidden = !song || songs.length < 2;
  $('songName').value = typedName = song ? song.name : '';
  words = [];
  pickedWords = [];
  linkId = null;
  sameOk = false;
  $('linkMessage').textContent = '';
  $('songMessage').textContent = '';
  artistPicker.reset(songs.map((item) => item.artist).filter(Boolean), song && song.artist ? [song.artist] : []);
  genrePicker.reset(songs.flatMap((item) => item.genres || []), song ? song.genres || [] : []);
  showWords();
  showSame();
  openView('form');
}

function leaveForm() {
  linkId = null;
  if (formFrom === 'song') openSong(data.songId);
  else openView('songs');
}

$('songForm').onsubmit = (event) => {
  event.preventDefault();
  if ($('saveSong').hidden) return;
  const name = $('songName').value.trim();
  const miss = !editingSong && !linkId ? 'YouTube の動画のリンクを貼る' : name ? '' : '曲名を入れる';
  $('songMessage').textContent = miss;
  if (miss) {
    $(name || linkId || editingSong ? (name ? 'songUrl' : 'songName') : 'songUrl').focus();
    return;
  }
  const about = { name, artist: artistPicker.read()[0] || '', genres: genrePicker.read() };
  if (editingSong) {
    Object.assign(editingSong, about);
    save();
    leaveForm();
    return;
  }
  const song = { id: newId(), ...about, videoId: linkId, addedAt: new Date().toISOString(), sections: [] };
  linkId = null;
  data.songs.push(song);
  openSong(song.id);
};

confirmTwice($('deleteSong'), () => {
  editingSong.deleted = true;
  selectLast();
  openView('songs');
});

$('songUrl').oninput = readLink;
$('openSame').onclick = () => openSong(sameSong().id);
$('addSame').onclick = () => {
  sameOk = true;
  showSame();
  $('songName').focus();
};
$('closeForm').onclick = leaveForm;
$('addSong').onclick = () => openForm(null);
$('editSong').onclick = () => openForm(currentSong());
for (const id of ['navTop', 'stripTop']) $(id).onclick = openTop;
// 練習からは、まずその曲の区間へ。もう1回押すと曲の一覧
$('navSongs').onclick = () => {
  if (view === null && !tunerOpen) openSong(data.songId);
  else openView('songs');
};
$('navSettings').onclick = () => openView('settings');
$('navHide').onclick = () => foldMenu(true);
$('stripMenu').onclick = () => foldMenu(false);

// ---- 共通の設定 ----

function showSettings() {
  showChoices($('topLook'), [{ value: 'shelf', label: '棚' }, { value: 'tiles', label: '絵のタイル' }], data.topLook || 'tiles', (next) => {
    data.topLook = next;
    save();
    showSettings();
  });
  showChoices($('useHide'), [{ value: true, label: '使う' }, { value: false, label: '使わない' }], !data.noHide, (use) => {
    data.noHide = !use;
    // 隠したまま「使わない」にすると、戻し方が無くなる
    if (!use) data.menuHidden = false;
    save();
    showSettings();
    showNav();
  });
}
showSettings();

openTop();

const api = document.createElement('script');
api.src = 'https://www.youtube.com/iframe_api';
api.onerror = () => warn('YouTube に接続できない');
document.head.append(api);
