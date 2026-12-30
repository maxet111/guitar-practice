'use strict';
// トップに出す物（図）と、それを選んで並べ替える画面。
// 数は全部、練習の記録から毎回計算する。保存するのは、選んだ物と順番、見た目だけ。

const NEAR_RATE = 90; // 「あと少し」に出す速さ

const DISC = (count, on) => {
  const n = Math.max(1, count);
  const round = 2 * Math.PI * 33;
  const part = round / n - (n > 1 ? 5 : 0);
  let ring = '';
  for (let i = 0; i < n; i += 1) {
    ring += '<circle cx="40" cy="40" r="33" stroke-width="7" stroke="' + (i < on ? '#f2ae1c' : '#8b8e89') + '" stroke-dasharray="' + part + ' ' + (round - part) + '" transform="rotate(' + (i * 360 / n - 90) + ' 40 40)"/>';
  }
  return '<svg class="disc" aria-hidden="true" viewBox="0 0 80 80" fill="none"><circle cx="40" cy="40" r="39" fill="#0d0e0e"/>' + ring
    + '<circle cx="40" cy="40" r="24" stroke="#4a4d4b"/><circle cx="40" cy="40" r="19" stroke="#4a4d4b"/><circle cx="40" cy="40" r="13" fill="#fff"/><circle cx="40" cy="40" r="2.5" fill="#0d0e0e"/></svg>';
};
const PAPER = '<svg class="art" aria-hidden="true" viewBox="0 0 40 40"><path d="M7 4h26v23l-9 9H7z" fill="#f2ae1c"/><path d="M33 27h-9v9M12 12h16M12 18h16M12 24h8"/></svg>';
const PLAY = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';

// 選べる物。wide は、絵のタイルでいつも横いっぱいにする物
const ITEMS = {
  songs: { name: '曲の棚', art: DISC(3, 2) },
  map: { name: '曲の地図', wide: true, art: '<svg class="art" aria-hidden="true" viewBox="0 0 64 40"><path d="M2 36h60M2 36v-8M14 36v-5M26 36v-5M38 36v-5M50 36v-5M62 36v-8"/><path d="M8 8h14v28H8z" fill="#f2ae1c"/><path d="M36 8h18v28H36z" fill="#fff"/></svg>' },
  up: { name: '一番伸びた区間', wide: true, art: '<span class="grew">50<i></i>80</span>' },
  pips: { name: '弾けた区間', art: '<span class="pips"><i class="on"></i><i class="on"></i><i></i></span>' },
  near: { name: 'あと少しの区間', art: '' },
  memo: { name: '最近のメモ', art: PAPER },
  week: { name: '今週の練習', art: '<svg class="art" aria-hidden="true" viewBox="0 0 60 40"><path d="M2 38h56"/><path d="M8 20h10v18H8zM25 26h10v12H25zM42 8h10v30H42z" fill="#f2ae1c"/></svg>' },
  gear: { name: '道具の棚', later: '道具の後', art: '<svg class="art" aria-hidden="true" viewBox="0 0 40 40"><rect x="10" y="4" width="20" height="32" rx="2.5" fill="#f2ae1c"/><circle cx="16" cy="11" r="3" fill="#fff"/><circle cx="24" cy="11" r="3" fill="#fff"/><path d="M10 19h20"/><circle cx="20" cy="28" r="3.5" fill="#fff"/></svg>' },
};

const pickedItems = () => (data.topItems || []).filter((key) => ITEMS[key] && !ITEMS[key].later);

// ---- 数える ----

