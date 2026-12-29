import { z } from 'zod';
import { isStudentId, isTestStudentId } from '@stark/shared';

// Scanner requests are exact; roster/enrollment forms allow surrounding whitespace.
export const studentIdSchema=z.string().refine(isStudentId);
export const studentIdFormSchema=z.string().trim().refine(isStudentId);
// Test mode and the legacy sample-badge pilot also accept the two sample badges;
// routes that use this schema decide which of the two kinds they allow.
export const testStudentIdSchema=z.string().refine(isTestStudentId);
