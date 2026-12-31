const test = require('node:test');
const assert = require('node:assert/strict');
const { countForDate, localDate, quantity, validTarget, needed, parsePrepList, mergePrepList, migrateItems } = require('../prepImport.ts');

test('only valid nonnegative amounts are used and prep never goes below zero', () => {
  for (const invalid of ['', '-1', '1e3', '3.1234', 'NaN']) assert.equal(quantity(invalid), null);
  assert.equal(needed('1.2', '0.1'), 1.1);
  assert.equal(needed('2', '3'), 0);
  assert.equal(needed('2', ''), null);
  assert.equal(localDate(new Date(2026, 11, 31)), '2026-12-31');
});

test('daily targets may be left blank, but entered targets must be valid', () => {
  assert.ok(['', ' ', '0', '2.5'].every(validTarget));
  assert.ok(['-1', '1e3', '3.1234'].every((value) => !validTarget(value)));
  assert.equal(needed('', '0'), null);
});

test('photo import parses notes and does not overwrite existing item targets', () => {
  const parsed = parsePrepList('Tomatoes: 2 pans\n- Lettuce\n\n: bad');
  assert.deepEqual(parsed, [{ name: 'Tomatoes', amount: '2 pans' }, { name: 'Lettuce', amount: '' }]);
  const existing = migrateItems([{ id: '1', name: 'tomatoes', amount: 'old amount' }]);
  existing[0].targets[4] = '5';
  const merged = mergePrepList(existing, parsed);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].targets[4], '5');
  assert.equal(merged[0].note, 'old amount');
  assert.equal(merged[1].name, 'Lettuce');
});

test('migration preserves old amounts as notes and rejects damaged data', () => {
  const [item] = migrateItems([{ id: '1', name: 'Tomatoes', amount: '2 pans' }]);
  assert.equal(item.note, '2 pans');
  assert.equal(item.targets.length, 7);
  assert.equal(item.onHand, '');
  item.onHand = '3';
  item.countDate = '2026-12-31';
  assert.equal(countForDate(item, '2026-12-31'), '3');
  assert.equal(countForDate(item, '2027-01-01'), '');
  assert.throws(() => migrateItems([{ id: 'bad' }]));
});

test('migration preserves photos from both legacy and current inventory', () => {
  const [legacy] = migrateItems([{ id: '1', name: 'Tomatoes', amount: '2 pans', photo: 'data:image/jpeg;base64,abc' }]);
  assert.equal(legacy.photo, 'data:image/jpeg;base64,abc');
  legacy.targets[4] = '5';
  const [current] = migrateItems([JSON.parse(JSON.stringify(legacy))]);
  assert.equal(current.photo, legacy.photo);
  assert.equal(current.targets[4], '5');
  assert.throws(() => migrateItems([{ id: '2', name: 'Bad photo', photo: 42 }]));
});