function countUp() {
  const logs = data.logs.filter((log) => log.type === 'practice');
  const last = new Map();  // 曲と区間ごとの、最後の記録の番号
  const first = new Map(); // 区間ごとの、最初の記録
  const passed = new Set();
  logs.forEach((log, i) => {
    last.set(log.songId, i);
    if (log.sectionId === WHOLE_ID) return;
    last.set(log.sectionId, i);
    if (!first.has(log.sectionId)) first.set(log.sectionId, log);
    if (log.passed) passed.add(log.sectionId);
  });
  // 最近練習した物から。まだの物は、後から足した物から
  const order = (id) => (last.has(id) ? last.get(id) : -1);
  const songs = alive(data.songs).reverse().sort((a, b) => order(b.id) - order(a.id));
  const parts = songs.flatMap((song) => alive(song.sections).map((section) => ({ song, section })))
    .sort((a, b) => order(b.section.id) - order(a.section.id));

  let up = null;
  let near = null;
  for (const part of parts) {
    const { id, rate: now } = part.section;
    // 足したばかりの区間は100%から始まるので、一度も練習していない物は数えない
    if (!first.has(id)) continue;
    const from = first.get(id).rateMin;
    if (now > from && (!up || now - from > up.now - up.from)) up = { ...part, from, now };
    if (now >= NEAR_RATE && !passed.has(id) && (!near || now > near.section.rate)) near = part;
  }

  const notes = data.logs.filter((log) => log.type === 'note' && songs.some((song) => song.id === log.songId));

  const today = new Date();
  const dayNow = (today.getDay() + 6) % 7;
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - dayNow + i).toDateString();
    const seconds = logs.reduce((sum, log) => (new Date(log.at).toDateString() === date ? sum + log.seconds : sum), 0);
    return seconds ? Math.max(1, Math.round(seconds / 60)) : 0;
  });
  return { songs, parts, passed, up, near, notes, days, dayNow, practiced: songs.filter((song) => last.has(song.id)) };
}

const partName = (section) => section.name || rangeText(section);

// ---- 図 ----

function span(parent, className, text) {
  const node = element('span', text || '', parent);
  node.className = className;
  return node;
}

const addMore = (parent, count, unit) => { if (count > 0) span(parent, 'rest', 'ほか' + count + (unit || '')); };

const doneIn = (song, passed) => alive(song.sections).filter((section) => passed.has(section.id)).length;

// 4つまでは全部、増えたら3つと残りの数
const discsOf = (songs) => songs.slice(0, songs.length > 4 ? 3 : 4);
// 10個までは全部、増えたら7つと残りの数
const pipsOf = (parts) => parts.slice(0, parts.length > 10 ? 7 : 10);

function addPips(parent, { parts, passed }) {
  const shown = pipsOf(parts);
  const box = span(parent, 'pips');
  for (const { section } of shown) if (passed.has(section.id)) element('i', '', box).className = 'on'; else element('i', '', box);
  addMore(box, parts.length - shown.length);
}

// 曲の長さの中で、区間がどこにあるか。金は弾けた区間、斜線は練習中
function addMap(parent, song, passed) {
  const row = button(parent, 'mapRow', () => openSong(song.id));
  element('b', song.name, row);
  const length = lengthOf(song);
  const total = length || 240;
  const step = tickStep(total);
  const x = (time) => (Math.min(time, total) / total * 320).toFixed(1);
  let shapes = '<path d="M0 33h320"/>';
  if (length) {
    for (const { id, start, end } of sectionsOf(song)) {
      shapes += '<rect x="' + x(start) + '" y="2" height="31" width="' + Math.max(5, x(end) - x(start)) + '" fill="' + (passed.has(id) ? '#f2ae1c' : 'url(#hatch)') + '"/>';
    }
  }
  for (let time = 0; time <= total; time += step) shapes += '<path d="M' + x(time) + ' 33v-' + (time % (step * 6) ? 5 : 10) + '"/>';
  span(row, 'mapLine').innerHTML = '<svg aria-hidden="true" viewBox="-1 0 322 34" preserveAspectRatio="none">' + shapes + '</svg>';
}

function addGrew(parent, { from, now }) {
  const box = span(parent, 'grew');
  box.append(String(from));
  element('i', '', box);
  box.append(String(now));
  element('small', '%', box);
}

function addNote(parent, note) {
  parent.insertAdjacentHTML('beforeend', PAPER);
  const text = span(parent, 'said');
  element('b', note.text, text);
  const day = new Date(note.at).toLocaleDateString('ja-JP', { month: 'long', day: 'numeric' });
  element('small', day + '　' + (note.section ? note.section.name || sectionText(note.section) : note.song), text);
}

