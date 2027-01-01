import { SyncEngine } from './sync-client.js';
import { proficiency } from './sync-model.js';

const $ = id => document.getElementById(id);
const catalogSeed = [...window.SEED, ...(window.TARGET_SEED || [])];
let state = { words: catalogSeed, records: {}, notes: {}, bookmarks: {}, pickups: {} };
let current = null, bag = [], last = null, session = 0, view = 'study', noteTimer = null, renderedWord = null, swipeHistory = [];
const savedCatalogLevel = localStorage.getItem('word-pocket-catalog-level') || 'advanced';
function setCatalogLevel(level) {
  localStorage.setItem('word-pocket-catalog-level', level);
  $('advancedCatalogTab').setAttribute('aria-selected', String(level === 'advanced'));
  $('ultraCatalogTab').setAttribute('aria-selected', String(level === 'ultra'));
  $('targetCatalogTab').setAttribute('aria-selected', String(level === 'target1900'));
  $('catalogBadge').textContent = level === 'target1900' ? 'ターゲット1900' : `英英英単語 · ${level === 'ultra' ? '超上級' : '上級'}`;
  for (const id of ['studyStage','listStage','testStage']) { const select = $(id); if (!select) continue; for (let stage = 11; stage <= 19; stage++) if (!select.querySelector(`option[value="${stage}"]`)) { const option = document.createElement('option'); option.value = String(stage); option.textContent = `ステージ ${stage}`; select.append(option); } }
}
setCatalogLevel(savedCatalogLevel);
for (const id of ['studyStage','mode','scope']) {
  const saved = localStorage.getItem(`word-pocket-${id}`);
  if (saved && [...$(id).options].some(option => option.value === saved)) $(id).value = saved;
}
const savedThreshold = localStorage.getItem('word-pocket-threshold');
if (savedThreshold) $('threshold').value = savedThreshold;
const dateKey = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
const studyTimeKey = 'word-pocket-study-time'; let studyStartedAt = Date.now(), studyTimer;
function studyTimes() { try { return JSON.parse(localStorage.getItem(studyTimeKey) || '{}'); } catch { return {}; } }
function recordStudyTime() { if (document.hidden || view !== 'study') { studyStartedAt = Date.now(); return; } const now = Date.now(), elapsed = Math.min(now - studyStartedAt, 60000); if (elapsed > 0) { const times = studyTimes(), day = dateKey(new Date()); times[day] = (times[day] || 0) + elapsed; localStorage.setItem(studyTimeKey, JSON.stringify(times)); } studyStartedAt = now; }
studyTimer = setInterval(recordStudyTime, 15000); document.addEventListener('visibilitychange', recordStudyTime);
let pullStartY = null;
document.addEventListener('touchstart', event => { if (window.scrollY <= 0) pullStartY = event.touches[0].clientY; }, {passive:true});
document.addEventListener('touchend', event => { if (pullStartY === null) return; const distance = event.changedTouches[0].clientY - pullStartY; pullStartY = null; if (distance > 70 && window.scrollY <= 0) { $('pullSyncStatus').textContent = '【同期中】'; sync.sync(); } }, {passive:true});
for (const gesture of ['gesturestart', 'gesturechange', 'gestureend']) $('card').addEventListener(gesture, event => event.preventDefault(), {passive:false});

async function getDefinitions(id) {
  const detail = window.WORD_DETAILS?.[id];
  if (!detail) throw Error('definition unavailable');
  return detail;
}
function showWordDetails(container, detail, word) {
  container.replaceChildren();
  const partOfSpeech = word?.partOfSpeech || window.SEED?.find(item => item.id === word?.id)?.partOfSpeech;
  if (partOfSpeech) {
    const part = document.createElement('div'); part.className = 'quick-definition-pos'; part.textContent = partOfSpeech; container.append(part);
  }
  for (const [label, value] of [['Meaning', detail?.definition], ['Synonyms', detail?.synonyms], ['Antonyms', detail?.antonyms], ['Example', detail?.example]]) {
    if (!value) continue;
    const paragraph = document.createElement('p'); const strong = document.createElement('strong'); strong.textContent = `${label}: `; paragraph.append(strong, document.createTextNode(value)); container.append(paragraph);
  }
}

function notice(message) { $('notice').textContent = message; }
function setSyncStatus(message, synced) {
  $('syncStatus').textContent = message;
  $('syncStatus').classList.toggle('synced', synced);
  $('retrySync').hidden = synced || message.startsWith('同期中') || message.startsWith('同期を準備');
  if (synced) $('pullSyncStatus').textContent = '';
}

const sync = new SyncEngine(catalogSeed, nextState => {
  const previous = current;
  const known = new Set(nextState.words.map(word => word.id));
  state = {...nextState, words:[...nextState.words, ...catalogSeed.filter(word => !known.has(word.id))]};
  if (!state.words.some(word => word.id === previous)) current = null;
  if (!current) next(); else render();
}, setSyncStatus, notice);

