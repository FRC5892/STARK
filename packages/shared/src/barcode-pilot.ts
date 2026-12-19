// Reserved synthetic fixtures only. Real school IDs must never reach the pilot.
export const pilotIds = ['00000000001234','00000000001235'] as const;
// Fictional kiosk display names for printed test badges A and B, respectively.
export const pilotStudentNames = ['Casey Sample','Jordan Sample'] as const;
export const pilotPrefix = 'STARK:';
export function isPilotId(value: unknown): value is string {
  return typeof value==='string' && pilotIds.some(id=>id===value);
}
