export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export type ImportedItem = { name: string; amount: string };
export type SavedList = { id: string; createdAt: string; text: string };
export type PrepItem = {
  id: string;
  name: string;
  unit: string;
  targets: string[];
  onHand: string;
  countDate: string;
  onLine: string;
  lineCountDate: string;
  note: string;
  photo?: string;
};

export function localDate(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function quantity(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d{1,3})?$/.test(trimmed)) return null;
  const number = Number(trimmed);
  return Number.isFinite(number) && number <= 1_000_000_000 ? number : null;
}

export function validTarget(value: string): boolean {
  return value.trim() === '' || quantity(value) !== null;
}

export function needed(target: string, onHand: string): number | null {
  const targetNumber = quantity(target);
  const onHandNumber = quantity(onHand);
  if (targetNumber === null || onHandNumber === null) return null;
  return Math.max(0, Math.round((targetNumber - onHandNumber) * 1000) / 1000);
}

export function countForDate(item: PrepItem, date: string): string {
  return item.countDate === date ? item.onHand : '';
}

export function lineCountForDate(item: PrepItem, date: string): string {
  return item.lineCountDate === date ? item.onLine : '';
}

export function buildPrepList(items: PrepItem[], now: Date): { text: string } | { error: string } {
  const today = localDate(now);
  const day = now.getDay();
  if (!items.length) return { error: 'Add items before making a prep list.' };
  if (items.some((item) => !item.unit.trim() || quantity(item.targets[day]) === null)) {
    return { error: `Set a unit and ${DAYS[day]} target for every item before copying or saving.` };
  }
  const missingCounts = items.filter((item) => item.countDate !== today || quantity(item.onHand) === null);
  if (missingCounts.length) {
    return { error: `Check the on-hand amount for every item before copying or saving (${missingCounts.length} remaining).` };
  }
  const lines = items.flatMap((item) => {
    const amount = needed(item.targets[day], item.onHand);
    return amount !== null && amount > 0 ? [`- ${item.name}: ${amount} ${item.unit}`] : [];
  });
  return { text: lines.length ? `Prep list - ${DAYS[day]}\n${lines.join('\n')}` : `Prep list - ${DAYS[day]}\nNothing to prep.` };
}

export function parseSavedLists(value: unknown): SavedList[] {
  if (!Array.isArray(value)) throw new Error('Saved prep lists are not a list.');
  return value.map((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null
      || !('id' in entry) || typeof entry.id !== 'string'
      || !('createdAt' in entry) || typeof entry.createdAt !== 'string' || Number.isNaN(Date.parse(entry.createdAt))
      || !('text' in entry) || typeof entry.text !== 'string') {
      throw new Error('A saved prep list is invalid.');
    }
    return { id: entry.id, createdAt: entry.createdAt, text: entry.text };
  });
}

export function parsePrepList(text: string): ImportedItem[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const cleaned = line.trim().replace(/^[-•*]\s*/, '');
    if (!cleaned) return [];
    const separator = cleaned.indexOf(':');
    const name = (separator < 0 ? cleaned : cleaned.slice(0, separator)).trim();
    const amount = separator < 0 ? '' : cleaned.slice(separator + 1).trim();
    return name ? [{ name, amount }] : [];
  });
}

export function createItem(name: string, note = ''): PrepItem {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    name,
    unit: '',
    targets: DAYS.map(() => ''),
    onHand: '',
    countDate: '',
    onLine: '',
    lineCountDate: '',
    note,
  };
}

export function mergePrepList(existing: PrepItem[], incoming: ImportedItem[]): PrepItem[] {
  const result = [...existing];
  for (const item of incoming) {
    if (!result.some((entry) => entry.name.trim().toLowerCase() === item.name.trim().toLowerCase())) {
      result.push(createItem(item.name.trim(), item.amount));
    }
  }
  return result;
}

export function migrateItems(value: unknown): PrepItem[] {
  if (!Array.isArray(value)) throw new Error('Saved inventory is not a list.');
  return value.map((item: unknown) => {
    if (typeof item !== 'object' || item === null || !('id' in item) || !('name' in item)
      || typeof item.id !== 'string' || typeof item.name !== 'string') {
      throw new Error('Saved inventory has an invalid item.');
    }
    if ('photo' in item && item.photo !== undefined && typeof item.photo !== 'string') {
      throw new Error('Saved inventory has an invalid item photo.');
    }
    if (('onLine' in item && typeof item.onLine !== 'string')
      || ('lineCountDate' in item && typeof item.lineCountDate !== 'string')) {
      throw new Error('Saved inventory has an invalid line count.');
    }
    const photo = 'photo' in item && typeof item.photo === 'string' ? item.photo : undefined;
    const onLine = 'onLine' in item && typeof item.onLine === 'string' ? item.onLine : '';
    const lineCountDate = 'lineCountDate' in item && typeof item.lineCountDate === 'string' ? item.lineCountDate : '';
    if ('targets' in item) {
      if (!Array.isArray(item.targets) || item.targets.length !== 7
        || !item.targets.every((target: unknown) => typeof target === 'string')
        || !('unit' in item) || typeof item.unit !== 'string'
        || !('onHand' in item) || typeof item.onHand !== 'string'
        || !('countDate' in item) || typeof item.countDate !== 'string'
        || !('note' in item) || typeof item.note !== 'string') {
        throw new Error('Saved inventory has invalid item details.');
      }
      return { id: item.id, name: item.name, targets: item.targets, unit: item.unit, onHand: item.onHand, countDate: item.countDate, note: item.note, photo, onLine, lineCountDate };
    }
    const legacy = 'amount' in item && typeof item.amount === 'string' ? item.amount : '';
    return { ...createItem(item.name, legacy), id: item.id, photo, onLine, lineCountDate };
  });
}
