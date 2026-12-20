export const adminRoleLabels = {
  MENTOR: 'Mentor',
  SYSTEM_ADMIN: 'System',
} as const;

export type AdminRole = keyof typeof adminRoleLabels;