function pool() {
  return state.words.filter(word => {
    if (word.level !== localStorage.getItem('word-pocket-catalog-level')) return false;
    const record = state.records[word.id];
    if ($('studyStage').value !== 'all' && String(word.stage) !== $('studyStage').value) return false;
    if ($('mode').value === 'pickup' && !state.pickups?.[word.id]) return false;
    return $('scope').value === 'weak' ? record && !record.known : $('scope').value === 'new' ? !record : true;
  });
}

const studyPositionKey = 'word-pocket-study-position';
function saveStudyPosition() {
  if (!current) return;
  localStorage.setItem(studyPositionKey, JSON.stringify({level:localStorage.getItem('word-pocket-catalog-level'),stage:$('studyStage').value,mode:$('mode').value,scope:$('scope').value,current,bag:[...bag]}));
}
function restoreStudyPosition() {
  try {
    const saved = JSON.parse(localStorage.getItem(studyPositionKey) || 'null');
    if (!saved || saved.level !== localStorage.getItem('word-pocket-catalog-level') || saved.stage !== $('studyStage').value || saved.mode !== $('mode').value || saved.scope !== $('scope').value || !state.words.some(word => word.id === saved.current)) return false;
    current = saved.current; bag = Array.isArray(saved.bag) ? saved.bag.filter(id => state.words.some(word => word.id === id)) : []; render(); return true;
  } catch { return false; }
}

function next() {
  if (!current && restoreStudyPosition()) return;
  const allowed = pool();
  if ($('mode').value === 'ordered') {
    const currentNumber = state.words.find(word => word.id === current)?.number ?? -1;
    const ordered = [...allowed].sort((a, b) => a.number - b.number);
    current = (ordered.find(word => word.number > currentNumber) || ordered[0])?.id || null;
    render(); return;
  }
  if ($('mode').value === 'priority') {
    const threshold = Number($('threshold').value) || 3;
    const preferred = allowed.filter(word => { const record = state.records[word.id]; return record && !record.known && record.misses >= threshold; });
    const preferredIds = new Set(preferred.map(word => word.id));
    const others = allowed.filter(word => !preferredIds.has(word.id));
    const candidates = preferred.length && (!others.length || Math.random() < .8) ? preferred : others;
    let choices = candidates.filter(word => word.id !== current);
    if (!choices.length) choices = candidates;
    current = choices.length ? choices[Math.floor(Math.random() * choices.length)].id : null;
    render(); return;
  }
  if ($('mode').value === 'example') {
    const allowed = pool(), choices = allowed.filter(word => word.id !== current);
    current = (choices.length ? choices[Math.floor(Math.random() * choices.length)] : allowed[0])?.id || null; render(); return;
  }
  const ids = new Set(allowed.map(word => word.id));
  bag = bag.filter(id => ids.has(id));
  if (!bag.length) {
    bag = allowed.map(word => word.id);
    for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
    if (bag.length > 1 && bag.at(-1) === current) [bag[0], bag[bag.length - 1]] = [bag.at(-1), bag[0]];
  }
  current = bag.pop() || null; render();
}

function stats() {
  const records = state.words.filter(word => word.level === localStorage.getItem('word-pocket-catalog-level')).map(word => state.records[word.id]);
  const count = rating => records.filter(record => record && (record.rating || (record.known ? 'remembered' : 'unknown')) === rating).length;
  $('stats').innerHTML = `<span class="stat-remembered"><b>✓</b><strong>${count('remembered')}</strong></span><span class="stat-unsure"><b>△</b><strong>${count('unsure')}</strong></span><span class="stat-unknown"><b>×</b><strong>${count('unknown')}</strong></span>`;
  const tallies = ['remembered', 'unsure', 'unknown'].map(count), tallySum = tallies.reduce((total, value) => total + value, 0);
  ['bar-remembered', 'bar-unsure', 'bar-unknown'].forEach((name, index) => { $('statsBar').querySelector('.' + name).style.width = tallySum ? `${tallies[index] / tallySum * 100}%` : '0%'; });
  $('statsBar').setAttribute('aria-label', `判定の内訳：覚えた ${tallies[0]}・怪しい ${tallies[1]}・わからない ${tallies[2]}`);
}

