export const adminRoleLabels = {
  MENTOR: {label:'Mentor',badge:'Mentor'},
  SYSTEM_ADMIN: {label:'System Administrator',badge:'System Admin'},
} as const;

export type AdminRole = keyof typeof adminRoleLabels;
