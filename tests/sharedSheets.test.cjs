const test = require('node:test');
const assert = require('node:assert/strict');
const { createItem } = require('../prepImport.ts');
const { readSharedInventory, appendSharedInventory, connectSharedInventory, SHARED_SHEET_ID, SharedSheetError } = require('../sharedSheets.ts');
const permissionDenied = JSON.stringify({ error: { code: 403, message: 'The caller does not have permission', status: 'PERMISSION_DENIED' } });

test('reconnects without the picker when the account can already read the shared sheet', async () => {
  const originalFetch = global.fetch;
  let pickerOpened = false;
  global.fetch = async () => new Response('{"range":"Sheet1!A:Z"}', { status: 200 });
  try {
    await connectSharedInventory('test-token', async () => {
      pickerOpened = true;
      return SHARED_SHEET_ID;
    });
    assert.equal(pickerOpened, false);
  } finally {
    global.fetch = originalFetch;
  }
});

test('uses the picker for a sheet that has not yet been authorized', async () => {
  const originalFetch = global.fetch;
  let reads = 0;
  let pickerOpened = false;
  global.fetch = async () => {
    reads += 1;
    return reads === 1
      ? new Response(permissionDenied, { status: 403 })
      : new Response('{"range":"Sheet1!A:Z"}', { status: 200 });
  };
  try {
    await connectSharedInventory('test-token', async (token) => {
      pickerOpened = true;
      assert.equal(token, 'test-token');
      return SHARED_SHEET_ID;
    });
    assert.equal(pickerOpened, true);
    assert.equal(reads, 2);
  } finally {
    global.fetch = originalFetch;
  }
});

test('does not hide errors or connect a different spreadsheet', async () => {
  const originalFetch = global.fetch;
  try {
    global.fetch = async () => new Response('{}', { status: 401 });
    await assert.rejects(connectSharedInventory('test-token', async () => {
      throw new Error('Picker should not open');
    }), /session expired/);
    global.fetch = async () => new Response(permissionDenied, { status: 403 });
    await assert.rejects(connectSharedInventory('test-token', async () => 'different-sheet'), /Select the shared spreadsheet/);
    global.fetch = async () => new Response(permissionDenied, { status: 403 });
    await assert.rejects(connectSharedInventory('test-token', async () => SHARED_SHEET_ID), /Google denied access/);
    global.fetch = async () => new Response('{"error":{"message":"Quota exceeded"}}', { status: 403 });
    await assert.rejects(connectSharedInventory('test-token', async () => {
      throw new Error('Picker should not open');
    }), /Google denied access/);
  } finally {
    global.fetch = originalFetch;
  }
});

test('writes a raw event and reads it back through the Sheets API', async () => {
  const originalFetch = global.fetch;
  const requests = [];
  let rows = [];
  global.fetch = async (url, init) => {
    requests.push({ url, init });
    if (init.method === 'POST') rows.push(...JSON.parse(init.body).values);
    return new Response(JSON.stringify(init.method === 'POST' ? {} : { range: 'Sheet1!A:Z', values: rows }), { status: 200 });
  };
  try {
    const item = { ...createItem('Tomatoes'), id: 'one' };
    await appendSharedInventory('test-token', { id: 'event-one', base: [], changes: [item] });
    const result = await readSharedInventory('test-token');
    assert.equal(result.items[0].name, 'Tomatoes');
    assert.match(requests[0].url, /valueInputOption=RAW/);
    assert.equal(requests[0].init.headers.Authorization, 'Bearer test-token');
  } finally {
    global.fetch = originalFetch;
  }
});

test('reports permissions and malformed data without treating them as empty sheets', async () => {
  const originalFetch = global.fetch;
  try {
    global.fetch = async () => new Response('{}', { status: 403 });
    await assert.rejects(readSharedInventory('test-token'), (error) => error instanceof SharedSheetError && error.status === 403);
    global.fetch = async () => new Response('{"range":"Sheet1!A:Z","values":"bad"}', { status: 200 });
    await assert.rejects(readSharedInventory('test-token'), /invalid inventory data/);
  } finally {
    global.fetch = originalFetch;
  }
});

test('retries interrupted multipart uploads without applying a partial change', async () => {
  const originalFetch = global.fetch;
  const rows = [];
  let interrupted = false;
  const requestSizes = [];
  global.fetch = async (url, init) => {
    if (init.method === 'POST') {
      requestSizes.push(Buffer.byteLength(init.body));
      rows.push(...JSON.parse(init.body).values);
      if (!interrupted) {
        interrupted = true;
        throw new Error('Connection lost after upload');
      }
      return new Response('{}', { status: 200 });
    }
    return new Response(JSON.stringify({ range: 'Sheet1!A:Z', values: rows }), { status: 200 });
  };
  try {
    const item = { ...createItem('Tomatoes'), id: 'one', photo: 'x'.repeat(2_000_000) };
    const event = { id: 'large-event', base: [], changes: [item] };
    await assert.rejects(appendSharedInventory('test-token', event), /Connection lost/);
    assert.deepEqual((await readSharedInventory('test-token')).items, []);
    await appendSharedInventory('test-token', event);
    const result = await readSharedInventory('test-token');
    assert.equal(result.items[0].photo, item.photo);
    assert.deepEqual(result.appliedIds, ['large-event']);
    assert.ok(requestSizes.length > 2);
    assert.ok(requestSizes.every((size) => size <= 1_000_000));
  } finally {
    global.fetch = originalFetch;
  }
});

test('bounds request size when JSON escaping expands a change', async () => {
  const originalFetch = global.fetch;
  const sizes = [];
  global.fetch = async (url, init) => {
    sizes.push(Buffer.byteLength(init.body));
    return new Response('{}', { status: 200 });
  };
  try {
    const item = { ...createItem('Tomatoes'), id: 'one', note: '\\'.repeat(300_000) };
    await appendSharedInventory('test-token', { id: 'escaped', base: [], changes: [item] });
    assert.ok(sizes.length > 1);
    assert.ok(sizes.every((size) => size <= 1_000_000));
  } finally {
    global.fetch = originalFetch;
  }
});
