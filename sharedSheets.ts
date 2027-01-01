import { encodeSharedEvent, replaySharedEvents, SHARED_REQUEST_BYTES, type SharedInventoryEvent, type SharedInventoryLog } from './sharedInventoryLog.ts';

export const SHARED_SHEET_ID = '1VK7oziJ6MklaUGiYRpzLEMHzXS1-oz46k10CVw9Rv0w';
const RANGE = 'A:Z';
const SHEETS_URL = `https://sheets.googleapis.com/v4/spreadsheets/${SHARED_SHEET_ID}/values/${encodeURIComponent(RANGE)}`;

export class SharedSheetError extends Error {
  readonly status: number;
  readonly pickerMayHelp: boolean;

  constructor(message: string, status: number, pickerMayHelp = false) {
    super(message);
    this.name = 'SharedSheetError';
    this.status = status;
    this.pickerMayHelp = pickerMayHelp;
  }
}

async function sheetRequest(token: string, url: string, init?: RequestInit): Promise<unknown> {
  if (!token) throw new Error('Sign in to Google before accessing the shared sheet.');
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init?.headers ?? {}) },
  });
  if (!response.ok) {
    if (response.status === 401) throw new SharedSheetError('Your Google session expired. Sign in again.', 401);
    if (response.status === 403) {
      const body = await response.text();
      let pickerMayHelp = false;
      try {
        const data: unknown = JSON.parse(body);
        pickerMayHelp = typeof data === 'object' && data !== null && 'error' in data
          && typeof data.error === 'object' && data.error !== null && 'message' in data.error
          && (data.error.message === 'The caller does not have permission'
            || data.error.message === 'The caller does not have permission.');
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
      throw new SharedSheetError('Google denied access. Check your sheet sharing permissions.', 403, pickerMayHelp);
    }
    if (response.status === 429) throw new SharedSheetError('Google Sheets is busy. Wait a minute and try again.', 429);
    throw new SharedSheetError(`Google Sheets request failed (${response.status}). Try again.`, response.status);
  }
  return response.json();
}

export async function readSharedInventory(token: string): Promise<SharedInventoryLog> {
  const data = await sheetRequest(token, SHEETS_URL);
  if (typeof data !== 'object' || data === null || !('range' in data) || typeof data.range !== 'string'
    || ('values' in data && !Array.isArray(data.values))) {
    throw new Error('Google Sheets returned invalid inventory data.');
  }
  return replaySharedEvents('values' in data ? data.values : []);
}

export async function connectSharedInventory(
  token: string,
  selectSpreadsheet: (token: string) => Promise<string>,
): Promise<void> {
  try {
    await readSharedInventory(token);
    return;
  } catch (error) {
    if (!(error instanceof SharedSheetError) || !error.pickerMayHelp) throw error;
  }

  const selectedId = await selectSpreadsheet(token);
  if (selectedId !== SHARED_SHEET_ID) {
    throw new Error('Select the shared spreadsheet named PrepList Shared Data, then try again.');
  }
  await readSharedInventory(token);
}

export async function appendSharedInventory(token: string, event: SharedInventoryEvent): Promise<void> {
  return appendSharedRows(token, encodeSharedEvent(event));
}

export async function appendSharedRows(token: string, rows: string[][]): Promise<void> {
  let batch: string[][] = [];
  const send = async () => {
    await sheetRequest(token, `${SHEETS_URL}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ majorDimension: 'ROWS', values: batch }),
    });
  };
  for (const row of rows) {
    const candidate = [...batch, row];
    if (batch.length && new TextEncoder().encode(JSON.stringify({ majorDimension: 'ROWS', values: candidate })).length > SHARED_REQUEST_BYTES) {
      await send();
      batch = [row];
    } else {
      batch = candidate;
    }
  }
  if (batch.length) await send();
}
