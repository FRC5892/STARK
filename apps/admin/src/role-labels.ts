export const adminRoleLabels = {
  MENTOR: 'Mentor',
  SYSTEM_ADMIN: 'System Admin',
} as const;

export type AdminRole = keyof typeof adminRoleLabels;
