import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, applyOperation, validateState, proficiency, needsVocabularyCorrection } from '../public/sync-model.js';

const words = [{ id: 'fuel', word: 'fuel', stage: 1, number: 1 }];
const op = (id, fields) => ({ id: id.padEnd(10, 'x'), ...fields });

test('three ratings add zero, one, or two difficulty points and undo the latest answer', () => {
  const state = emptyState(words);
  applyOperation(state, op('answer-one', { type: 'answer', wordId: 'fuel', rating: 'unsure', day: '2026-09-19' }));
  applyOperation(state, op('answer-two', { type: 'answer', wordId: 'fuel', rating: 'unknown', day: '2026-09-19' }));
  const latest = op('answer-three', { type: 'answer', wordId: 'fuel', rating: 'remembered', day: '2026-09-20' });
  applyOperation(state, latest);
  assert.deepEqual({ rating: state.records.fuel.rating, misses: state.records.fuel.misses }, { rating: 'remembered', misses: 3 });
  assert.deepEqual(state.records.fuel.counts, { remembered: 1, unsure: 1, unknown: 1 });
  assert.deepEqual(state.activity, {'2026-09-19':{tested:2,remembered:0},'2026-09-20':{tested:1,remembered:1}});
  applyOperation(state, op('undo-three', { type: 'undo', wordId: 'fuel', target: latest.id }));
  assert.deepEqual({ rating: state.records.fuel.rating, misses: state.records.fuel.misses }, { rating: 'unknown', misses: 3 });
  assert.deepEqual(state.records.fuel.counts, { remembered: 0, unsure: 1, unknown: 1 });
  assert.deepEqual(state.activity, {'2026-09-19':{tested:2,remembered:0}});
});

test('stale undo cannot overwrite a newer answer', () => {
  const state = emptyState(words);
  const first = op('answer-old', { type: 'answer', wordId: 'fuel', known: false });
  applyOperation(state, first);
  applyOperation(state, op('answer-new', { type: 'answer', wordId: 'fuel', known: true }));
  assert.match(applyOperation(state, op('undo-old', { type: 'undo', wordId: 'fuel', target: first.id })), /取り消しません/);
  assert.equal(state.records.fuel.known, true);
});

test('migration merges device histories without counting the same old misses twice', () => {
  const state = emptyState(words);
  applyOperation(state, op('migrate-one', { type: 'migrate', state: { words, records: { fuel: { known: false, misses: 3 } }, notes: { fuel: '燃料' } } }));
  applyOperation(state, op('migrate-two', { type: 'migrate', state: { words, records: { fuel: { known: true, misses: 2 } }, notes: {} } }));
  assert.equal(state.records.fuel.misses, 3);
  assert.equal(state.notes.fuel, '燃料');
  assert.doesNotThrow(() => validateState(state));
});

test('vocabulary correction changes agent and lift while keeping their learning data', () => {
  const oldWords = [{ id: 'agent', word: 'agent', stage: 4, number: 378 }, { id: 'lift', word: 'lift', stage: 6, number: 548 }];
  const state = emptyState(oldWords);
  state.records.agent = { known: false, rating: 'unknown', misses: 4, counts: { remembered: 0, unsure: 0, unknown: 2 } };
  state.notes.lift = '覚え直す';
  applyOperation(state, op('correct-vocabulary', { type: 'correctVocabulary' }));
  assert.deepEqual(state.words.map(({ id, word }) => ({ id, word })), [{ id: 'lag', word: 'lag' }, { id: 'rift', word: 'rift' }]);
  assert.equal(state.records.lag.misses, 4);
  assert.equal(state.notes.rift, '覚え直す');
  assert.doesNotThrow(() => validateState(state));
});

test('vocabulary correction swaps mixed-up catalog numbers without touching learning data', () => {
  const oldWords = [
    { id: 'replenish', word: 'replenish', stage: 7, number: 652 },
    { id: 'criterion', word: 'criterion', stage: 7, number: 662 },
    { id: 'coma', word: 'coma', stage: 8, number: 797 },
    { id: 'analogous', word: 'analogous', stage: 8, number: 730 },
    { id: 'etch', word: 'etch', stage: 7, number: 691 },
    { id: 'sinister', word: 'sinister', stage: 7, number: 650 },
  ];
  const state = emptyState(oldWords);
  state.records.criterion = { known: true, rating: 'remembered', misses: 1, counts: { remembered: 1, unsure: 0, unknown: 0 } };
  assert.equal(needsVocabularyCorrection(state), true);
  applyOperation(state, op('correct-numbers', { type: 'correctVocabulary' }));
  assert.deepEqual(state.words.map(({ id, number }) => ({ id, number })), [
    { id: 'replenish', number: 662 },
    { id: 'criterion', number: 652 },
    { id: 'coma', number: 730 },
    { id: 'analogous', number: 797 },
    { id: 'etch', number: 650 },
    { id: 'sinister', number: 691 },
  ]);
  assert.equal(state.records.criterion.misses, 1);
  assert.equal(needsVocabularyCorrection(state), false);
  assert.doesNotThrow(() => validateState(state));
});

test('catalog operation adds the ultra-advanced words with their level and stage', () => {
  const state = emptyState([{ id: 'fuel', word: 'fuel', stage: 1, number: 1, level: 'advanced' }]);
  applyOperation(state, op('add-ultra-catalog', { type: 'catalog', words: [{ id: 'dichotomy', word: 'dichotomy', stage: 1, number: 1, level: 'ultra' }] }));
  assert.deepEqual(state.words.at(-1), { id: 'dichotomy', word: 'dichotomy', stage: 1, number: 1, level: 'ultra' });
  assert.doesNotThrow(() => validateState(state));
});

test('bookmark is independent from the three learning ratings', () => {
  const state = emptyState(words);
  applyOperation(state, op('bookmark-word', { type: 'bookmark', wordId: 'fuel', bookmarked: true }));
  applyOperation(state, op('answer-bookmarked', { type: 'answer', wordId: 'fuel', rating: 'unknown' }));
  assert.equal(state.bookmarks.fuel, true);
  assert.equal(state.records.fuel.rating, 'unknown');
  applyOperation(state, op('unbookmark-word', { type: 'bookmark', wordId: 'fuel', bookmarked: false }));
  assert.equal(state.bookmarks.fuel, undefined);
});

test('proficiency uses the requested three levels and caps the meter at ten', () => {
  assert.deepEqual(proficiency(), { key: 'unlearned', label: '未学習', misses: 0, meter: 0, counts: {remembered:0,unsure:0,unknown:0} });
  assert.equal(proficiency({ known: true, rating: 'remembered', misses: 7 }).label, '覚えた');
  assert.equal(proficiency({ known: false, rating: 'unsure', misses: 3 }).label, '怪しい');
  assert.equal(proficiency({ known: false, rating: 'unknown', misses: 6 }).label, 'わからない');
  assert.equal(proficiency({ known: false, rating: 'unknown', misses: 14 }).meter, 10);
  assert.deepEqual(proficiency({ known: false, rating: 'unsure', misses: 3 }).counts, { remembered: 0, unsure: 1, unknown: 0 });
});
