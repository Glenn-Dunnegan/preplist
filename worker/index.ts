import { createRemoteJWKSet, errors, importPKCS8, jwtVerify, SignJWT } from 'jose';
import { encodeSharedEvent, parseSharedEvent } from '../sharedInventoryLog.ts';
import { appendSharedRows, SHARED_SHEET_ID, SharedSheetError } from '../sharedSheets.ts';

type Env = {
  ALLOWED_ORIGIN: string;
  APPROVED_USERS_SHEET_ID: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_SERVICE_ACCOUNT_EMAIL: string;
  GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: string;
};

class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const GOOGLE_KEYS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const MAX_BODY_BYTES = 12_000_000;

function config(env: Env): void {
  let origin: URL;
  try {
    origin = new URL(env.ALLOWED_ORIGIN);
  } catch {
    throw new HttpError(503, 'The backend is not configured.');
  }
  if (origin.origin !== env.ALLOWED_ORIGIN
    || (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && origin.hostname === 'localhost'))
    || !/^[a-zA-Z0-9_-]+$/.test(env.APPROVED_USERS_SHEET_ID ?? '')
    || env.APPROVED_USERS_SHEET_ID === SHARED_SHEET_ID
    || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_SERVICE_ACCOUNT_EMAIL || !env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY) {
    throw new HttpError(503, 'The backend is not configured.');
  }
}

function response(body: unknown, status: number, origin?: string): Response {
  const headers = new Headers({ 'Cache-Control': 'no-store', 'Content-Type': 'application/json', Vary: 'Origin' });
  if (origin) headers.set('Access-Control-Allow-Origin', origin);
  if (status === 429) headers.set('Retry-After', '60');
  return new Response(JSON.stringify(body), { status, headers });
}

async function signedInEmail(request: Request, env: Env): Promise<string> {
  const header = request.headers.get('Authorization') ?? '';
  const match = /^Bearer ([^\s]{1,8192})$/.exec(header);
  if (!match) throw new HttpError(401, 'Sign in with Google.');
  let payload;
  try {
    ({ payload } = await jwtVerify(match[1], GOOGLE_KEYS, {
      issuer: ['accounts.google.com', 'https://accounts.google.com'],
      audience: env.GOOGLE_CLIENT_ID,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'sub', 'email', 'email_verified'],
    }));
  } catch (error) {
    if (error instanceof errors.JWTExpired || error instanceof errors.JWTClaimValidationFailed
      || error instanceof errors.JWSInvalid || error instanceof errors.JWTInvalid
      || error instanceof errors.JWSSignatureVerificationFailed || error instanceof errors.JOSEAlgNotAllowed
      || error instanceof errors.JWKSNoMatchingKey) {
      throw new HttpError(401, 'Your Google sign-in is invalid or expired.');
    }
    throw new HttpError(503, 'Google sign-in verification is unavailable. Try again.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || typeof payload.email !== 'string'
    || payload.email_verified !== true
    || (!payload.email.toLowerCase().endsWith('@gmail.com') && !(typeof payload.hd === 'string' && payload.hd))) {
    throw new HttpError(403, 'This Google account cannot be approved by email.');
  }
  return payload.email.trim().toLowerCase();
}

async function serviceToken(env: Env): Promise<string> {
  const key = await importPKCS8(env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY, 'RS256');
  const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/spreadsheets' })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(env.GOOGLE_SERVICE_ACCOUNT_EMAIL)
    .setSubject(env.GOOGLE_SERVICE_ACCOUNT_EMAIL)
    .setAudience(TOKEN_URL)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(key);
  const result = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (result.status === 429) throw new HttpError(429, 'Google is busy. Try again later.');
  if (!result.ok) throw new HttpError(503, 'Google service authorization failed.');
  const data: unknown = await result.json();
  if (typeof data !== 'object' || data === null || !('access_token' in data)
    || typeof data.access_token !== 'string' || !data.access_token) {
    throw new HttpError(503, 'Google service authorization returned an invalid response.');
  }
  return data.access_token;
}

