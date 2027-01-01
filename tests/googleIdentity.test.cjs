const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGoogleIdentity, requestGoogleAccess, selectSharedSpreadsheet } = require('../googleIdentity.web.ts');

test('requests only per-file access and requires the picker to be configured', async () => {
  const previousWindow = global.window;
  const previousKey = process.env.EXPO_PUBLIC_GOOGLE_PICKER_API_KEY;
  let config;
  try {
    delete process.env.EXPO_PUBLIC_GOOGLE_PICKER_API_KEY;
    await assert.rejects(loadGoogleIdentity(), /not configured/);
    global.window = {
      google: {
        accounts: {
          oauth2: {
            initTokenClient(value) {
              config = value;
              return { requestAccessToken: () => value.callback({ access_token: 'token' }) };
            },
            hasGrantedAllScopes: () => true,
          },
        },
      },
    };
    assert.equal(await requestGoogleAccess(), 'token');
    assert.equal(config.scope, 'https://www.googleapis.com/auth/drive.file');
    assert.equal(config.include_granted_scopes, false);
  } finally {
    global.window = previousWindow;
    if (previousKey === undefined) delete process.env.EXPO_PUBLIC_GOOGLE_PICKER_API_KEY;
    else process.env.EXPO_PUBLIC_GOOGLE_PICKER_API_KEY = previousKey;
  }
});

test('returns the selected file and reports cancellation or malformed selection', async () => {
  const previousWindow = global.window;
  const previousKey = process.env.EXPO_PUBLIC_GOOGLE_PICKER_API_KEY;
  let response;
  let shown = false;
  const viewConfig = {};
  class DocsView {
    constructor(id) { viewConfig.id = id; }
    setMode(mode) { viewConfig.mode = mode; return this; }
    setMimeTypes(types) { viewConfig.types = types; return this; }
  }
  class Builder {
    addView() { return this; }
    setOAuthToken() { return this; }
    setDeveloperKey() { return this; }
    setAppId() { return this; }
    setOrigin() { return this; }
    setCallback(callback) { this.callback = callback; return this; }
    build() { return { setVisible: () => { shown = true; this.callback(response); } }; }
  }
  try {
    process.env.EXPO_PUBLIC_GOOGLE_PICKER_API_KEY = 'test-key';
    global.window = {
      location: { origin: 'https://example.test' },
      google: { picker: { PickerBuilder: Builder, DocsView, DocsViewMode: { LIST: 'list' }, ViewId: { DOCS: 'docs' } } },
    };
    response = { action: 'picked', docs: [{ id: 'sheet-id' }] };
    assert.equal(await selectSharedSpreadsheet('token'), 'sheet-id');
    assert.equal(shown, true);
    assert.deepEqual(viewConfig, { id: 'docs', mode: 'list', types: 'application/vnd.google-apps.spreadsheet' });
    response = { action: 'cancel' };
    await assert.rejects(selectSharedSpreadsheet('token'), /cancelled/);
    response = { action: 'picked', docs: [] };
    await assert.rejects(selectSharedSpreadsheet('token'), /valid spreadsheet/);
  } finally {
    global.window = previousWindow;
    if (previousKey === undefined) delete process.env.EXPO_PUBLIC_GOOGLE_PICKER_API_KEY;
    else process.env.EXPO_PUBLIC_GOOGLE_PICKER_API_KEY = previousKey;
  }
});
