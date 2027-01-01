import type { PrepItem } from './prepImport';

type ItemField = 'name' | 'unit' | 'note' | 'photo';
type Value = string | undefined;
type Count = [string, string];

export type InventoryConflict =
  | { itemId: string; field: ItemField | `targets.${number}`; base: Value; local: Value; remote: Value }
  | { itemId: string; field: 'onHand/countDate' | 'onLine/lineCountDate'; base: Count; local: Count; remote: Count }
  | { itemId: string; field: 'item'; base: PrepItem | undefined; local: PrepItem | undefined; remote: PrepItem | undefined };

export type InventoryMerge = { items: PrepItem[]; conflicts: InventoryConflict[] };

const fields: ItemField[] = ['name', 'unit', 'note', 'photo'];

function sameItem(a: PrepItem | undefined, b: PrepItem | undefined): boolean {
  if (!a || !b) return a === b;
  return a.id === b.id && fields.every((field) => a[field] === b[field])
    && a.onHand === b.onHand && a.countDate === b.countDate
    && a.onLine === b.onLine && a.lineCountDate === b.lineCountDate
    && a.targets.length === b.targets.length && a.targets.every((value, index) => value === b.targets[index]);
}

function indexItems(items: PrepItem[]): Map<string, PrepItem> {
  const index = new Map<string, PrepItem>();
  for (const item of items) {
    if (index.has(item.id)) throw new Error(`Duplicate inventory item ID: ${item.id}`);
    index.set(item.id, item);
  }
  return index;
}

function measurementsChanged(a: PrepItem, b: PrepItem): boolean {
  return a.onHand !== b.onHand || a.countDate !== b.countDate
    || a.onLine !== b.onLine || a.lineCountDate !== b.lineCountDate
    || a.targets.length !== b.targets.length || a.targets.some((value, index) => value !== b.targets[index]);
}

/**
 * Conflicts must be resolved before the result is written to shared storage.
 */
export function mergeSharedInventory(base: PrepItem[], local: PrepItem[], remote: PrepItem[]): InventoryMerge {
  const baseById = indexItems(base);
  const localById = indexItems(local);
  const remoteById = indexItems(remote);
  const ids = new Set([...remoteById.keys(), ...localById.keys(), ...baseById.keys()]);
  const items: PrepItem[] = [];
  const conflicts: InventoryConflict[] = [];

  for (const id of ids) {
    const original = baseById.get(id);
    const ours = localById.get(id);
    const theirs = remoteById.get(id);

    if (sameItem(ours, original)) {
      if (theirs) items.push(theirs);
      continue;
    }
    if (sameItem(theirs, original) || sameItem(ours, theirs)) {
      if (ours) items.push(ours);
      continue;
    }
    if (!original || !ours || !theirs) {
      conflicts.push({ itemId: id, field: 'item', base: original, local: ours, remote: theirs });
      if (ours) items.push(ours);
      continue;
    }
    if ((ours.unit !== original.unit && theirs.unit === original.unit && measurementsChanged(theirs, original))
      || (theirs.unit !== original.unit && ours.unit === original.unit && measurementsChanged(ours, original))) {
      conflicts.push({ itemId: id, field: 'item', base: original, local: ours, remote: theirs });
      items.push(ours);
      continue;
    }

    const mergeValue = (field: ItemField | `targets.${number}`, before: Value, mine: Value, other: Value): Value => {
      if (mine === before) return other;
      if (other === before || mine === other) return mine;
      conflicts.push({ itemId: id, field, base: before, local: mine, remote: other });
      return mine;
    };

    const merged: PrepItem = { ...ours, targets: [...ours.targets] };
    for (const field of fields) {
      const value = mergeValue(field, original[field], ours[field], theirs[field]);
      if (field === 'photo') merged.photo = value;
      else if (value !== undefined) merged[field] = value;
      else throw new Error(`Missing inventory field: ${field}`);
    }
    const mergeCount = (field: 'onHand/countDate' | 'onLine/lineCountDate', before: Count, mine: Count, other: Count): Count => {
      const equal = (a: Count, b: Count) => a[0] === b[0] && a[1] === b[1];
      if (equal(mine, before)) return other;
      if (equal(other, before) || equal(mine, other)) return mine;
      conflicts.push({ itemId: id, field, base: before, local: mine, remote: other });
      return mine;
    };
    [merged.onHand, merged.countDate] = mergeCount(
      'onHand/countDate',
      [original.onHand, original.countDate],
      [ours.onHand, ours.countDate],
      [theirs.onHand, theirs.countDate],
    );
    [merged.onLine, merged.lineCountDate] = mergeCount(
      'onLine/lineCountDate',
      [original.onLine, original.lineCountDate],
      [ours.onLine, ours.lineCountDate],
      [theirs.onLine, theirs.lineCountDate],
    );
    if (original.targets.length !== 7 || ours.targets.length !== 7 || theirs.targets.length !== 7) {
      throw new Error(`Invalid targets for inventory item: ${id}`);
    }
    merged.targets = original.targets.map((target, index) => {
      const value = mergeValue(`targets.${index}`, target, ours.targets[index], theirs.targets[index]);
      if (value === undefined) throw new Error(`Missing inventory target: ${id}`);
      return value;
    });
    items.push(merged);
  }

  const names = new Map<string, PrepItem>();
  for (const item of items) {
    const name = item.name.trim().toLowerCase();
    const previous = names.get(name);
    if (name && previous && previous.id !== item.id) {
      conflicts.push({ itemId: item.id, field: 'item', base: undefined, local: item, remote: previous });
    } else {
      names.set(name, item);
    }
  }

  return { items, conflicts };
}
