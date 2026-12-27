import type { createDatabase } from './database.js';

type Database = ReturnType<typeof createDatabase>;
export type Role = 'MENTOR' | 'SYSTEM_ADMIN';

const mentorPermissions = [
  'roster.manage', 'attendance.manage', 'attendance.audit', 'reports.read',
  'reportingPeriods.manage', 'enrollment.manage',
] as const;
const administratorPermissions = [
  'users.manage', 'kiosks.manage', 'settings.manage', 'securityAudit.read', 'roster.transfer', 'reports.export',
] as const;
export type Permission = typeof mentorPermissions[number] | typeof administratorPermissions[number];

export interface HumanPrincipal {
  id: string;
  email: string;
  displayName: string | null;
  role: Role;
}

// Construct a principal from fresh database records, never from session role claims.
function principal(user: { id: string; email: string; displayName: string | null; role: string; active: boolean }): HumanPrincipal | null {
  if (!user.active || (user.role !== 'MENTOR' && user.role !== 'SYSTEM_ADMIN')) return null;
  return { id: user.id, email: user.email, displayName: user.displayName, role: user.role };
}

export function hasPermission(user: HumanPrincipal | null, permission: Permission): boolean {
  if (!user || (user.role !== 'MENTOR' && user.role !== 'SYSTEM_ADMIN')) return false;
  return (mentorPermissions as readonly string[]).includes(permission) ||
    (user.role === 'SYSTEM_ADMIN' && (administratorPermissions as readonly string[]).includes(permission));
}

export async function loadHumanPrincipal(db: Pick<Database, 'orm'>, id: string): Promise<HumanPrincipal | null> {
  // Only call with the internal ID from a validated server-side session.
  const user = await db.orm.public.User.where({ id }).select('id', 'email', 'displayName', 'role', 'active', 'googleSubject').first();
  return user?.googleSubject ? principal(user) : null;
}

export interface GoogleIdentity {
  // Only populate from verified Google provider responses, NEVER browser request fields.
  subject: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
}

function normalizedEmail(email: string): string | null {
  const value = email.trim().toLowerCase();
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
}

/**
 * Accept an already verified Google identity, not an OAuth token. This is not an
 * HTTP endpoint. The OAuth adapter must validate the provider identity and state.
 * Bootstrap is single use and only available when absolutely no human accounts exist.
 */
export async function resolveGoogleIdentity(db: Database, identity: GoogleIdentity, bootstrapEmail?: string): Promise<HumanPrincipal | null> {
  if (identity.emailVerified !== true || !identity.subject || identity.subject.length > 255) return null;
  const email = normalizedEmail(identity.email);
  if (!email) return null;
  const displayName = identity.displayName?.trim().slice(0, 200) || null;
  return db.transaction(async tx => {
    // Serialize bootstrap/binding; future user management must use the same lock.
    await tx.query(tx.raw.sql`SELECT pg_advisory_xact_lock(5892, 6245)::text AS locked`.returnsRow({ locked: 'pg/text@1' }).build());
    const users = tx.orm.public.User;
    const bound = await users.where({ googleSubject: identity.subject }).first();
    if (bound) return bound.email === email ? principal(bound) : null;
    const approved = await users.where({ email }).first();
    if (approved) {
      if (!approved.active || approved.googleSubject !== null) return null;
      const result = await users.where({ id: approved.id }).updateFirst({ googleSubject: identity.subject, displayName });
      if (!result) throw new Error("Approved account changed during identity binding");
      await tx.orm.public.SecurityAudit.create({ actorId: approved.id, targetUserId: approved.id, action: 'GOOGLE_IDENTITY_BOUND' });
      return principal(result);
    }
    if (!bootstrapEmail || normalizedEmail(bootstrapEmail) !== email) return null;
    if (await tx.orm.public.AuthBootstrap.where({ id: 'initial-admin' }).first()) return null;
    if (await users.select('id').first()) return null;
    const admin = await users.create({ email, googleSubject: identity.subject, displayName, role: 'SYSTEM_ADMIN' });
    await tx.orm.public.AuthBootstrap.create({ id: 'initial-admin' });
    await tx.orm.public.SecurityAudit.create({ actorId: admin.id, targetUserId: admin.id, action: 'INITIAL_ADMIN_BOOTSTRAPPED' });
    return principal(admin);
  });
}
