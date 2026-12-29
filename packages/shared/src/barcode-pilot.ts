import { isStudentId } from './student-identity.js';
// Reserved synthetic fixtures. Live barcode pilot access is limited to these IDs.
// They are deliberately longer than a student ID, so a sample badge can never
// match a real student.
export const pilotIds = ['00000000001234','00000000001235'] as const;
// Fictional kiosk display names for printed test badges A and B, respectively.
export const pilotStudentNames = ['Casey Sample','Jordan Sample'] as const;
export const pilotPrefix = 'STARK:';
export function isPilotId(value: unknown): value is string {
  return typeof value==='string' && pilotIds.some(id=>id===value);
}

// Test mode accepts any student ID plus the two sample badges.
export function isTestStudentId(value: unknown): value is string {
  return isStudentId(value) || isPilotId(value);
}

export function pilotStudentName(id:string) {
  const index=pilotIds.findIndex(value=>value===id);
  return pilotStudentNames[index]??null;
}
