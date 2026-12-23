import { z } from 'zod';
import { isStudentId } from '@stark/shared';

// Scanner requests are exact; roster/enrollment forms allow surrounding whitespace.
export const studentIdSchema=z.string().refine(isStudentId);
export const studentIdFormSchema=z.string().trim().refine(isStudentId);
