import { z } from 'zod';
import { DIFFICULTIES, QUESTION_TYPES } from './questionValidators';
import { PROCTOR_EVENT_TYPES } from '../models/ProctorEvent';
import { richTextField } from './richTextField';

export const MAX_QUESTIONS_PER_EXAM = 100;

const examQuestionSchema = z
  .object({
    type: z.enum(QUESTION_TYPES),
    difficulty: z.enum(DIFFICULTIES),
    question: richTextField({ label: 'A question', max: 2000, required: 'A question cannot be empty' }),
    options: z.array(z.string().trim().min(1, 'An option cannot be empty').max(500)).max(6).default([]),
    correct_option: z.number().int().min(0).nullable().default(null),
    answer: richTextField({ label: 'An answer', max: 5000, required: 'Every question needs an answer' }),
    marks: z.number().int().min(1, 'Marks must be at least 1').max(100, 'Marks must be at most 100'),
  })
  .refine(
    (q) =>
      q.type === 'short_answer' ||
      (q.options.length >= 2 && q.correct_option !== null && q.correct_option < q.options.length),
    { message: 'A multiple choice question needs at least 2 options and one marked correct' }
  );

export const createExamSchema = z.object({
  courseId: z.number({ error: 'Please choose the course this exam belongs to' }).int().positive(),
  title: z
    .string({ error: 'Title is required' })
    .trim()
    .min(3, 'Title must be at least 3 characters')
    .max(150, 'Title must be at most 150 characters'),
  description: richTextField({ label: 'Instructions', max: 2000 }).optional(),
  durationMinutes: z
    .number({ error: 'Duration is required' })
    .int()
    .min(1, 'Duration must be at least 1 minute')
    .max(300, 'Duration must be at most 300 minutes'),
  questions: z
    .array(examQuestionSchema, { error: 'An exam needs questions' })
    .min(1, 'An exam needs at least 1 question')
    .max(MAX_QUESTIONS_PER_EXAM, `An exam can have at most ${MAX_QUESTIONS_PER_EXAM} questions`),
});

export const updateExamStatusSchema = z.object({
  status: z.enum(['draft', 'published'], { error: 'Status must be draft or published' }),
});

export const submitExamSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.number().int().positive(),
        text: richTextField({ label: 'An answer', max: 10000 }).nullable().optional(),
        selectedOption: z.number().int().min(0).nullable().optional(),
      })
    )
    .max(MAX_QUESTIONS_PER_EXAM)
    .default([]),
});

export const proctorEventsSchema = z.object({
  events: z
    .array(
      z.object({
        type: z.enum(PROCTOR_EVENT_TYPES),
        // Capped at a day so a broken clock can't store nonsense
        awayMs: z.number().int().min(0).max(86_400_000).optional(),
        // How much text appeared at once, for typing_burst
        chars: z.number().int().min(0).max(100_000).optional(),
      })
    )
    .min(1)
    .max(50),
});

// A teacher changing the mark of one answer by hand
export const overrideGradeSchema = z.object({
  score: z
    .number({ error: 'A score is required' })
    .min(0, 'The score cannot be negative')
    .multipleOf(0.5, 'Marks are given in steps of half a mark'),
  feedback: richTextField({ label: 'Feedback', max: 2000 }).optional(),
});

export type OverrideGradeInput = z.infer<typeof overrideGradeSchema>;
export type ProctorEventsInput = z.infer<typeof proctorEventsSchema>;
export type CreateExamInput = z.infer<typeof createExamSchema>;
export type UpdateExamStatusInput = z.infer<typeof updateExamStatusSchema>;
export type SubmitExamInput = z.infer<typeof submitExamSchema>;
