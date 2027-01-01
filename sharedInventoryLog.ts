import { migrateItems, type PrepItem } from './prepImport.ts';
import { mergeSharedInventory, type InventoryConflict } from './sharedInventoryMerge.ts';

const MARKER = 'preplist-event-v1';
const PART_MARKER = 'preplist-part-v1';
const COMMIT_MARKER = 'preplist-commit-v1';
const CELL_SIZE = 40_000;
const MAX_INLINE_CHUNKS = 25;
const MAX_PARTS = 400;
const MAX_BYTES = 12_000_000;
export const SHARED_REQUEST_BYTES = 1_000_000;

export type SharedInventoryEvent = {
  id: string;
  base: PrepItem[];
  changes: PrepItem[];
};

export type SharedInventoryLog = {
  items: PrepItem[];
  appliedIds: string[];
  rejected: { event: SharedInventoryEvent; conflicts: InventoryConflict[] }[];
};

function validateItems(value: unknown): PrepItem[] {
  if (!Array.isArray(value)) throw new Error('The shared sheet contains an invalid inventory.');
  for (const item of value) {
    if (typeof item !== 'object' || item === null
      || !('id' in item) || typeof item.id !== 'string' || !item.id
      || !('targets' in item) || !Array.isArray(item.targets) || item.targets.length !== 7
      || !item.targets.every((target: unknown) => typeof target === 'string')
      || !('onLine' in item) || typeof item.onLine !== 'string'
      || !('lineCountDate' in item) || typeof item.lineCountDate !== 'string') {
      throw new Error('The shared sheet contains an invalid inventory item.');
    }
  }
  const items = migrateItems(value);
  if (new Set(items.map((item) => item.id)).size !== items.length) {
    throw new Error('The shared sheet contains duplicate inventory item IDs.');
  }
  return items;
}

export function parseSharedEvent(value: unknown): SharedInventoryEvent {
  if (typeof value !== 'object' || value === null
    || !('id' in value) || typeof value.id !== 'string' || !value.id || value.id.length > 128
    || !('base' in value) || !('changes' in value)) {
    throw new Error('The shared sheet contains an invalid change.');
  }
  return {
    id: value.id,
    base: validateItems(value.base),
    changes: validateItems(value.changes),
  };
}

export function encodeSharedEvent(event: SharedInventoryEvent): string[][] {
  if (!event.id || event.id.length > 128) throw new Error('A shared change must have a valid ID.');
  validateItems(event.base);
  validateItems(event.changes);
  const json = JSON.stringify(event);
  if (new TextEncoder().encode(json).length > MAX_BYTES || json.length > CELL_SIZE * MAX_PARTS) {
    throw new Error('This change is too large for the shared sheet. Remove or reduce large photos before sharing.');
  }
  const chunks: string[] = [];
  for (let offset = 0; offset < json.length;) {
    let end = Math.min(offset + CELL_SIZE, json.length);
    if (end < json.length && json.charCodeAt(end - 1) >= 0xd800 && json.charCodeAt(end - 1) <= 0xdbff
      && json.charCodeAt(end) >= 0xdc00 && json.charCodeAt(end) <= 0xdfff) end--;
    chunks.push(json.slice(offset, end));
    offset = end;
  }
  if (chunks.length > MAX_PARTS) throw new Error('This change is too large for the shared sheet. Remove or reduce large photos before sharing.');
  const inline = [MARKER, ...chunks];
  if (chunks.length <= MAX_INLINE_CHUNKS
    && new TextEncoder().encode(JSON.stringify({ majorDimension: 'ROWS', values: [inline] })).length <= SHARED_REQUEST_BYTES) {
    return [inline];
  }
  return [
    ...chunks.map((chunk, index) => [PART_MARKER, event.id, String(chunks.length), String(index), chunk]),
    [COMMIT_MARKER, event.id, String(chunks.length)],
  ];
}

export function replaySharedEvents(rows: unknown): SharedInventoryLog {
  if (!Array.isArray(rows)) throw new Error('Shared inventory data is invalid.');
  let items: PrepItem[] = [];
  const appliedIds: string[] = [];
  const rejected: SharedInventoryLog['rejected'] = [];
  const seen = new Map<string, string>();
  const parts = new Map<string, { count: number; values: Map<number, string> }>();

  for (const row of rows) {
    if (!Array.isArray(row) || !row.every((cell: unknown) => typeof cell === 'string')) {
      throw new Error('The shared sheet contains an unrecognized or incomplete row.');
    }
    let json: string;
    let expectedId: string | undefined;
    if (row[0] === MARKER && row.length >= 2 && row.length <= MAX_INLINE_CHUNKS + 1) {
      json = row.slice(1).join('');
    } else if (row[0] === PART_MARKER && row.length === 5) {
      const [, id, countText, indexText, content] = row;
      const count = Number(countText);
      const index = Number(indexText);
      if (!id || id.length > 128 || !/^[1-9]\d*$/.test(countText) || !/^(0|[1-9]\d*)$/.test(indexText)
        || !Number.isSafeInteger(count) || count > MAX_PARTS || !Number.isSafeInteger(index) || index >= count
        || !content || content.length > CELL_SIZE) {
        throw new Error('The shared sheet contains an invalid change part.');
      }
      let group = parts.get(id);
      if (!group) {
        group = { count, values: new Map() };
        parts.set(id, group);
      }
      if (group.count !== count || (group.values.has(index) && group.values.get(index) !== content)) {
        throw new Error('The shared sheet contains conflicting change parts.');
      }
      group.values.set(index, content);
      continue;
    } else if (row[0] === COMMIT_MARKER && row.length === 3) {
      const [, id, countText] = row;
      const group = parts.get(id);
      if (!/^[1-9]\d*$/.test(countText) || !group || group.count !== Number(countText) || group.values.size !== group.count) {
        throw new Error('The shared sheet contains an incomplete committed change.');
      }
      json = Array.from({ length: group.count }, (_, index) => group.values.get(index)).join('');
      expectedId = id;
    } else {
      throw new Error('The shared sheet contains an unrecognized or incomplete row.');
    }
    if (new TextEncoder().encode(json).length > MAX_BYTES) throw new Error('The shared sheet contains an oversized change.');
    let value: unknown;
    try {
      value = JSON.parse(json);
    } catch {
      throw new Error('The shared sheet contains an invalid change.');
    }
    const event = parseSharedEvent(value);
    if (expectedId !== undefined && event.id !== expectedId) {
      throw new Error('The shared sheet contains an invalid change.');
    }
    const previous = seen.get(event.id);
    if (previous !== undefined) {
      if (previous !== json) throw new Error('The shared sheet contains conflicting change IDs.');
      continue;
    }
    seen.set(event.id, json);
    const result = mergeSharedInventory(event.base, event.changes, items);
    if (result.conflicts.length) {
      rejected.push({ event, conflicts: result.conflicts });
    } else {
      items = result.items;
      appliedIds.push(event.id);
    }
  }
  return { items, appliedIds, rejected };
}
