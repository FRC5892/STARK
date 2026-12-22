export const adminRoleLabels = {
  MENTOR: 'Mentor',
  SYSTEM_ADMIN: 'System Administrator',
} as const;

export type AdminRole = keyof typeof adminRoleLabels;
