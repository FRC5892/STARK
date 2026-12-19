import { z } from 'zod';

export const readinessSchema = z.object({
  service: z.literal('stark'),
  status: z.enum(['ready', 'unavailable']),
  version: z.string().min(1),
});

export type Readiness = z.infer<typeof readinessSchema>;

export { isPilotId, pilotIds, pilotStudentNames } from './barcode-pilot.js';