function render() {
  stats();
  const word = state.words.find(item => item.id === current), record = state.records[current];
  const exampleMode = $('mode').value === 'example';
  $('word').textContent = word ? (exampleMode ? (window.WORD_DETAILS?.[word.id]?.example || '例文は未登録です。') : word.word) : $('scope').value === 'new' ? 'この範囲は完了です' : '';
  $('word').dataset.exampleMode = String(exampleMode);
  $('word').dataset.empty = String(!word);
  $('word').disabled = !word;
  $('stage').textContent = word ? (word.partOfSpeech ? `${word.partOfSpeech} · ` : '') + (word.stage ? `STAGE ${String(word.stage).padStart(2, '0')}` : '追加した単語') : '';
  $('number').textContent = word ? `No. ${String(word.number).padStart(4, '0')}` : '';
  $('record').textContent = word ? (record ? `${proficiency(record).label} · 苦手度 ${Math.min(record.misses,10)}/10${record.misses>10?'（累計 '+record.misses+'）':''}` : 'まだ学習していない単語') : $('scope').value === 'new' ? '出題範囲を切り替えて学習を続けられます。' : '';
  $('remembered').disabled = $('unsure').disabled = $('unknown').disabled = !word || !sync.ready;
  $('undo').disabled = !last || !sync.ready;
  const bookmarked = Boolean(state.bookmarks?.[current]);
  const picked = Boolean(state.pickups?.[current]);
  $('bookmark').disabled = !word || !sync.ready;
  $('bookmark').setAttribute('aria-pressed', String(bookmarked));
  $('bookmark').setAttribute('aria-label', bookmarked ? 'ブックマーク済み（タップで解除）' : 'ブックマーク');
  $('pickup').disabled = !word || !sync.ready;
  $('pickup').setAttribute('aria-pressed', String(picked));
  $('pickup').setAttribute('aria-label', picked ? 'Pickup済み（タップで解除）' : 'Pickupに追加');
  $('sessionCount').textContent = `今回 ${session} 回回答`;
  saveStudyPosition();
  if (renderedWord !== current) { $('quickDefinition').replaceChildren(); $('quickDefinition').hidden = true; $('word').setAttribute('aria-expanded', 'false'); renderedWord = current; }
  if (view === 'list') renderList();
  if (view === 'progress') renderProgress();
}

function perform(fields) {
  try { notice(''); return sync.perform(fields); }
  catch (error) { notice(error.message); return null; }
}
function answer(rating) {
  if (!current) return;
  const wordId = current, day = dateKey(new Date()), operation = perform({ type: 'answer', wordId, rating, day });
  if (!operation) return;
  const breakdown = JSON.parse(localStorage.getItem('word-pocket-activity-breakdown') || '{}'); const dayCounts = breakdown[day] || {remembered:0,unsure:0,unknown:0}; dayCounts[rating]++; breakdown[day] = dayCounts; localStorage.setItem('word-pocket-activity-breakdown', JSON.stringify(breakdown));
  last = { wordId, operationId: operation.id, bag: [...bag] }; session++; next();
}
$('remembered').onclick = () => answer('remembered');
$('unsure').onclick = () => answer('unsure');
$('unknown').onclick = () => answer('unknown');
$('bookmark').onclick = () => { if (current) perform({ type: 'bookmark', wordId: current, bookmarked: !state.bookmarks?.[current] }); };
$('pickup').onclick = () => { if (current) perform({ type: 'pickup', wordId: current, bookmarked: !state.pickups?.[current] }); };
$('undo').onclick = () => {
  if (!last) return;
  const previous = last;
  if (!perform({ type: 'undo', wordId: previous.wordId, target: previous.operationId })) return;
  current = previous.wordId; bag = previous.bag; session = Math.max(0, session - 1); last = null; render();
};
let cardTapX = null, cardTapY = null;
let lastCardTapAt = 0;
function advanceFromCardTap() {
  if (Date.now() - lastCardTapAt < 280) return;
  lastCardTapAt = Date.now();
  const before = current ? {current, bag:[...bag]} : null;
  next();
  if (before && current !== before.current) swipeHistory.push(before);
}
function returnFromCardTap() {
  if (Date.now() - lastCardTapAt < 280) return;
  lastCardTapAt = Date.now();
  if (!swipeHistory.length) return;
  const previous = swipeHistory.pop(); current = previous.current; bag = previous.bag; render();
}
$('card').addEventListener('pointerdown', event => {
  if (event.button !== 0 || event.target.closest('#word, #bookmark, #pickup')) return;
  cardTapX = event.clientX; cardTapY = event.clientY;
}, {passive:true});
$('card').addEventListener('pointerup', event => {
  if (cardTapX == null || event.target.closest('#word, #bookmark, #pickup')) { cardTapX = cardTapY = null; return; }
  const startX = cardTapX, startY = cardTapY; cardTapX = cardTapY = null;
  if (Math.hypot(event.clientX - startX, event.clientY - startY) > 12) return;
  const rect = $('card').getBoundingClientRect();
  if (event.clientX < rect.left + rect.width / 2) returnFromCardTap(); else advanceFromCardTap();
}, {passive:true});
$('card').addEventListener('pointercancel', () => { cardTapX = cardTapY = null; }, {passive:true});
$('card').addEventListener('touchend', event => {
  if (event.target.closest('#bookmark, #pickup')) return;
  const now = Date.now();
  if (now - lastCardTapAt < 350) event.preventDefault();
  lastCardTapAt = now;
}, {passive:false});
$('scope').onchange = () => { localStorage.setItem('word-pocket-scope', $('scope').value); bag = []; last = null; if ($('mode').value === 'ordered') current = null; next(); };
$('studyStage').onchange = () => { localStorage.setItem('word-pocket-studyStage', $('studyStage').value); bag = []; last = null; if ($('mode').value === 'ordered') current = null; next(); };
$('advancedCatalogTab').onclick = () => { setCatalogLevel('advanced'); bag = []; last = null; current = null; render(); next(); };
$('ultraCatalogTab').onclick = () => { setCatalogLevel('ultra'); bag = []; last = null; current = null; next(); };
$('targetCatalogTab').onclick = () => { setCatalogLevel('target1900'); bag = []; last = null; current = null; next(); };
$('mode').onchange = () => { localStorage.setItem('word-pocket-mode', $('mode').value); $('priorityOptions').hidden = $('mode').value !== 'priority'; bag = []; last = null; if ($('mode').value === 'ordered') current = null; next(); };
$('threshold').onchange = () => { $('threshold').value = String(Math.max(1, Math.min(10, Math.round(Number($('threshold').value) || 3)))); localStorage.setItem('word-pocket-threshold', $('threshold').value); bag = []; last = null; next(); };
$('priorityOptions').hidden = $('mode').value !== 'priority';