function addWeek(parent, { days, dayNow }) {
  const box = span(parent, 'days');
  const top = Math.max(30, ...days);
  days.forEach((minutes, i) => {
    const day = element('span', '', box);
    if (i === dayNow) day.className = 'now';
    element('em', minutes || '', day);
    element('i', '', day).style.height = minutes / top * 100 + '%';
    element('b', '月火水木金土日'[i], day);
  });
}

const openNoteOf = (note) => {
  select(note.songId, note.sectionId);
  closeHome();
  openNote(note);
};
const startPart = ({ song, section }) => startSection(song.id, section.id);

// 見た目ごとの違いは tile と shelf だけ。none は、まだ記録が無い時のひと言
const DRAW = {
  songs: {
    title: '曲',
    tile(box, now) {
      const shown = discsOf(now.songs);
      const discs = span(box, now.songs.length > shown.length ? 'discs many' : 'discs');
      for (const song of shown) span(discs, '').innerHTML = DISC(alive(song.sections).length, doneIn(song, now.passed));
      addMore(discs, now.songs.length - shown.length);
    },
    count: (now) => now.songs.length,
    press: () => openView('songs'),
    side: (now) => now.songs.length + '曲',
    shelf(box, now) {
      const shown = discsOf(now.songs);
      const board = element('div', '', box);
      board.className = 'board';
      for (const song of shown) {
        const one = button(board, 'record', () => openSong(song.id));
        one.innerHTML = DISC(alive(song.sections).length, doneIn(song, now.passed));
        element('span', song.name, one);
      }
      if (now.songs.length > shown.length) addMore(button(board, 'record', () => openView('songs')), now.songs.length - shown.length);
    },
  },
  map: {
    title: '曲の地図',
    none: (now) => !now.practiced.length && '曲を練習すると、ここに出る',
    tile(box, now) {
      const shown = now.practiced.slice(0, 2);
      const more = now.songs.length - shown.length;
      if (more > 0) addMore(button(box.firstChild, 'restButton', () => openView('songs')), more, '曲');
      for (const song of shown) addMap(box, song, now.passed);
    },
  },
  up: {
    title: '一番伸びた',
    none: (now) => !now.up && '速さが上がると、ここに出る',
    press: (now) => startPart(now.up),
    label: ({ up }) => '一番伸びた ' + partName(up.section) + '、' + up.song.name + '、' + up.from + '%から' + up.now + '%。練習を始める',
    tile(box, now) {
      element('b', partName(now.up.section), box).className = 'upName';
      addGrew(box, now.up);
    },
  },
  pips: {
    title: '弾けた区間',
    none: (now) => !now.parts.length && '区間を足すと、ここに出る',
    count: (now) => now.parts.filter(({ section }) => now.passed.has(section.id)).length,
    side: (now) => now.parts.length + 'つ中 ' + DRAW.pips.count(now) + 'つ',
    press: () => openView('songs'),
    tile: addPips,
    shelf(box, now) {
      const board = button(box, 'board', () => openView('songs'));
      board.setAttribute('aria-label', '弾けた区間 ' + DRAW.pips.side(now) + '。曲の一覧を開く');
      addPips(board, now);
    },
  },
  near: {
    title: 'あと少し',
    none: (now) => !now.near && NEAR_RATE + '%まで上がった区間が、ここに出る',
    press: (now) => startPart(now.near),
    label: ({ near }) => 'あと少し ' + partName(near.section) + '、' + near.song.name + '、' + near.section.rate + '%。練習を始める',
    tile(box, { near }) {
      const row = span(box, 'side');
      addGauge(row, near.section.rate);
      const text = span(row, 'said');
      element('b', partName(near.section), text);
      element('small', near.song.name, text);
    },
    shelf(box, now) {
      const row = button(box, 'strip', () => startPart(now.near));
      row.setAttribute('aria-label', DRAW.near.label(now));
      addGauge(row, now.near.section.rate);
      const text = span(row, 'said');
      element('small', 'あと少し', text);
      element('b', partName(now.near.section), text);
      span(row, 'start').innerHTML = PLAY;
    },
  },
  memo: {
    title: 'メモ',
    none: (now) => !now.notes.length && 'メモを残すと、ここに出る',
    count: (now) => now.notes.length,
    press: (now) => openNoteOf(now.notes[now.notes.length - 1]),
    tile: (box, now) => addNote(span(box, 'side'), now.notes[now.notes.length - 1]),
    shelf(box, now) {
      const note = now.notes[now.notes.length - 1];
      addNote(button(box, 'strip', () => openNoteOf(note)), note);
    },
  },
  week: {
    title: '今週',
    long: '今週の練習',
    none: (now) => !now.days.some(Boolean) && '今週練習すると、ここに出る',
    side: (now) => '合計 ' + now.days.reduce((a, b) => a + b) + '分',
    tile: addWeek,
    shelf(box, now) {
      const board = element('div', '', box);
      board.className = 'board flat';
      addWeek(board, now);
    },
  },
};

