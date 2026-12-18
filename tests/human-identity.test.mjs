import assert from 'node:assert/strict';
import test from 'node:test';
import { createDatabase } from '../apps/server/dist/database.js';
import { resolveGoogleIdentity, loadHumanPrincipal, hasPermission } from '../apps/server/dist/human-identity.js';

test('human identity binding, one-time bootstrap, role and revocation use the database', async () => {
  assert.ok(process.env.DATABASE_URL, 'Set DATABASE_URL to a disposable test database');
  const db = createDatabase(process.env.DATABASE_URL);
  const other = createDatabase(process.env.DATABASE_URL);
  const identity = { email: 'admin@example.test', subject: 'synthetic-admin', emailVerified: true, displayName: 'Synthetic Admin' };
  const mentorIdentity = { email: 'mentor@example.test', subject: 'synthetic-mentor', emailVerified: true };
  let fixtureStarted = false;
  try {
    // Do not mutate any database with preexisting human users or initialization.
    assert.equal(await db.orm.public.User.select('id').first(), null);
    assert.equal(await db.orm.public.AuthBootstrap.select('id').first(), null);
    fixtureStarted = true;
    assert.equal(await resolveGoogleIdentity(db, identity), null);
    assert.equal(await resolveGoogleIdentity(db, {...identity, emailVerified: false}, identity.email), null);
    const [admin, replay] = await Promise.all([
      resolveGoogleIdentity(db, identity, identity.email),
      resolveGoogleIdentity(other, identity, identity.email),
    ]);
    assert.ok(admin);
    assert.equal(admin.id, replay.id);
    assert.equal(admin.role, 'SYSTEM_ADMIN');
    assert.ok(hasPermission(admin, 'users.manage'));
    assert.equal((await db.orm.public.AuthBootstrap.where({id:'initial-admin'}).first()).id, 'initial-admin');
    const bootstrapAudit = await db.orm.public.SecurityAudit.where({action:'INITIAL_ADMIN_BOOTSTRAPPED'}).first();
    assert.equal(bootstrapAudit.actorId, admin.id);
    // Another verified email cannot register, even if later configured as bootstrap.
    assert.equal(await resolveGoogleIdentity(db, mentorIdentity, mentorIdentity.email), null);
    await db.orm.public.User.create({ email: mentorIdentity.email, role: 'MENTOR' });
    const mentor = await resolveGoogleIdentity(db, mentorIdentity);
    assert.ok(mentor);
    assert.equal(mentor.role, 'MENTOR');
    assert.ok(hasPermission(mentor, 'roster.manage'));
    assert.equal(hasPermission(mentor, 'users.manage'), false);
    assert.equal(await resolveGoogleIdentity(db, {...mentorIdentity, subject:'different-subject'}), null);
    assert.equal(await resolveGoogleIdentity(db, {...mentorIdentity, email:'changed@example.test'}), null);
    assert.equal((await loadHumanPrincipal(db, mentor.id)).role, 'MENTOR');
    await db.orm.public.User.where({id:mentor.id}).updateFirst({role:'SYSTEM_ADMIN'});
    assert.equal((await loadHumanPrincipal(db, mentor.id)).role, 'SYSTEM_ADMIN');
    await db.orm.public.User.where({id:mentor.id}).updateFirst({active:false});
    assert.equal(await loadHumanPrincipal(db, mentor.id), null);
    assert.equal(await resolveGoogleIdentity(db, mentorIdentity), null);
    await assert.rejects(db.orm.public.User.create({email:'bad@example.test', role:'OWNER'}));
    await assert.rejects(db.orm.public.User.create({email:'Upper@example.test', role:'MENTOR'}));
    await assert.rejects(db.orm.public.User.where({id:admin.id}).deleteFirst());
  } finally {
    try {
      if (fixtureStarted) {
        // Remove only the synthetic fixtures in the explicitly disposable test DB.
        for (const email of [identity.email, mentorIdentity.email]) {
          const user = await db.orm.public.User.where({email}).first();
          if (!user) continue;
          await db.orm.public.SecurityAudit.where({actorId:user.id}).deleteAll();
          await db.orm.public.User.where({id:user.id}).deleteFirst();
        }
        await db.orm.public.AuthBootstrap.where({id:'initial-admin'}).deleteFirst();
      }
    } finally {
      await Promise.all([db.close(), other.close()]);
    }
  }
});