function navigate(name) {
  recordStudyTime();
  view = name;
  for (const candidate of ['study', 'list', 'progress', 'test', 'conversation']) { $(candidate).hidden = candidate !== name; $(candidate + 'Tab').removeAttribute('aria-current'); }
  $(name + 'Tab').setAttribute('aria-current', 'page');
  $('listCount').hidden = name !== 'list';
  if (name === 'list') renderList();
  if (name === 'progress') renderProgress();
  if (name === 'test') renderTest();
  if (name === 'conversation') renderConversation();
}
for (const name of ['study', 'list', 'progress', 'test', 'conversation']) $(name + 'Tab').onclick = () => navigate(name);
const navOrder = ['study', 'list', 'progress', 'test', 'conversation']; let navTouchX = null;
$('nav').addEventListener('touchstart', event => { navTouchX = event.changedTouches[0].clientX; }, {passive:true});
$('nav').addEventListener('touchend', event => { if (navTouchX === null) return; const delta = event.changedTouches[0].clientX - navTouchX; navTouchX = null; if (Math.abs(delta) < 45) return; const index = navOrder.indexOf(view), nextIndex = delta < 0 ? index + 1 : index - 1; if (nextIndex >= 0 && nextIndex < navOrder.length) navigate(navOrder[nextIndex]); }, {passive:true});

function renderProgress() {
  const stages = Array.from({length:localStorage.getItem('word-pocket-catalog-level') === 'target1900' ? 19 : 10}, (_, index) => {
    const stage = index + 1, words = state.words.filter(word => word.level === localStorage.getItem('word-pocket-catalog-level') && word.stage === stage);
    const understood = words.filter(word => proficiency(state.records[word.id]).key === 'remembered').length;
    return {stage, total:words.length, understood, percent:words.length ? Math.round(understood / words.length * 100) : 0};
  });
  const totals = stages.reduce((sum, item) => ({understood:sum.understood + item.understood, total:sum.total + item.total}), {understood:0,total:0});
  const overall = totals.total ? Math.round(totals.understood / totals.total * 100) : 0;
  $('overallProgress').textContent = `全体 ${overall}%`;
  $('progressBars').replaceChildren(); $('progressDetails').replaceChildren();
  for (const item of stages) {
    const column = document.createElement('div'); column.className = 'chart-column';
    const value = document.createElement('strong'); value.textContent = `${item.percent}%`;
    const track = document.createElement('div'); track.className = 'chart-track';
    const fill = document.createElement('span'); fill.className = item.percent < 50 ? 'low' : item.percent < 80 ? 'mid' : 'high'; fill.style.height = `${item.percent}%`; track.append(fill);
    const label = document.createElement('span'); label.textContent = `S${item.stage}`;
    column.append(track, label, value); $('progressBars').append(column);
    const detail = document.createElement('div'); detail.className = 'progress-detail'; detail.textContent = `Stage ${item.stage}　${item.understood}/${item.total} 語　${item.percent}%`; $('progressDetails').append(detail);
  }
  renderActivity();
}

