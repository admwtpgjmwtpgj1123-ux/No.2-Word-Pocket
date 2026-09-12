import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, applyOperation, validateState } from '../public/sync-model.js';

const words = [{ id: 'fuel', word: 'fuel', stage: 1, number: 1 }];
const op = (id, fields) => ({ id: id.padEnd(10, 'x'), ...fields });

test('answers accumulate misses, preserve them on known, and undo the latest answer', () => {
  const state = emptyState(words);
  applyOperation(state, op('answer-one', { type: 'answer', wordId: 'fuel', known: false }));
  applyOperation(state, op('answer-two', { type: 'answer', wordId: 'fuel', known: false }));
  const latest = op('answer-three', { type: 'answer', wordId: 'fuel', known: true });
  applyOperation(state, latest);
  assert.deepEqual({ known: state.records.fuel.known, misses: state.records.fuel.misses }, { known: true, misses: 2 });
  applyOperation(state, op('undo-three', { type: 'undo', wordId: 'fuel', target: latest.id }));
  assert.deepEqual({ known: state.records.fuel.known, misses: state.records.fuel.misses }, { known: false, misses: 2 });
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
