const test = require('node:test');
const assert = require('node:assert/strict');
const { createItem } = require('../prepImport.ts');
const { parseInventory, serializeInventory } = require('../inventoryStorage.ts');

test('preserves the original local-only storage format', () => {
  const item = { ...createItem('Tomatoes'), id: 'one' };
  const state = parseInventory([item]);
  assert.equal(state.sharedBase, null);
  assert.ok(Array.isArray(JSON.parse(serializeInventory(state))));
});

test('stores a shared draft and its base together and rejects invalid stored state', () => {
  const item = { ...createItem('Tomatoes'), id: 'one' };
  const state = { items: [{ ...item, note: 'draft' }], sharedBase: [item] };
  const restored = parseInventory(JSON.parse(serializeInventory(state)));
  assert.equal(restored.items[0].note, 'draft');
  assert.equal(restored.sharedBase[0].note, '');
  assert.throws(() => parseInventory({ version: 2, items: [], sharedBase: [] }), /invalid/);
  assert.throws(() => parseInventory({ version: 1, items: [], sharedBase: {} }));
});
