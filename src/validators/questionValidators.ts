import { z } from 'zod';

export const QUESTION_TYPES = ['short_answer', 'multiple_choice'] as const;
export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
// What the teacher can ask for: one type, or 'mixed' for some of each
export const GENERATION_TYPES = [...QUESTION_TYPES, 'mixed'] as const;

export const MAX_QUESTIONS_PER_REQUEST = 20;

export const generateQuestionsSchema = z.object({
  materialId: z.coerce.number({ error: 'Please choose a material' }).int().positive(),
  count: z.coerce
    .number({ error: 'Number of questions is required' })
    .int()
    .min(1, 'Generate at least 1 question')
    .max(MAX_QUESTIONS_PER_REQUEST, `Generate at most ${MAX_QUESTIONS_PER_REQUEST} questions at a time`),
  difficulty: z.enum(DIFFICULTIES, { error: 'Difficulty must be easy, medium or hard' }),
  type: z.enum(GENERATION_TYPES, { error: 'Question type must be short_answer, multiple_choice or mixed' }),
  marks: z.coerce
    .number({ error: 'Marks per question is required' })
    .int()
    .min(1, 'Marks must be at least 1')
    .max(100, 'Marks must be at most 100'),
  // Optional focus area — when given, only the most relevant parts of the material are used
  topic: z.string().trim().max(200, 'Topic must be at most 200 characters').optional(),
});

export type GenerateQuestionsInput = z.infer<typeof generateQuestionsSchema>;
export type QuestionType = (typeof QUESTION_TYPES)[number];
export type GenerationType = (typeof GENERATION_TYPES)[number];
export type Difficulty = (typeof DIFFICULTIES)[number];
