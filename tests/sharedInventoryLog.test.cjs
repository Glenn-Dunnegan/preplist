const test = require('node:test');
const assert = require('node:assert/strict');
const { createItem } = require('../prepImport.ts');
const { encodeSharedEvent, replaySharedEvents } = require('../sharedInventoryLog.ts');

const item = { ...createItem('Tomatoes'), id: 'one', unit: 'pans' };
const event = (id, base, changes) => ({ id, base, changes });

test('replays concurrent independent edits without losing either', () => {
  const seed = event('1', [], [item]);
  const first = event('2', [item], [{ ...item, note: 'note' }]);
  const second = event('3', [item], [{ ...item, unit: 'boxes' }]);
  const result = replaySharedEvents([seed, first, second].flatMap(encodeSharedEvent));
  assert.equal(result.items[0].note, 'note');
  assert.equal(result.items[0].unit, 'boxes');
  assert.deepEqual(result.rejected, []);
});

test('preserves both sides of simultaneous conflicting changes', () => {
  const first = { ...item, note: 'first' };
  const second = { ...item, note: 'second' };
  const result = replaySharedEvents([
    event('1', [], [item]), event('2', [item], [first]), event('3', [item], [second]),
  ].flatMap(encodeSharedEvent));
  assert.equal(result.items[0].note, 'first');
  assert.equal(result.rejected[0].event.changes[0].note, 'second');
  assert.equal(result.rejected[0].conflicts[0].remote, 'first');
});

test('deduplicates retries but rejects conflicting IDs and malformed rows', () => {
  const [initial] = encodeSharedEvent(event('1', [], [item]));
  assert.equal(replaySharedEvents([initial, initial]).items.length, 1);
  assert.throws(() => replaySharedEvents([initial, ...encodeSharedEvent(event('1', [], []))]), /change IDs/);
  assert.throws(() => replaySharedEvents([['unexpected', 'data']]), /unrecognized/);
  assert.throws(() => replaySharedEvents([['preplist-event-v1', '{']]), /invalid change/);
  assert.throws(() => replaySharedEvents([['preplist-event-v1', JSON.stringify({ id: 'bad', base: [], changes: [{ id: '1', name: 'incomplete' }] })]]), /invalid inventory item/);
});

test('chunks photos across cells and reports changes too large to share', () => {
  const large = { ...item, photo: 'x'.repeat(80_000) };
  const [row] = encodeSharedEvent(event('1', [], [large]));
  assert.ok(row.length > 2);
  assert.equal(replaySharedEvents([row]).items[0].photo, large.photo);
  assert.throws(() => encodeSharedEvent(event('2', [], [{ ...item, photo: 'x'.repeat(12_000_001) }])), /too large/);
});

test('does not split supplementary Unicode characters across cells', () => {
  const decorated = { ...item, note: '🍅'.repeat(30_000) };
  const [row] = encodeSharedEvent(event('1', [], [decorated]));
  for (const cell of row) {
    assert.doesNotMatch(cell, /[\uD800-\uDBFF]$/);
    assert.doesNotMatch(cell, /^[\uDC00-\uDFFF]/);
  }
  assert.equal(replaySharedEvents([row]).items[0].note, decorated.note);
});

test('shares large changes in retryable parts and ignores unfinished uploads', () => {
  const large = { ...item, photo: 'x'.repeat(1_500_000) };
  const rows = encodeSharedEvent(event('large', [], [large]));
  assert.ok(rows.length > 2);
  assert.deepEqual(replaySharedEvents(rows.slice(0, -1)).items, []);
  const retried = [...rows.slice(0, 3), ...rows];
  assert.equal(replaySharedEvents(retried).items[0].photo, large.photo);
  assert.throws(() => replaySharedEvents([rows[0], rows[rows.length - 1]]), /incomplete committed/);
  const changedPart = [...rows[0]];
  changedPart[4] += 'x';
  assert.throws(() => replaySharedEvents([rows[0], changedPart]), /conflicting change parts|invalid change part/);
});

test('applies interleaved multipart changes only when their commit row appears', () => {
  const large = { ...item, photo: 'x'.repeat(1_100_000) };
  const rows = encodeSharedEvent(event('large', [], [large]));
  const other = { ...item, id: 'two', name: 'Lettuce' };
  const result = replaySharedEvents([rows[0], ...encodeSharedEvent(event('other', [], [other])), ...rows.slice(1)]);
  assert.deepEqual(result.items.map((entry) => entry.name).sort(), ['Lettuce', 'Tomatoes']);
  assert.deepEqual(result.rejected, []);
});