let activityWeekOffset = 0;
let activityMode = localStorage.getItem('word-pocket-activity-mode') || 'results';
function renderActivityMode() {
  document.querySelectorAll('[data-activity-mode]').forEach(button => button.classList.toggle('active', button.dataset.activityMode === activityMode));
  const legend = document.querySelector('.activity-legend');
  legend.innerHTML = activityMode === 'time' ? '<span><i class="time-dot"></i>学習時間</span><strong id="activitySummary"></strong>' : '<span><i class="tested-dot"></i>回答</span><span><i class="remembered-dot"></i>覚えた</span><span><i class="unsure-dot"></i>怪しい</span><span><i class="unknown-dot"></i>わからない</span><strong id="activitySummary"></strong>';
}
function renderActivity() {
  const days = Number($('activityRange').value), today = new Date(), entries = [];
  if (days === 7) today.setDate(today.getDate() + activityWeekOffset * 7);
  for (let offset = days - 1; offset >= 0; offset--) {
    const date = new Date(today); date.setDate(today.getDate() - offset);
    const day = dateKey(date), counts = state.activity?.[day] || {tested:0,remembered:0}, breakdown = JSON.parse(localStorage.getItem('word-pocket-activity-breakdown') || '{}')[day] || {};
    entries.push({day, label:days === 7 ? `${date.getMonth()+1}/${date.getDate()} ${['日','月','火','水','木','金','土'][date.getDay()]}` : `${date.getMonth()+1}/${date.getDate()}`, minutes:Math.round((studyTimes()[day] || 0) / 60000), ...counts, ...breakdown});
  }
  const maximum = Math.max(1, ...(activityMode === 'time' ? entries.map(item => item.minutes) : entries.map(item => item.tested)));
  $('activityBars').replaceChildren();
  $('activityBars').dataset.range = String(days);
  $('activityBars').classList.remove('activity-slide'); void $('activityBars').offsetWidth; $('activityBars').classList.add('activity-slide');
  for (const [index, item] of entries.entries()) {
    const column = document.createElement('div'); column.className = 'activity-column';
    const bars = document.createElement('div'); bars.className = 'activity-bars'; bars.setAttribute('aria-label', `${item.day}: 学習 ${item.minutes} 分、回答 ${item.tested} 回（覚えた ${item.remembered}・怪しい ${item.unsure || 0}・わからない ${item.unknown || 0}）`); bars.title = `${item.day}: 学習 ${item.minutes}分`;
    if (activityMode === 'time') { const segment = document.createElement('span'); segment.className = 'time-bar'; segment.style.height = `${item.minutes / maximum * 100}%`; bars.append(segment); }
    else for (const [key, className] of [['remembered','remembered-bar'],['unsure','unsure-bar'],['unknown','unknown-bar']]) { const segment = document.createElement('span'); segment.className = className; segment.style.height = `${(item[key] || 0) / maximum * 100}%`; bars.append(segment); }
    const label = document.createElement('small');
    label.textContent = days === 7 ? item.label : days === 30 && (index === 0 || new Date(`${item.day}T00:00:00`).getDate() === 1) ? `${Number(item.day.slice(5, 7))}月` : days !== 30 && (index === 0 || index === entries.length - 1 || index % 15 === 0) ? item.label : '';
    column.append(bars, label); $('activityBars').append(column);
  }
  const totals = entries.reduce((sum, item) => ({tested:sum.tested + item.tested, remembered:sum.remembered + item.remembered}), {tested:0,remembered:0});
  const totalMinutes = entries.reduce((sum, item) => sum + item.minutes, 0);
  $('activitySummary').textContent = activityMode === 'time' ? `${days}日間：学習 ${totalMinutes}分` : `${days}日間：回答 ${totals.tested} 回・覚えた ${totals.remembered} 回`;
  let cumulative = 0; const cumulativeValues = entries.map(item => (cumulative += item.remembered || 0)); const cumulativeMaximum = Math.max(1, ...cumulativeValues); const line = $('cumulativeBars'); line.replaceChildren(); line.className = 'activity-line-chart';
  const width = 1000, height = 180, padX = 18, padY = 16, plotW = width - padX * 2, plotH = height - padY * 2;
  const points = cumulativeValues.map((value, index) => `${padX + (entries.length === 1 ? plotW / 2 : index / (entries.length - 1) * plotW)},${height - padY - value / cumulativeMaximum * plotH}`);
  const scale = document.createElement('div'); scale.className = 'cumulative-scale'; scale.innerHTML = `<span>${cumulativeMaximum}</span><span>${Math.round(cumulativeMaximum / 2)}</span><span>0</span>`; line.append(scale);
  const chartBody = document.createElement('div'); chartBody.className = 'cumulative-chart-body'; const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', `0 0 ${width} ${height}`); svg.setAttribute('preserveAspectRatio', 'none');
  const polyline = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); polyline.setAttribute('points', points.join(' ')); polyline.setAttribute('class', 'cumulative-line'); svg.append(polyline);
  cumulativeValues.forEach((value, index) => { const point = points[index].split(','); const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); circle.setAttribute('cx', point[0]); circle.setAttribute('cy', point[1]); circle.setAttribute('r', '4'); circle.setAttribute('class', 'cumulative-point'); circle.setAttribute('aria-label', `${entries[index].day}: 累積 ${value} 語`); svg.append(circle); }); chartBody.append(svg);
  const labels = document.createElement('div'); labels.className = 'cumulative-week-labels'; entries.forEach(item => { const date = new Date(`${item.day}T00:00:00`); const thursday = new Date(date); thursday.setDate(date.getDate() + (4 - (date.getDay() || 7))); const yearStart = new Date(thursday.getFullYear(), 0, 1); const week = Math.ceil((((thursday - yearStart) / 86400000) + 1) / 7); const label = document.createElement('small'); label.textContent = date.getDay() === 1 ? `Wk${week}` : ''; labels.append(label); }); chartBody.append(labels); line.append(chartBody);
}
$('activityRange').onchange = () => { activityWeekOffset = 0; renderActivity(); };
document.querySelectorAll('[data-activity-mode]').forEach(button => button.onclick = () => { activityMode = button.dataset.activityMode; localStorage.setItem('word-pocket-activity-mode', activityMode); renderActivityMode(); renderActivity(); });
renderActivityMode();
let testCurrent = null;
function testLog() { try { return JSON.parse(localStorage.getItem('word-pocket-tests') || '{}'); } catch { return {}; } }
function testSession() { try { return JSON.parse(localStorage.getItem('word-pocket-test-session') || 'null'); } catch { return null; } }
function renderTest() {
  const stage = Number($('testStage').value), words = state.words.filter(word => word.level === localStorage.getItem('word-pocket-catalog-level') && word.stage === stage).sort((a,b)=>a.number-b.number); const log = testLog();
  const session = testSession(), active = session?.stage === stage;
  if (active && session.current && words.some(word => word.id === session.current)) testCurrent = session.current; else if (!testCurrent || !words.some(word => word.id === testCurrent)) testCurrent = words[0]?.id || null;
  $('testStart').textContent = active ? 'テストを続きから再開' : 'テストを開始'; $('testCard').hidden = !active; document.querySelector('.test-answers').hidden = !active;
  const word = words.find(item => item.id === testCurrent); $('testCard').textContent = active ? (word ? word.word : 'このステージに単語がありません') : '開始ボタンを押すとテストを開始します'; $('testProgress').textContent = active ? `ステージ ${stage}・${words.findIndex(item => item.id === testCurrent) + 1} / ${words.length} 語` : '';
  const dates = [...new Set(words.flatMap(word => Object.keys(log[word.id] || {})))].sort(); const table = $('testTable'); table.replaceChildren(); if (!dates.length) { table.textContent = 'まだテスト記録がありません。'; return; }
  const header = document.createElement('div'); header.className = 'test-row test-header'; header.innerHTML = `<strong>単語</strong>${dates.map(date=>`<span>${date.slice(5)}</span>`).join('')}`; table.append(header);
  for (const word of words) { const row = document.createElement('div'); row.className = 'test-row'; row.innerHTML = `<strong>${word.word}</strong>${dates.map(date=>`<span>${log[word.id]?.[date] === 'remembered' ? '✓' : log[word.id]?.[date] === 'unsure' ? '△' : log[word.id]?.[date] === 'unknown' ? '×' : '—'}</span>`).join('')}`; table.append(row); }
}
$('testStage').onchange = () => { testCurrent = null; renderTest(); };
$('testStart').onclick = () => { const stage = Number($('testStage').value), words = state.words.filter(word => word.level === localStorage.getItem('word-pocket-catalog-level') && word.stage === stage).sort((a,b)=>a.number-b.number); testCurrent = testCurrent && words.some(word=>word.id===testCurrent) ? testCurrent : words[0]?.id; localStorage.setItem('word-pocket-test-session', JSON.stringify({stage,current:testCurrent,startedAt:dateKey(new Date())})); renderTest(); };
document.querySelectorAll('[data-test-rating]').forEach(button => button.onclick = () => { if (!testCurrent) return; const log = testLog(), day = dateKey(new Date()); log[testCurrent] ||= {}; log[testCurrent][day] = button.dataset.testRating; localStorage.setItem('word-pocket-tests', JSON.stringify(log)); const words = state.words.filter(word => word.level === localStorage.getItem('word-pocket-catalog-level') && word.stage === Number($('testStage').value)).sort((a,b)=>a.number-b.number), index = words.findIndex(word => word.id === testCurrent); testCurrent = words[index + 1]?.id || words[0]?.id; localStorage.setItem('word-pocket-test-session', JSON.stringify({stage:Number($('testStage').value),current:testCurrent,startedAt:testSession()?.startedAt || dateKey(new Date())})); renderTest(); });
let activityTouchX = null;
$('activityBars').addEventListener('touchstart', event => { if (Number($('activityRange').value) === 7) activityTouchX = event.touches[0].clientX; }, {passive:true});
$('activityBars').addEventListener('touchend', event => { if (activityTouchX === null) return; const delta = event.changedTouches[0].clientX - activityTouchX; activityTouchX = null; if (Math.abs(delta) < 45) return; activityWeekOffset += delta < 0 ? -1 : 1; renderActivity(); }, {passive:true});
const appMain = document.querySelector('main'); let pagePointer = null;
appMain.addEventListener('pointerdown', event => {
  if (event.pointerType !== 'touch' || event.target.closest('nav, #word, #bookmark, #pickup, .answers, .activity-chart, select, input')) return;
  pagePointer = { id:event.pointerId, x:event.clientX, y:event.clientY, section:$(view) };
  appMain.setPointerCapture(event.pointerId);
});
appMain.addEventListener('pointermove', event => {
  if (!pagePointer || event.pointerId !== pagePointer.id) return;
  const deltaX = event.clientX - pagePointer.x, deltaY = event.clientY - pagePointer.y;
  if (Math.abs(deltaX) <= Math.abs(deltaY)) return;
  pagePointer.section.style.transition = 'none';
  pagePointer.section.style.transform = `translateX(${deltaX * .35}px)`;
  pagePointer.section.style.opacity = String(Math.max(.65, 1 - Math.abs(deltaX) / 500));
});
function finishPageSwipe(event) {
  if (!pagePointer || event.pointerId !== pagePointer.id) return;
  const gesture = pagePointer, deltaX = event.clientX - gesture.x, deltaY = event.clientY - gesture.y;
  pagePointer = null; gesture.section.style.transform = ''; gesture.section.style.opacity = ''; gesture.section.style.transition = '';
  if (Math.abs(deltaX) < 45 || Math.abs(deltaX) <= Math.abs(deltaY)) return;
  const pages = ['study','list','progress'], index = pages.indexOf(view), nextIndex = deltaX < 0 ? index + 1 : index - 1;
  if (nextIndex < 0 || nextIndex >= pages.length) return;
  appMain.classList.remove('page-swipe-left','page-swipe-right'); void appMain.offsetWidth;
  appMain.classList.add(deltaX < 0 ? 'page-swipe-left' : 'page-swipe-right'); navigate(pages[nextIndex]);
}
appMain.addEventListener('pointerup', finishPageSwipe);
appMain.addEventListener('pointercancel', event => { if (pagePointer?.id === event.pointerId) { pagePointer.section.style.transform = ''; pagePointer.section.style.opacity = ''; pagePointer.section.style.transition = ''; pagePointer = null; } });

