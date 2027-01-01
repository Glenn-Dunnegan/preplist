const test = require('node:test');
const assert = require('node:assert/strict');
const { createItem } = require('../prepImport.ts');
const { mergeSharedInventory } = require('../sharedInventoryMerge.ts');

function item(id = 'item-1') {
  return { ...createItem('Tomatoes'), id, unit: 'pans' };
}

test('merges independent fields and different daily targets without overwriting either editor', () => {
  const original = item();
  const local = { ...original, note: 'local note', targets: [...original.targets] };
  const remote = { ...original, onHand: '5', targets: [...original.targets] };
  local.targets[1] = '3';
  remote.targets[2] = '7';
  const result = mergeSharedInventory([original], [local], [remote]);
  assert.deepEqual(result.conflicts, []);
  assert.equal(result.items[0].note, 'local note');
  assert.equal(result.items[0].onHand, '5');
  assert.equal(result.items[0].targets[1], '3');
  assert.equal(result.items[0].targets[2], '7');
});

test('reports conflicting changes with both values intact', () => {
  const original = item();
  const local = { ...original, onHand: '2', photo: 'local photo' };
  const remote = { ...original, onHand: '3', photo: 'remote photo' };
  const result = mergeSharedInventory([original], [local], [remote]);
  assert.deepEqual(result.conflicts.map(({ field }) => field), ['photo', 'onHand/countDate']);
  assert.deepEqual(result.conflicts[1], { itemId: original.id, field: 'onHand/countDate', base: ['', ''], local: ['2', ''], remote: ['3', ''] });
  assert.equal(result.items[0].photo, 'local photo');
});

test('does not combine a count from one editor with a date from another', () => {
  const original = { ...item(), onHand: '1', countDate: '2026-12-30' };
  const local = { ...original, onHand: '2' };
  const remote = { ...original, countDate: '2026-12-31' };
  const result = mergeSharedInventory([original], [local], [remote]);
  assert.deepEqual(result.conflicts[0], {
    itemId: original.id,
    field: 'onHand/countDate',
    base: ['1', '2026-12-30'],
    local: ['2', '2026-12-30'],
    remote: ['1', '2026-12-31'],
  });
});

test('reports incompatible unit and measurement edits and duplicate concurrent additions', () => {
  const original = item();
  const local = { ...original, unit: 'boxes' };
  const remote = { ...original, onHand: '5' };
  assert.equal(mergeSharedInventory([original], [local], [remote]).conflicts[0].field, 'item');
  const other = { ...item('item-2'), name: ' tomatoes ' };
  assert.equal(mergeSharedInventory([], [original], [other]).conflicts[0].field, 'item');
});

test('detects edit versus deletion and colliding new IDs', () => {
  const original = item();
  const edited = { ...original, note: 'changed' };
  const deletion = mergeSharedInventory([original], [], [edited]);
  assert.equal(deletion.conflicts[0].field, 'item');
  assert.equal(deletion.conflicts[0].remote.note, 'changed');
  assert.equal(deletion.conflicts[0].local, undefined);
  const collision = mergeSharedInventory([], [original], [edited]);
  assert.equal(collision.conflicts[0].field, 'item');
});

test('accepts identical edits and rejects duplicate item IDs', () => {
  const original = item();
  const edited = { ...original, note: 'same' };
  assert.deepEqual(mergeSharedInventory([original], [edited], [edited]).conflicts, []);
  assert.throws(() => mergeSharedInventory([], [original, original], []), /Duplicate inventory item ID/);
});
