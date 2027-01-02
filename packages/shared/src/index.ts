import { z } from 'zod';

export const readinessSchema = z.object({
  service: z.literal('stark'),
  status: z.enum(['ready', 'unavailable']),
  version: z.string().min(1),
});

export type Readiness = z.infer<typeof readinessSchema>;

export {maxEnrollmentSessionDays} from './enrollment-session.js';

export * from './student-identity.js';
export * from './report-filters.js';

export { isPilotId, isTestStudentId, pilotIds, pilotStudentNames, pilotStudentName } from './barcode-pilot.js';
export * from './calendar.js';
export { createServerClock, maxServerTimeRoundTripMs, serverTimeHeader } from './server-clock.js';

export { googleSheetWorkbookId } from './google-sheet-link.js';