function renderList() {
  const query = $('search').value.trim().toLowerCase(), filter = $('filter').value;
  const words = state.words.filter(word => {
    if (word.level !== localStorage.getItem('word-pocket-catalog-level')) return false;
    const record = state.records[word.id];
    return ($('listStage').value === 'all' || String(word.stage) === $('listStage').value) && word.word.toLowerCase().includes(query)
      && (filter === 'all' || filter === 'remembered' && proficiency(record).key === 'remembered' || filter === 'unsure' && proficiency(record).key === 'unsure' || filter === 'unknown' && proficiency(record).key === 'unknown' || filter === 'new' && !record || filter === 'bookmarked' && state.bookmarks?.[word.id]);
  }).sort((a, b) => $('sort').value === 'alpha' ? a.word.localeCompare(b.word) : $('sort').value === 'number' ? a.number - b.number : (state.records[b.id]?.misses || 0) - (state.records[a.id]?.misses || 0) || a.number - b.number);
  $('listCount').textContent = `${words.length} 語`; $('rows').replaceChildren();
  for (const word of words) {
    const record = state.records[word.id], level = proficiency(record), row = document.createElement('div'); row.className = 'row';
    const left = document.createElement('div'), heading = document.createElement('div'), title = document.createElement('strong');
    left.className = 'row-word';
    heading.className = 'word-heading'; title.textContent = word.word; heading.append(title);
    const meta = document.createElement('span'); meta.className = 'word-meta';
    const partOfSpeech = word.partOfSpeech || window.SEED?.find(item => item.id === word.id)?.partOfSpeech;
    if (partOfSpeech) { const part = document.createElement('span'); part.className = 'part-of-speech'; part.textContent = partOfSpeech; meta.append(part); }
    const wordNumber = document.createElement('span'); wordNumber.className = 'word-number'; wordNumber.textContent = `No. ${String(word.number).padStart(2, '0')}`; meta.append(wordNumber); heading.append(meta);
    const meaning = document.createElement('span'), detail = window.WORD_DETAILS?.[word.id];
    meaning.className = 'word-meaning'; meaning.textContent = detail ? [detail.definition, detail.synonyms ? `≒ ${detail.synonyms}` : '', detail.antonyms ? `↔︎ ${detail.antonyms}` : ''].filter(Boolean).join('\n') : 'English definition unavailable';
    left.append(heading, meaning);
    const right = document.createElement('div'); right.className = `proficiency ${level.key}`;
    const summary = document.createElement('div'), label = document.createElement('strong'), count = document.createElement('span');
    summary.className = 'proficiency-summary'; label.className = 'proficiency-label'; label.textContent = level.label;
    count.className = 'difficulty-count'; count.textContent = `${level.meter}/10`; summary.append(label, count);
    const ratingCounts = document.createElement('div'); ratingCounts.className = 'rating-counts';
    ratingCounts.innerHTML = `<span class="remembered">✓ ${level.counts.remembered}</span><span class="unsure">△ ${level.counts.unsure}</span><span class="unknown">× ${level.counts.unknown}</span>`;
    const meter = document.createElement('div'); meter.className = 'mistake-meter'; meter.setAttribute('role', 'progressbar'); meter.setAttribute('aria-label', `${word.word}の苦手度`); meter.setAttribute('aria-valuemin', '0'); meter.setAttribute('aria-valuemax', '10'); meter.setAttribute('aria-valuenow', String(level.meter)); meter.setAttribute('aria-valuetext', `苦手度 ${level.meter}/10、累計${level.misses}ポイント`);
    const fill = document.createElement('span'); fill.style.width = `${level.meter * 10}%`; meter.append(fill);
    const answerCount = document.createElement('span'); answerCount.className = 'answer-count'; const counts = record?.counts || {}; answerCount.textContent = `回答 ${Object.values(counts).reduce((sum, value) => sum + (Number(value) || 0), 0)}回`;
    const scale = document.createElement('div'); scale.className = 'meter-scale'; scale.innerHTML = '<span>0</span><span>10+</span>';
    const listDefinition = document.createElement('div'); listDefinition.className = 'list-definition'; listDefinition.textContent = detail?.example || '例文は未登録です。';
    const bookmark = document.createElement('span'); bookmark.className = 'row-bookmark'; bookmark.textContent = state.bookmarks?.[word.id] ? '★' : ''; bookmark.setAttribute('aria-label', state.bookmarks?.[word.id] ? 'ブックマーク済み' : '');
    right.append(bookmark, ratingCounts, meter, answerCount, summary, scale, listDefinition); row.append(left, right); $('rows').append(row);
  }
  if (!words.length) $('rows').textContent = '該当する単語はありません。';
}
for (const id of ['search', 'filter', 'sort', 'listStage']) $(id).addEventListener(id === 'search' ? 'input' : 'change', renderList);