function addNone(box, { title, long }, text, className) {
  const node = element('div', '', box);
  node.className = className;
  element('b', long || title, node);
  element('span', text, node);
  return node;
}

// 2列の並びで1つだけ余った物は、横に広げて空きを埋める。順番は変えない
function widen(keys) {
  const rows = [];
  for (const key of keys) {
    const row = rows[rows.length - 1];
    if (ITEMS[key].wide || !row || row.full) rows.push({ keys: [key], full: Boolean(ITEMS[key].wide) });
    else {
      row.keys.push(key);
      row.full = true;
    }
  }
  return rows;
}

function showTiles(box, keys, now) {
  const rows = widen(keys);
  rows.forEach((row, i) => row.keys.forEach((key) => {
    const draw = DRAW[key];
    const none = draw.none && draw.none(now);
    let node;
    if (none) node = addNone(box, draw, none, 'tile none');
    else {
      node = draw.press ? button(box, 'tile', () => draw.press(now)) : element('div', '', box);
      node.className = 'tile is-' + key;
      const head = span(node, 'head');
      element('b', draw.title, head);
      if (draw.count) element('strong', draw.count(now), head);
      if (draw.label) node.setAttribute('aria-label', draw.label(now));
      draw.tile(node, now);
    }
    if (row.keys.length === 1) node.classList.add('w');
    // Mac は横に2組並ぶ。最後が1組だけなら、その組を広げる
    if (i === rows.length - 1 && rows.length % 2) node.classList.add('last');
  }));
}

function showShelf(box, keys, now) {
  for (const key of keys) {
    const draw = DRAW[key];
    const none = draw.none && draw.none(now);
    if (none) addNone(box, draw, none, 'none');
    else if (key === 'map' || key === 'up') showTiles(box, [key], now);
    else {
      if (draw.side) {
        const head = element('div', '', box);
        head.className = 'bar';
        element('h2', draw.long || draw.title, head);
        element('span', draw.side(now), head);
      }
      draw.shelf(box, now);
    }
  }
}

function showItems() {
  const keys = pickedItems();
  const box = $('topItems');
  box.replaceChildren();
  box.hidden = !keys.length;
  box.className = data.topLook === 'shelf' ? 'shelf' : 'tiles';
  if (keys.length) (data.topLook === 'shelf' ? showShelf : showTiles)(box, keys, countUp());
}

// ---- 出す物を選ぶ、並べ替える ----

let pickFrom = 'top'; // 「できた」で戻る画面

function openPick() {
  pickFrom = view;
  openView('pick');
}

function savePicked(keys) {
  data.topItems = keys;
  save();
  showPick();
}

function addPickRow(box, key) {
  const row = element('div', '', box);
  row.className = 'pick';
  row.dataset.key = key;
  const art = span(row, 'pic');
  if (key === 'near') addGauge(art, 95);
  else art.innerHTML = ITEMS[key].art;
  element('b', ITEMS[key].name, row);
  return row;
}

const rowOf = (key) => [...document.querySelectorAll('.pick')].find((row) => row.dataset.key === key);

