import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  // Where the frontend runs. Several are allowed, comma-separated (e.g. the Vercel domain and localhost).
  CLIENT_URL: z
    .string()
    .default('http://localhost:3000')
    .transform((value) => value.split(',').map((url) => url.trim().replace(/\/$/, '')).filter(Boolean)),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  // Let TypeORM create and update the tables from the models. On by default in development.
  // In production set DB_SYNC=true for the deploy that adds new tables or columns.
  DB_SYNC: z.enum(['true', 'false']).optional(),
  // Free key from https://aistudio.google.com/apikey — needed for question generation
  GEMINI_API_KEY: z.string().optional(),
  // Keeps the original files so teachers and students can read them in the app.
  // Copy "API environment variable" from the Cloudinary dashboard: cloudinary://<key>:<secret>@<cloud name>
  CLOUDINARY_URL: z
    .string()
    .regex(/^cloudinary:\/\/[^:]+:[^@]+@.+$/, 'CLOUDINARY_URL must look like cloudinary://<key>:<secret>@<cloud name>')
    .optional(),
  GEMINI_MODEL: z.string().default('gemini-3.5-flash'),
  // Tried in order when the main model is overloaded, out of quota or retired (comma-separated).
  // The "-latest" names are aliases that always point at Google's current models, so they don't go stale.
  GEMINI_FALLBACK_MODELS: z
    .string()
    .default('gemini-flash-lite-latest,gemini-3.1-flash-lite,gemini-flash-latest')
    .transform((value) => value.split(',').map((model) => model.trim()).filter(Boolean)),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment variables:');
  for (const issue of parsed.error.issues) {
    console.error(`   ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = parsed.data;
