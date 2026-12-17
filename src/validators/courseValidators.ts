import { z } from 'zod';
import { richTextField } from './richTextField';

export const courseSchema = z.object({
  title: z
    .string({ error: 'Title is required' })
    .trim()
    .min(3, 'Title must be at least 3 characters')
    .max(150, 'Title must be at most 150 characters'),
  description: richTextField({ label: 'Description', max: 2000 }).optional(),
});

// The teacher answering join requests: some chosen ones, or every pending one at once
export const decideEnrollmentsSchema = z
  .object({
    status: z.enum(['approved', 'rejected'], { error: 'Status must be approved or rejected' }),
    enrollmentIds: z.array(z.number().int().positive()).max(500).optional(),
    allPending: z.boolean().optional(),
  })
  .refine((input) => input.allPending || (input.enrollmentIds?.length ?? 0) > 0, {
    message: 'Choose at least one student',
  });

export const moveMaterialSchema = z.object({
  courseId: z.number({ error: 'Please choose a course' }).int().positive(),
});

export type CourseInput = z.infer<typeof courseSchema>;
export type DecideEnrollmentsInput = z.infer<typeof decideEnrollmentsSchema>;
export type MoveMaterialInput = z.infer<typeof moveMaterialSchema>;
