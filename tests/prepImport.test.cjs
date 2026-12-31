const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPrepList, countForDate, lineCountForDate, localDate, quantity, validTarget, needed, parsePrepList, parseSavedLists, mergePrepList, migrateItems } = require('../prepImport.ts');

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

test('generated lists use the same validated counts and targets as clipboard lists', () => {
  const now = new Date(2026, 11, 31, 12);
  const [item] = migrateItems([{ id: '1', name: 'Tomatoes' }]);
  item.unit = 'pans';
  item.targets[4] = '5';
  item.onHand = '2';
  item.countDate = localDate(now);
  assert.deepEqual(buildPrepList([item], now), { text: 'Prep list - Thursday\n- Tomatoes: 3 pans' });
  item.onHand = '5';
  assert.deepEqual(buildPrepList([item], now), { text: 'Prep list - Thursday\nNothing to prep.' });
  item.countDate = '2026-12-30';
  assert.match(buildPrepList([item], now).error, /on-hand/);
  item.targets[4] = '';
  assert.match(buildPrepList([item], now).error, /Thursday target/);
});

test('saved list history validates snapshots without altering their contents', () => {
  const list = { id: '1', createdAt: '2026-12-31T12:00:00.000Z', text: 'Prep list - Thursday\n- Tomatoes: 3 pans' };
  assert.deepEqual(parseSavedLists([list]), [list]);
  assert.throws(() => parseSavedLists([{ ...list, createdAt: 'invalid' }]));
  assert.throws(() => parseSavedLists({}));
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

test('line counts persist separately and do not affect prep amounts', () => {
  const now = new Date(2026, 11, 31, 12);
  const [item] = migrateItems([{ id: '1', name: 'Tomatoes' }]);
  item.unit = 'pans';
  item.targets[4] = '5';
  item.onHand = '2';
  item.countDate = localDate(now);
  item.onLine = '4';
  item.lineCountDate = localDate(now);
  const [reloaded] = migrateItems([JSON.parse(JSON.stringify(item))]);
  assert.equal(lineCountForDate(reloaded, '2026-12-31'), '4');
  assert.equal(lineCountForDate(reloaded, '2027-01-01'), '');
  assert.deepEqual(buildPrepList([reloaded], now), { text: 'Prep list - Thursday\n- Tomatoes: 3 pans' });
  assert.throws(() => migrateItems([{ ...item, onLine: 4 }]));
});
