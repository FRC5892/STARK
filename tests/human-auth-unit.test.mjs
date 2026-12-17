import assert from 'node:assert/strict';
import test from 'node:test';
import { authConfigFromEnv, googleIdentityFromProfile } from '../apps/server/dist/human-auth.js';

test('authentication configuration fails closed when incomplete or unsafe', () => {
  assert.equal(authConfigFromEnv({}), undefined);
  assert.throws(() => authConfigFromEnv({GOOGLE_CLIENT_ID:'synthetic'}), /Invalid or incomplete/);
  const env = { STARK_ORIGIN:'https://app.energy-stark.com', GOOGLE_CLIENT_ID:'synthetic', GOOGLE_CLIENT_SECRET:'synthetic', STARK_SESSION_SECRET:'x'.repeat(43), STARK_BOOTSTRAP_EMAIL:'admin@gmail.com' };
  assert.equal(authConfigFromEnv(env).origin, env.STARK_ORIGIN);
  assert.throws(() => authConfigFromEnv({...env, STARK_ORIGIN:'https://wrong.example.test'}), /Invalid or incomplete/);
  assert.throws(() => authConfigFromEnv({...env, STARK_SESSION_SECRET:'short'}), /Invalid or incomplete/);
});

test('Google profile adapter requires verified authoritative email and stable subject', () => {
  const profile = { provider:'google', id:'synthetic', displayName:'Test', emails:[{value:'synthetic@gmail.com',verified:true}], _json:{} };
  assert.equal(googleIdentityFromProfile(profile).subject, 'synthetic');
  assert.equal(googleIdentityFromProfile({...profile, id:''}), null);
  assert.equal(googleIdentityFromProfile({...profile, emails:[{value:'synthetic@gmail.com',verified:false}]}), null);
  assert.equal(googleIdentityFromProfile({...profile, emails:[{value:'synthetic@example.test',verified:true}]}), null);
  assert.equal(googleIdentityFromProfile({...profile, emails:[{value:'synthetic@example.test',verified:true}],_json:{hd:'example.test'}}).email, 'synthetic@example.test');
});
