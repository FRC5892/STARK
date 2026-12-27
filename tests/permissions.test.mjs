import assert from 'node:assert/strict';
import test from 'node:test';
import { hasPermission } from '../apps/server/dist/human-identity.js';

const mentor = {id: 'test', email: 'mentor@example.test', displayName: null, role: 'MENTOR'};
const admin = {...mentor, role: 'SYSTEM_ADMIN'};

test('mentor operations are inherited by system admin, technical operations are not', () => {
  for (const permission of ['roster.manage', 'attendance.manage', 'attendance.audit', 'reports.read', 'enrollment.manage', 'reportingPeriods.manage']) {
    assert.equal(hasPermission(mentor, permission), true);
    assert.equal(hasPermission(admin, permission), true);
  }
  for (const permission of ['users.manage', 'kiosks.manage', 'settings.manage', 'securityAudit.read', 'roster.transfer', 'reports.export']) {
    assert.equal(hasPermission(mentor, permission), false);
    assert.equal(hasPermission(admin, permission), true);
  }
  assert.equal(hasPermission(null, 'reports.read'), false);
  assert.equal(hasPermission({...mentor, role: 'UNKNOWN'}, 'reports.read'), false);
  assert.equal(hasPermission(admin, 'unknown.permission'), false);
});