function showPick() {
  const keys = pickedItems();
  const on = $('picked');
  const off = $('unpicked');
  on.replaceChildren();
  off.replaceChildren();
  for (const key of keys) {
    const row = addPickRow(on, key);
    const out = button(row, 'pill', () => {
      savePicked(keys.filter((item) => item !== key));
      rowOf(key).querySelector('.pill').focus({ preventScroll: true });
    });
    out.textContent = '外す';
    out.setAttribute('aria-label', ITEMS[key].name + 'を外す');
    const grip = button(row, 'grip', null);
    grip.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 7.5h16M4 12h16M4 16.5h16"/></svg>';
    grip.setAttribute('aria-label', ITEMS[key].name + 'を並べ替える。上下のキーで動く');
    grip.onpointerdown = (event) => dragRow(event, row, keys);
    grip.onkeydown = (event) => {
      const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
      if (!by) return;
      event.preventDefault();
      moveItem(keys, keys.indexOf(key), keys.indexOf(key) + by);
    };
  }
  if (!keys.length) element('p', 'まだ無い。下の「出す」で、トップの「前回の続き」の下に並ぶ', on);
  for (const key of Object.keys(ITEMS).filter((item) => !keys.includes(item))) {
    const row = addPickRow(off, key);
    const add = button(row, 'pill', () => {
      savePicked([...keys, key]);
      rowOf(key).querySelector('.pill').focus({ preventScroll: true });
    });
    add.textContent = ITEMS[key].later || '出す';
    add.disabled = Boolean(ITEMS[key].later);
    if (!add.disabled) add.setAttribute('aria-label', ITEMS[key].name + 'を出す');
  }
  $('pickKeys').hidden = keys.length < 2;
}

function moveItem(keys, from, to) {
  if (to < 0 || to >= keys.length) return;
  const next = [...keys];
  const [key] = next.splice(from, 1);
  next.splice(to, 0, key);
  savePicked(next);
  const grip = rowOf(key).querySelector('.grip');
  grip.focus({ preventScroll: true });
  grip.scrollIntoView({ block: 'nearest' });
  $('pickSaid').textContent = ITEMS[key].name + '、' + next.length + 'つ中' + (to + 1) + '番目';
}

// 三本線をつまんでいる間、行を指に付いて動かし、ほかの行は空いた所へずらす
function dragRow(event, row, keys) {
  if (event.button !== 0 || keys.length < 2) return;
  event.preventDefault();
  const grip = event.currentTarget;
  const rows = [...$('picked').children];
  const from = rows.indexOf(row);
  const height = row.offsetHeight;
  // 縦画面では画面全体、横画面と Mac では右の列だけが上下に動く
  const scroller = [row.closest('section'), row.closest('.view')].find((box) => getComputedStyle(box).overflowY === 'auto');
  const startY = event.clientY;
  const startScroll = scroller.scrollTop;
  let y = startY;
  let to = from;
  let frame = null;
  grip.setPointerCapture(event.pointerId);
  $('picked').classList.add('dragging');
  row.classList.add('lift');

  const follow = () => {
    // 端まで持っていったら、画面も送る
    const area = scroller.getBoundingClientRect();
    if (y < area.top + 40) scroller.scrollTop -= 6;
    else if (y > area.bottom - 40) scroller.scrollTop += 6;
    const move = Math.min((rows.length - 1 - from) * height, Math.max(-from * height, y - startY + scroller.scrollTop - startScroll));
    to = from + Math.round(move / height);
    rows.forEach((item, i) => {
      const shift = i === from ? move : i > from && i <= to ? -height : i < from && i >= to ? height : 0;
      item.style.transform = shift ? 'translateY(' + shift + 'px)' : '';
    });
    frame = requestAnimationFrame(follow);
  };
  const finish = (done) => {
    cancelAnimationFrame(frame);
    grip.onpointermove = grip.onpointerup = grip.onpointercancel = null;
    $('picked').classList.remove('dragging');
    if (done && to !== from) moveItem(keys, from, to);
    else showPick();
  };
  grip.onpointermove = (next) => { y = next.clientY; };
  grip.onpointerup = () => finish(true);
  grip.onpointercancel = () => finish(false);
  follow();
}

for (const id of ['pickTop', 'pickOpen']) $(id).onclick = openPick;
$('pickDone').onclick = () => {
  if (pickFrom === 'settings') openView('settings');
  else openTop();
};
