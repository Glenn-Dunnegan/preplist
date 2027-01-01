import { migrateItems, type PrepItem } from './prepImport.ts';

export type InventoryState = { items: PrepItem[]; sharedBase: PrepItem[] | null };

export function parseInventory(value: unknown): InventoryState {
  if (Array.isArray(value)) return { items: migrateItems(value), sharedBase: null };
  if (typeof value !== 'object' || value === null || !('version' in value) || value.version !== 1
    || !('items' in value) || !('sharedBase' in value)) {
    throw new Error('Saved inventory is invalid.');
  }
  return {
    items: migrateItems(value.items),
    sharedBase: value.sharedBase === null ? null : migrateItems(value.sharedBase),
  };
}

export function serializeInventory(inventory: InventoryState): string {
  return JSON.stringify(inventory.sharedBase === null ? inventory.items : { version: 1, ...inventory });
}
