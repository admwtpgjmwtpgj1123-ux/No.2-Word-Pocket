import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../dist/server/index.js';

class Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  first() { return this.db.prepare(this.sql).get(...this.values) || null; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.values) }; }
  async run() { const result = this.db.prepare(this.sql).run(...this.values); return { meta: { changes: Number(result.changes) } }; }
}
class D1 {
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec('CREATE TABLE sync_documents (user_id TEXT PRIMARY KEY NOT NULL, revision INTEGER DEFAULT 0 NOT NULL, state TEXT NOT NULL, last_transaction TEXT DEFAULT \'\' NOT NULL); CREATE TABLE sync_receipts (user_id TEXT NOT NULL, operation_id TEXT NOT NULL, outcome TEXT NOT NULL, PRIMARY KEY(user_id, operation_id));');
  }
  withSession() { return this; }
  prepare(sql) { return new Statement(this.db, sql); }
  async batch(statements) {
    this.db.exec('BEGIN');
    try { const results = []; for (const statement of statements) results.push(await statement.run()); this.db.exec('COMMIT'); return results; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
}
const origin = 'https://word-pocket-direct.ad-mwtpgj-mwtpgj-1123.workers.dev';
const request = (method, user, body, requestOrigin = origin) => new Request(origin + '/api/sync', {
  method, headers: { ...(user ? { 'Cf-Access-Authenticated-User-Email': user } : {}), ...(method === 'POST' ? { 'content-type': 'application/json', origin: requestOrigin } : {}) }, body: body ? JSON.stringify(body) : undefined,
});

test('sync endpoint requires identity and isolates users', async () => {
  const env = { DB: new D1(), PUBLIC_ORIGIN: origin };
  assert.equal((await worker.fetch(request('GET'), env)).status, 401);
  const operation = { id: 'operation-one', type: 'answer', wordId: 'fuel', rating: 'unsure' };
  assert.equal((await worker.fetch(request('POST', 'a@example.com', { operations: [operation] }), env)).status, 200);
  const a = await (await worker.fetch(request('GET', 'a@example.com'), env)).json();
  const b = await (await worker.fetch(request('GET', 'b@example.com'), env)).json();
  assert.equal(a.state.records.fuel.misses, 1);
  assert.equal(b.state.records.fuel, undefined);
});

test('repeated operation id is idempotent and wrong origin is rejected', async () => {
  const env = { DB: new D1(), PUBLIC_ORIGIN: origin };
  const operation = { id: 'operation-repeat', type: 'answer', wordId: 'fuel', rating: 'unsure' };
  const body = { operations: [operation] };
  assert.equal((await worker.fetch(request('POST', 'a@example.com', body, 'https://attacker.example'), env)).status, 403);
  await worker.fetch(request('POST', 'a@example.com', body), env);
  await worker.fetch(request('POST', 'a@example.com', body), env);
  const result = await (await worker.fetch(request('GET', 'a@example.com'), env)).json();
  assert.equal(result.state.records.fuel.misses, 1);
});

test('worker serves the app and blocks writes to asset routes', async () => {
  const env = { DB: new D1() };
  const page = await worker.fetch(new Request(origin + '/'), env);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /クラウド同期/);
  assert.match(html, /maximum-scale=1,user-scalable=no/);
  assert.match(html, /style\.css\?v=96/);
  assert.match(html, /app\.js\?v=96/);
  assert.match(html, /target-words\.js/);
  assert.match(html, /id="testStart"/);
  assert.match(html, /id="testTab"/);
  assert.match(html, /value="example"/);
  assert.match(html, /data-activity-mode="time"/);
  assert.match(html, /unsure-dot/);
  assert.match(html, /unknown-dot/);
  const css = await (await worker.fetch(new Request(origin + '/style.css'), env)).text();
  assert.match(css, /#list \.row-word\{display:block/);
  assert.match(css, /grid-template-columns:minmax\(0,1\.08fr\) minmax\(0,\.92fr\)/);
  const app = await (await worker.fetch(new Request(origin + '/app.js'), env)).text();
  assert.match(app, /heading\.className = 'word-heading'/);
  assert.match(app, /meta\.append\(part\)/);
  assert.match(app, /advanceFromCardTap/);
  assert.match(app, /returnFromCardTap/);
  assert.match(app, /lastCardTapAt/);
  assert.match(app, /gesturestart/);
  assert.doesNotMatch(app, /dataset\.size/);
  assert.match(app, /\$\('activityBars'\)\.dataset\.range/);
  assert.match(app, /\$\{Number\(item\.day\.slice\(5, 7\)\)\}月/);
  assert.match(app, /dataset\.empty/);
  assert.match(app, /quick-definition-pos/);
  assert.match(app, /window\.SEED\?\.find/);
  assert.match(app, /showWordDetails\(quickDefinition, detail, state\.words/);
  assert.doesNotMatch(app, /swipeStartX/);
  assert.equal((await worker.fetch(new Request(origin + '/app.js', { method: 'POST' }), env)).status, 405);
});