async function sheetsRead(token: string, sheetId: string, range: string): Promise<Response> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(range)}`;
  const result = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (result.status === 429) throw new HttpError(429, 'Google Sheets is busy. Try again later.');
  if (!result.ok) throw new HttpError(503, 'Google Sheets could not be accessed.');
  return result;
}

async function checkApproved(token: string, email: string, env: Env): Promise<void> {
  const result = await sheetsRead(token, env.APPROVED_USERS_SHEET_ID, 'A:A');
  const data: unknown = await result.json();
  if (typeof data !== 'object' || data === null || !('range' in data) || typeof data.range !== 'string'
    || ('values' in data && (!Array.isArray(data.values)
      || !data.values.every((row: unknown) => Array.isArray(row)
        && row.length <= 1 && row.every((cell: unknown) => typeof cell === 'string'))))) {
    throw new HttpError(503, 'The approved-user list is invalid.');
  }
  const rows = 'values' in data && Array.isArray(data.values) ? data.values : [];
  if (!rows.some((row: string[]) => row[0]?.trim().toLowerCase() === email)) {
    throw new HttpError(403, 'This Google account is not approved.');
  }
}

async function readBody(request: Request): Promise<unknown> {
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'Send changes as JSON.');
  }
  const length = request.headers.get('Content-Length');
  if (length && (!/^\d+$/.test(length) || Number(length) > MAX_BODY_BYTES)) {
    throw new HttpError(413, 'The change is too large.');
  }
  if (!request.body) throw new HttpError(400, 'A change is required.');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new HttpError(413, 'The change is too large.');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError) throw new HttpError(400, 'The change is not valid JSON.');
    throw error;
  }
}

async function handle(request: Request, env: Env): Promise<Response> {
  config(env);
  const origin = request.headers.get('Origin');
  if (origin && origin !== env.ALLOWED_ORIGIN) throw new HttpError(403, 'This website is not allowed.');
  const corsOrigin = origin ?? undefined;
  const path = new URL(request.url).pathname;
  if (path !== '/v1/inventory' && path !== '/v1/events') throw new HttpError(404, 'Not found.');
  if (request.method === 'OPTIONS') {
    if (!origin) throw new HttpError(403, 'This website is not allowed.');
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Cache-Control': 'no-store',
        Vary: 'Origin',
      },
    });
  }
  if ((path === '/v1/inventory' && request.method !== 'GET')
    || (path === '/v1/events' && request.method !== 'POST')) {
    throw new HttpError(405, 'Method not allowed.');
  }
  const email = await signedInEmail(request, env);
  const token = await serviceToken(env);
  await checkApproved(token, email, env);
  if (path === '/v1/inventory') {
    const result = await sheetsRead(token, SHARED_SHEET_ID, 'A:Z');
    const headers = new Headers({ 'Cache-Control': 'no-store', 'Content-Type': 'application/json', Vary: 'Origin' });
    if (corsOrigin) headers.set('Access-Control-Allow-Origin', corsOrigin);
    return new Response(result.body, { status: 200, headers });
  }
  let event;
  let rows;
  try {
    event = parseSharedEvent(await readBody(request));
    rows = encodeSharedEvent(event);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error instanceof Error) throw new HttpError(400, 'The shared change is invalid or too large.');
    throw error;
  }
  try {
    await appendSharedRows(token, rows);
  } catch (error) {
    if (error instanceof SharedSheetError) {
      throw new HttpError(error.status === 429 ? 429 : 503, 'The change could not be confirmed. Retry using the same change ID.');
    }
    console.error('Shared inventory append failed.');
    throw new HttpError(503, 'The change could not be confirmed. Retry using the same change ID.');
  }
  return response({ status: 'appended', id: event.id }, 202, corsOrigin);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await handle(request, env);
    } catch (error) {
      const origin = request.headers.get('Origin');
      const allowedOrigin = origin && origin === env.ALLOWED_ORIGIN ? origin : undefined;
      if (error instanceof HttpError) return response({ error: error.message }, error.status, allowedOrigin);
      console.error('Shared inventory backend request failed.');
      return response({ error: 'The shared inventory service failed. Try again.' }, 503, allowedOrigin);
    }
  },
};
