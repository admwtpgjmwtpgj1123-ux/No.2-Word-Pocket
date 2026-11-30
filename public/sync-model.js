// Shared reducer: browser optimism and server commits use identical rules.
export function emptyState(words) {
  return { words: structuredClone(words), records: {}, notes: {}, bookmarks: {}, pickups: {}, activity: {} };
}
const own = (object, key) => Object.hasOwn(object, key);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const identifier = value => typeof value === 'string' && value.length > 0 && value.length < 300 && value !== '__proto__';
const ratings = ['remembered','unsure','unknown'];
const levels = ['advanced','ultra','target1900'];
const vocabularyCorrections = {agent:{id:'lag',word:'lag'},lift:{id:'rift',word:'rift'}};
const numberCorrections = {replenish:662,criterion:652,coma:730,analogous:797,etch:650,sinister:691};
const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const inferredCounts = record => {
  if (object(record.counts)) return Object.fromEntries(ratings.map(key => [key, record.counts[key] || 0]));
  const latest = record.rating || (record.known ? 'remembered' : 'unknown');
  return {remembered:latest==='remembered'?1:0,unsure:latest==='unsure'?1:0,unknown:latest==='unknown'?1:0};
};
export function validateState(value) {
  if (!object(value) || !Array.isArray(value.words) || !value.words.length || value.words.length > 10000 || !object(value.records) || !object(value.notes || {}) || !object(value.bookmarks || {}) || !object(value.pickups || {}) || !object(value.activity || {})) throw Error('単語データの形式が正しくありません。');
  const ids = new Set();
  for (const w of value.words) {
    if (!object(w) || !identifier(w.id) || typeof w.word !== 'string' || w.partOfSpeech != null && typeof w.partOfSpeech !== 'string' || !(w.id === w.word.toLowerCase() || w.level === 'target1900' && w.id === `target-${w.word.toLowerCase()}`) || w.level != null && !levels.includes(w.level) || !Number.isSafeInteger(w.number) || w.number < 0 || !Number.isSafeInteger(w.stage) || w.stage < 0 || w.stage > 19 || ids.has(w.id)) throw Error('単語データの形式が正しくありません。');
    ids.add(w.id);
  }
  for (const [id,r] of Object.entries(value.records)) if (!ids.has(id) || !object(r) || typeof r.known !== 'boolean' || r.rating != null && !ratings.includes(r.rating) || !Number.isSafeInteger(r.misses) || r.misses < 0 || r.misses > 1000000000 || r.counts != null && (!object(r.counts) || ratings.some(key => !Number.isSafeInteger(r.counts[key] || 0) || (r.counts[key] || 0) < 0 || (r.counts[key] || 0) > 1000000000))) throw Error('学習履歴の形式が正しくありません。');
  for (const [day,counts] of Object.entries(value.activity || {})) if (!validDay(day) || !object(counts) || !Number.isSafeInteger(counts.tested) || counts.tested < 0 || !Number.isSafeInteger(counts.remembered) || counts.remembered < 0 || counts.remembered > counts.tested) throw Error('学習履歴の形式が正しくありません。');
  for (const [id,note] of Object.entries(value.notes || {})) if (!ids.has(id) || typeof note !== 'string' || note.length > 5000) throw Error('メモは5,000文字以内にしてください。');
  for (const [id,bookmarked] of Object.entries(value.bookmarks || {})) if (!ids.has(id) || bookmarked !== true) throw Error('ブックマークの形式が正しくありません。');
  for (const [id,picked] of Object.entries(value.pickups || {})) if (!ids.has(id) || picked !== true) throw Error('Pickupの形式が正しくありません。');
  return true;
}
export function cleanState(value) {
  validateState(value);
  const cleaned={words:value.words.map(({id,word,stage,number,level,partOfSpeech})=>({id,word,stage,number,level:level || 'advanced',partOfSpeech:partOfSpeech || ''})),records:Object.fromEntries(Object.entries(value.records).map(([id,r])=>[id,{known:r.known,rating:r.rating || (r.known?'remembered':'unknown'),misses:r.misses,counts:inferredCounts(r)}])),notes:{...value.notes},bookmarks:{...value.bookmarks},pickups:{...value.pickups},activity:Object.fromEntries(Object.entries(value.activity || {}).map(([day,counts])=>[day,{tested:counts.tested,remembered:counts.remembered}]))};
  correctVocabulary(cleaned);
  return cleaned;
}
function correctVocabulary(state) {
  for (const [oldId,replacement] of Object.entries(vocabularyCorrections)) {
    const index=state.words.findIndex(word=>word.id===oldId);
    if (index<0) continue;
    if (state.words.some(word=>word.id===replacement.id)) state.words.splice(index,1);
    else state.words[index]={...state.words[index],...replacement};
    if (own(state.records,oldId)) {if (!own(state.records,replacement.id)) state.records[replacement.id]=state.records[oldId];delete state.records[oldId];}
    if (own(state.notes,oldId)) {if (!own(state.notes,replacement.id)) state.notes[replacement.id]=state.notes[oldId];delete state.notes[oldId];}
  }
  for (const [id,number] of Object.entries(numberCorrections)) {
    const word=state.words.find(word=>word.id===id);
    if (word && word.number!==number) word.number=number;
  }
}
export function needsVocabularyCorrection(state) {
  return Object.keys(vocabularyCorrections).some(oldId=>state.words.some(word=>word.id===oldId))
    || Object.entries(numberCorrections).some(([id,number])=>state.words.some(word=>word.id===id&&word.number!==number));
}
export function proficiency(record) {
  if (!record) return { key: 'unlearned', label: '未学習', misses: 0, meter: 0, counts: {remembered:0,unsure:0,unknown:0} };
  const rating = record.rating || (record.known ? 'remembered' : 'unknown');
  const levels = {remembered:{key:'remembered',label:'覚えた'},unsure:{key:'unsure',label:'怪しい'},unknown:{key:'unknown',label:'わからない'}};
  return { ...levels[rating], misses: record.misses, meter: Math.min(record.misses, 10), counts: inferredCounts(record) };
}
export function validateOperation(op) {
  if (!object(op) || typeof op.id !== 'string' || !/^[a-zA-Z0-9_-]{10,100}$/.test(op.id)) throw Error('操作IDが正しくありません。');
  if (['answer','undo','note'].includes(op.type) && !identifier(op.wordId)) throw Error('対象の単語が正しくありません。');
  switch (op.type) {
    case 'answer': if (!['remembered','unsure','unknown'].includes(op.rating) && typeof op.known !== 'boolean' || op.day != null && !validDay(op.day)) throw Error('判定が正しくありません。'); break;
    case 'undo': if (typeof op.target !== 'string' || !/^[a-zA-Z0-9_-]{10,100}$/.test(op.target)) throw Error('取り消す操作が正しくありません。'); break;
    case 'note': if (typeof op.text !== 'string' || op.text.length > 5000) throw Error('メモは5,000文字以内にしてください。'); break;
    case 'bookmark': case 'pickup': if (typeof op.bookmarked !== 'boolean') throw Error('フラグの形式が正しくありません。'); break;
    case 'add': if (!Array.isArray(op.words) || op.words.length > 5000 || op.words.some(w=>typeof w !== 'string' || !identifier(w.toLowerCase()))) throw Error('追加する単語の形式が正しくありません。'); break;
    case 'migrate': case 'restore': validateState(op.state); break;
    case 'correctVocabulary': break;
    case 'catalog': if (!Array.isArray(op.words) || op.words.length > 4000 || op.words.some(w=>!object(w) || !identifier(w.id) || typeof w.word !== 'string' || w.partOfSpeech != null && typeof w.partOfSpeech !== 'string' || !(w.id === w.word.toLowerCase() || w.level === 'target1900' && w.id === `target-${w.word.toLowerCase()}`) || !levels.includes(w.level) || !Number.isSafeInteger(w.number) || !Number.isSafeInteger(w.stage))) throw Error('単語カタログの形式が正しくありません。'); break;
    default: throw Error('対応していない操作です。');
  }
}
export function applyOperation(state, op) {
  validateOperation(op);
  if (['answer','undo','note','bookmark','pickup'].includes(op.type) && !state.words.some(w=>w.id===op.wordId)) return '対象の単語が別の端末で削除されたため、この操作は反映できませんでした。';
  if (op.type === 'answer') {
    const before = own(state.records,op.wordId) ? state.records[op.wordId] : null;
    const rating = op.rating || (op.known ? 'remembered' : 'unknown');
    const points = rating === 'remembered' ? 0 : rating === 'unsure' ? 1 : 2;
    const counts = before ? inferredCounts(before) : {remembered:0,unsure:0,unknown:0};
    counts[rating]++;
    if (op.day) { state.activity ||= {}; const activity = state.activity[op.day] || {tested:0,remembered:0}; activity.tested++; if (rating === 'remembered') activity.remembered++; state.activity[op.day] = activity; }
    state.records[op.wordId] = {known:rating==='remembered',rating,misses:(before?.misses || 0)+points,counts,_answeredOn:op.day || null,_last:op.id,_previous:before?{known:before.known,rating:before.rating,misses:before.misses,counts:inferredCounts(before),_answeredOn:before._answeredOn || null,_last:before._last}:null};
  } else if (op.type === 'undo') {
    const r = state.records[op.wordId];
    if (!r || r._last !== op.target) return 'この単語は別の操作で更新されたため、取り消しませんでした。';
    if (r._answeredOn && state.activity?.[r._answeredOn]) { const activity = state.activity[r._answeredOn]; activity.tested--; if (r.rating === 'remembered') activity.remembered--; if (!activity.tested) delete state.activity[r._answeredOn]; }
    if (r._previous) state.records[op.wordId] = {...r._previous,_last:op.id};
    else delete state.records[op.wordId];
  } else if (op.type === 'note') state.notes[op.wordId] = op.text;
  else if (op.type === 'bookmark') { state.bookmarks ||= {}; if (op.bookmarked) state.bookmarks[op.wordId] = true; else delete state.bookmarks[op.wordId]; }
  else if (op.type === 'pickup') { state.pickups ||= {}; if (op.bookmarked) state.pickups[op.wordId] = true; else delete state.pickups[op.wordId]; }
  else if (op.type === 'add') {
    const ids = new Set(state.words.map(w=>w.id));
    let number = Math.max(...state.words.map(w=>w.number),0);
    for (const word of op.words) if (!ids.has(word.toLowerCase())) {
      state.words.push({id:word.toLowerCase(),word,stage:0,number:++number});ids.add(word.toLowerCase());
    }
  } else if (op.type === 'correctVocabulary') {
    correctVocabulary(state);
  } else if (op.type === 'catalog') {
    const ids = new Set(state.words.map(word => word.id));
    for (const word of op.words) if (!ids.has(word.id)) { state.words.push({...word}); ids.add(word.id); }
  } else if (op.type === 'restore') {
    const restored = cleanState(op.state);
    state.words=restored.words;state.records=restored.records;state.notes=restored.notes;state.bookmarks=restored.bookmarks;state.pickups=restored.pickups;state.activity=restored.activity;
  } else if (op.type === 'migrate') {
    const incoming = cleanState(op.state), ids = new Set(state.words.map(w=>w.id));
    for (const word of incoming.words) if (!ids.has(word.id)) {state.words.push(word);ids.add(word.id);}
    for (const [id,r] of Object.entries(incoming.records)) {
      if (!own(state.records,id)) state.records[id]=r;
      else {
        state.records[id].misses=Math.max(state.records[id].misses,r.misses);
        const currentCounts=inferredCounts(state.records[id]), incomingCounts=inferredCounts(r);
        state.records[id].counts=Object.fromEntries(ratings.map(key=>[key,Math.max(currentCounts[key],incomingCounts[key])]));
      }
    }
    for (const [id,note] of Object.entries(incoming.notes)) if (!own(state.notes,id)) state.notes[id]=note;
    state.bookmarks ||= {};
    for (const id of Object.keys(incoming.bookmarks || {})) state.bookmarks[id] = true;
    state.pickups ||= {};
    for (const id of Object.keys(incoming.pickups || {})) state.pickups[id] = true;
    state.activity ||= {};
    for (const [day,counts] of Object.entries(incoming.activity || {})) {
      const current = state.activity[day] || {tested:0,remembered:0};
      state.activity[day] = {tested:Math.max(current.tested,counts.tested),remembered:Math.max(current.remembered,counts.remembered)};
    }
  }
  validateState(state);
  return null;
}
