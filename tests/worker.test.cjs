const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPair, exportJWK, exportPKCS8, SignJWT, jwtVerify } = require('jose');
const { createItem } = require('../prepImport.ts');
const { replaySharedEvents } = require('../sharedInventoryLog.ts');
const { SHARED_SHEET_ID } = require('../sharedSheets.ts');
const worker = require('../worker/index.ts').default;

test('shared backend verifies users and protects inventory access', async (t) => {
  const google = await generateKeyPair('RS256', { extractable: true });
  const other = await generateKeyPair('RS256', { extractable: true });
  const service = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...await exportJWK(google.publicKey), kid: 'test-key', use: 'sig', alg: 'RS256' };
  const env = {
    ALLOWED_ORIGIN: 'https://app.example',
    APPROVED_USERS_SHEET_ID: 'approved-users',
    GOOGLE_CLIENT_ID: 'test-client',
    GOOGLE_SERVICE_ACCOUNT_EMAIL: 'service@example.invalid',
    GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: await exportPKCS8(service.privateKey),
  };
  const originalFetch = global.fetch;
  const rows = [];
  let approved = ['approved@gmail.com'];
  let failAppend = 0;
  let failApproval = 0;
  let inventoryReads = 0;
  global.fetch = async (input, init = {}) => {
    const url = input.toString();
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') {
      return Response.json({ keys: [jwk] });
    }
    if (url === 'https://oauth2.googleapis.com/token') {
      const body = new URLSearchParams(init.body);
      assert.equal(body.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
      const { payload } = await jwtVerify(body.get('assertion'), service.publicKey, {
        audience: 'https://oauth2.googleapis.com/token',
        issuer: env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      });
      assert.equal(payload.scope, 'https://www.googleapis.com/auth/spreadsheets');
      return Response.json({ access_token: 'service-token', expires_in: 3600 });
    }
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer service-token');
    if (url.includes('/spreadsheets/approved-users/values/')) {
      if (failApproval) return Response.json({}, { status: failApproval });
      return Response.json({ range: 'Sheet1!A:A', values: approved.map((email) => [email]) });
    }
    if (url.includes(`/spreadsheets/${SHARED_SHEET_ID}/values/`)) {
      if (init.method === 'POST') {
        if (failAppend) return Response.json({}, { status: failAppend });
        rows.push(...JSON.parse(init.body).values);
        return Response.json({});
      }
      inventoryReads += 1;
      return Response.json({ range: 'Sheet1!A:Z', values: rows });
    }
    throw new Error(`Unexpected network request: ${url}`);
  };
  const token = (claims = {}, key = google.privateKey) => new SignJWT({
    email: 'approved@gmail.com', email_verified: true, ...claims,
  }).setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuer(claims.iss ?? 'https://accounts.google.com')
    .setAudience(claims.aud ?? 'test-client')
    .setSubject(claims.sub ?? 'account-123')
    .setIssuedAt()
    .setExpirationTime(claims.exp ?? '1h')
    .sign(key);
  const call = (path, accessToken, options = {}) => worker.fetch(new Request(`https://worker.example${path}`, {
    ...options,
    headers: {
      Origin: env.ALLOWED_ORIGIN,
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...options.headers,
    },
  }), env);

  try {
    await t.test('rejects invalid credentials, unapproved users and untrusted origins', async () => {
      assert.equal((await call('/v1/inventory')).status, 401);
      assert.equal((await call('/v1/inventory', await token({ exp: '0s' }))).status, 401);
      assert.equal((await call('/v1/inventory', await token({ aud: 'wrong-client' }))).status, 401);
      assert.equal((await call('/v1/inventory', await token({ iss: 'https://wrong.example' }))).status, 401);
      assert.equal((await call('/v1/inventory', await token({}, other.privateKey))).status, 401);
      assert.equal((await call('/v1/inventory', await token({ email_verified: false }))).status, 403);
      assert.equal((await call('/v1/inventory', await token({ email: 'notapproved@gmail.com' }))).status, 403);
      approved.push('someone@example.com');
      assert.equal((await call('/v1/inventory', await token({ email: 'someone@example.com' }))).status, 403);
      assert.equal((await call('/v1/inventory', await token(), { headers: { Origin: 'https://other.example' } })).status, 403);
      assert.equal(inventoryReads, 0);
    });

    await t.test('allows an approved Google account and preflights the intended site', async () => {
      const preflight = await call('/v1/events', null, { method: 'OPTIONS' });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get('access-control-allow-origin'), env.ALLOWED_ORIGIN);
      const result = await call('/v1/inventory', await token());
      assert.equal(result.status, 200);
      assert.equal(result.headers.get('cache-control'), 'no-store');
      assert.deepEqual((await result.json()).values, []);
      approved.push('coworker@example.com');
      assert.equal((await call('/v1/inventory', await token({
        email: 'coworker@example.com', hd: 'example.com',
      }))).status, 200);
      approved = [];
      assert.equal((await call('/v1/inventory', await token())).status, 403);
      approved = ['approved@gmail.com'];
    });

    await t.test('validates changes and preserves conflicts in the shared event log', async () => {
      const bearer = await token();
      const post = (body, headers = {}) => call('/v1/events', bearer, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body,
      });
      assert.equal((await post('{}')).status, 400);
      assert.equal((await post('{')).status, 400);
      assert.equal((await post('{}', { 'Content-Length': '12000001' })).status, 413);
      assert.equal(rows.length, 0);
      const item = { ...createItem('Tomatoes'), id: 'item-1', unit: 'pans' };
      const events = [
        { id: 'initial', base: [], changes: [item] },
        { id: 'first', base: [item], changes: [{ ...item, note: 'first' }] },
        { id: 'second', base: [item], changes: [{ ...item, note: 'second' }] },
      ];
      for (const event of events) {
        const result = await post(JSON.stringify(event));
        assert.equal(result.status, 202);
        assert.deepEqual(await result.json(), { status: 'appended', id: event.id });
      }
      const result = await call('/v1/inventory', bearer);
      const shared = replaySharedEvents((await result.json()).values);
      assert.equal(shared.items[0].note, 'first');
      assert.equal(shared.rejected[0].event.id, 'second');
    });

    await t.test('surfaces unconfirmed writes and fails closed on bad configuration', async () => {
      failAppend = 429;
      const result = await call('/v1/events', await token(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'retry-me', base: [], changes: [] }),
      });
      assert.equal(result.status, 429);
      assert.equal(result.headers.get('retry-after'), '60');
      assert.match((await result.json()).error, /Retry using the same change ID/);
      failApproval = 429;
      const limited = await call('/v1/inventory', await token());
      assert.equal(limited.status, 429);
      assert.equal(limited.headers.get('retry-after'), '60');
      failApproval = 0;
      const invalid = await worker.fetch(new Request('https://worker.example/v1/inventory'), {
        ...env, APPROVED_USERS_SHEET_ID: SHARED_SHEET_ID,
      });
      assert.equal(invalid.status, 503);
    });
  } finally {
    global.fetch = originalFetch;
  }
});