function parseMarkdown(text) {
  const words = [];
  for (const line of text.split(/\r?\n/)) {
    let word = '';
    if (line.trim().startsWith('|')) { const cells = line.split('|').map(cell => cell.trim()); if (/^\d+$/.test(cells[1])) word = cells[2] || ''; else continue; }
    else { word = line.replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+)/, '').trim(); if (!/^[a-zA-Z][a-zA-Z '\-’]*$/.test(word)) continue; }
    if (word && word.length < 300) words.push(word);
  }
  return words;
}
$('word').onclick = async () => {
  const quickDefinition = $('quickDefinition');
  if (!quickDefinition.hidden) {
    quickDefinition.hidden = true; $('word').setAttribute('aria-expanded', 'false'); return;
  }
  const id = current; if (!id) return;
  quickDefinition.hidden = false; $('word').setAttribute('aria-expanded', 'true'); quickDefinition.textContent = '読み込み中…';
  try {
    const detail = await getDefinitions(id); if (current !== id) return;
    showWordDetails(quickDefinition, detail, state.words.find(word => word.id === id));
  } catch { if (current === id) quickDefinition.textContent = 'この単語の英語説明はまだ登録されていません。'; }
};

$('retrySync').onclick = () => sync.sync();
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync.sync(); });
window.addEventListener('online', () => sync.sync());
setInterval(() => { if (!document.hidden) sync.sync(); }, 30000);

