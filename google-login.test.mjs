import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuth, googleLoginConfigured } from './auth.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

function testD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./migrations-app/0001_auth_and_workspace.sql', import.meta.url), 'utf8'));
  const prepare = sql => {
    let args = [];
    const statement = {
      bind(...values) { args = values; return statement; },
      async all() { return { results: db.prepare(sql).all(...args), success: true, meta: {} }; },
      async run() { return statement.all(); },
      async first() { return db.prepare(sql).get(...args) ?? null; },
    };
    return statement;
  };
  return { prepare, async batch(statements) { return Promise.all(statements.map(s => s.all())); }, exec: sql => db.exec(sql), close: () => db.close() };
}

test('Google login requires its own complete credentials', () => {
  assert.equal(googleLoginConfigured({}), false);
  assert.equal(googleLoginConfigured({ GOOGLE_LOGIN_CLIENT_ID: 'id' }), false);
  assert.equal(googleLoginConfigured({ GOOGLE_LOGIN_CLIENT_ID: ' ', GOOGLE_LOGIN_CLIENT_SECRET: 'secret' }), false);
  assert.equal(googleLoginConfigured({ GOOGLE_LOGIN_CLIENT_ID: 'id', GOOGLE_LOGIN_CLIENT_SECRET: 'secret' }), true);
});

test('Google login requests only identity scopes and the canonical callback', async () => {
  const env = {
    APP: testD1(),
    AUTH_SECRET: 'test-secret-with-at-least-32-characters',
    GOOGLE_LOGIN_CLIENT_ID: 'test-client-id', GOOGLE_LOGIN_CLIENT_SECRET: 'test-client-secret',
  };
  const auth = createAuth(env);
  const response = await auth.handler(new Request('https://kit.volupai.com/api/auth/sign-in/social', {
    method: 'POST',
    headers: { Origin: 'https://kit.volupai.com', 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'google', callbackURL: 'https://kit.volupai.com/conta/' }),
  }));
  assert.equal(response.status, 200);
  const data = await response.json();
  const url = new URL(data.url);
  assert.equal(url.hostname, 'accounts.google.com');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://kit.volupai.com/api/auth/callback/google');
  assert.ok(url.searchParams.get('state'));
  const scopes = url.searchParams.get('scope');
  assert.match(scopes, /openid/);
  assert.doesNotMatch(scopes, /calendar|drive/);
  assert.ok(!JSON.stringify(data).includes(env.GOOGLE_LOGIN_CLIENT_SECRET));
  env.APP.close();
});
