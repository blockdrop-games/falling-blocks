const test = require('node:test');
const assert = require('node:assert');
if (!globalThis.crypto) globalThis.crypto = require('node:crypto').webcrypto;
const { Scores, cleanName } = require('./scores.js');

const CONFIG = { projectId: 'p', apiKey: 'k' };

// Stands in for Firestore.
function database() {
  const docs = [];
  const fetcher = async (url, { body }) => {
    const data = JSON.parse(body);
    let result = {};
    if (url.includes(':commit')) {
      docs.push({ name: data.writes[0].update.name, fields: data.writes[0].update.fields });
    } else {
      const { limit } = data.structuredQuery;
      const top = [...docs].sort((a, b) => b.fields.score.integerValue - a.fields.score.integerValue).slice(0, limit);
      result = top.length ? top.map((document) => ({ document })) : [{ readTime: 'now' }];
    }
    return { ok: true, json: async () => result };
  };
  return { docs, fetcher };
}

test('names are cleaned and shortened', () => {
  assert.equal(cleanName('  Anna   B. '), 'Anna B');
  assert.equal(cleanName('<img src=x>'), 'img srcx');
  assert.equal(cleanName('李伟'), '李伟');
  assert.equal(cleanName('ABCDEFGHIJKLM'), 'ABCDEFGHIJ');
  for (const empty of ['', null, '  ', '***']) assert.equal(cleanName(empty), '');
});

test('without settings the feature is off', () => {
  assert.equal(new Scores({ projectId: '', apiKey: '' }).enabled, false);
  assert.equal(new Scores(CONFIG).enabled, true);
});

test('scores are saved and come back in order, ten at most', async () => {
  const { docs, fetcher } = database();
  const s = new Scores(CONFIG, fetcher);
  assert.equal(s.qualifies(100), false, 'not before the list is known');
  assert.deepEqual(await s.load(), []);
  assert.equal(s.qualifies(1), true);
  assert.equal(s.qualifies(0), false);
  for (let i = 1; i <= 12; i++) await s.save(`P${i}`, i * 100, i);
  assert.equal(docs.length, 12);
  await s.load();
  assert.deepEqual(s.list.map((r) => r.score), [1200, 1100, 1000, 900, 800, 700, 600, 500, 400, 300]);
  assert.equal(s.qualifies(300), false);
  assert.equal(s.qualifies(301), true);
  const id = await s.save('Me', 5000, 9);
  await s.load();
  assert.deepEqual(s.list[0], { id, name: 'Me', score: 5000 });
});

test('a refused request is an error', async () => {
  const s = new Scores(CONFIG, async () => ({ ok: false, status: 403 }));
  await assert.rejects(s.load(), /403/);
  await assert.rejects(s.save('A', 1, 0), /403/);
});