if (document.modelContext?.registerTool) try {
  Promise.resolve(document.modelContext.registerTool({
    name: 'get_vocabulary_progress', description: '現在の単語別の理解度と累積の未習得回数を取得する。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, untrustedContentHint: false },
    execute(input) { if (!input || Object.keys(input).length) throw Error('入力は空のオブジェクトにしてください。'); return { total: state.words.length, records: state.records }; },
  })).catch(() => {});
} catch {}

render(); sync.sync();

let conversationWordId = null;
function conversationPool(){return state.words.filter(word=>word.level===localStorage.getItem('word-pocket-catalog-level')&&(state.pickups?.[word.id]||(state.records[word.id]&&!state.records[word.id].known))).sort(()=>Math.random()-.5);}
function renderConversation(){const pool=conversationPool();if(!conversationWordId||!pool.some(word=>word.id===conversationWordId))conversationWordId=pool[0]?.id||state.words.find(word=>word.level===localStorage.getItem('word-pocket-catalog-level'))?.id;const word=state.words.find(item=>item.id===conversationWordId);$('conversationWord').textContent=word?.word||'単語がありません';$('conversationPrompt').textContent=word?`「${word.word}」を使って、仕事や日常について1文で話してください。`:'Pickupまたは学習済みの単語を登録してください。';$('conversationAnswer').value='';$('conversationModel').hidden=true;}
 $('conversationNext').onclick=()=>{const choices=conversationPool().filter(word=>word.id!==conversationWordId);conversationWordId=(choices[0]||conversationPool()[0])?.id||null;renderConversation();};$('conversationCheck').onclick=()=>{const word=state.words.find(item=>item.id===conversationWordId);if(!word)return;const detail=window.WORD_DETAILS?.[word.id];$('conversationModel').hidden=false;$('conversationModel').innerHTML=`<strong>模範例文</strong><p>${detail?.example||'この単語を使った例文は未登録です。'}</p><p class="muted">入力した英文を声に出して読み、自然に言えるか確認しましょう。</p>`;};
