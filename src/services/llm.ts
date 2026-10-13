import { ApiError, GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { env } from '../config/env';

// The LLM behind question generation (and grading later): Google Gemini, on its free tier.
// To switch provider only this file has to change — callers just use generateJson().

// An AI failure with an HTTP status and a message that is safe to show the user.
// The global error handler in app.ts turns it into the response.
export class AiError extends Error {
  constructor(
    message: string,
    public status = 502
  ) {
    super(message);
  }
}

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (!env.GEMINI_API_KEY) {
    throw new AiError('AI is not configured on the server. Add GEMINI_API_KEY to the .env file.', 503);
  }

  client ??= new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  return client;
}

// Converts a Gemini SDK error into an AiError the teacher can understand
function toAiError(error: unknown): AiError {
  if (error instanceof AiError) return error;

  if (error instanceof ApiError) {
    console.error(`❌ Gemini API error ${error.status}:`, error.message);

    if (error.status === 429) {
      return new AiError('The free AI quota is used up for now. Wait a minute and try again.', 429);
    }
    if (error.status === 400 && /api key/i.test(error.message)) {
      return new AiError('The AI service rejected the server API key. Check GEMINI_API_KEY.', 502);
    }
    if (error.status === 401 || error.status === 403) {
      return new AiError('The AI service rejected the server API key. Check GEMINI_API_KEY.', 502);
    }
    if (error.status === 404) {
      return new AiError('None of the configured AI models are available. Check GEMINI_MODEL in the .env file.', 502);
    }
    if (error.status >= 500) {
      return new AiError('The AI service is overloaded right now. Please try again in a moment.', 502);
    }
    return new AiError('The AI service returned an error. Please try again.', 502);
  }

  console.error('❌ Unexpected AI error:', error);
  return new AiError('Could not reach the AI service. Check the server internet connection.', 502);
}

// Per model. The whole chain must finish well inside the browser's patience.
const REQUEST_TIMEOUT_MS = 45_000;
const FALLBACK_ROUNDS = 2;
const ROUND_DELAY_MS = 8_000;

// GEMINI_MODEL first, then the fallbacks, without duplicates
const MODEL_CHAIN = [...new Set([env.GEMINI_MODEL, ...env.GEMINI_FALLBACK_MODELS])];

const isKeyError = (error: unknown) =>
  error instanceof ApiError &&
  (error.status === 401 || error.status === 403 || (error.status === 400 && /api key/i.test(error.message)));

// On the free tier the newest model is often overloaded (503), slow (504), out of quota (429)
// or retired (404). Each of those is specific to one model, so move on to the next one.
async function withModelFallback<T>(request: (model: string) => Promise<T>): Promise<T> {
  let lastError: unknown;

  // Busy spells usually pass within seconds, so go through the whole chain a second time before giving up
  for (let round = 1; round <= FALLBACK_ROUNDS; round++) {
    if (round > 1) {
      await new Promise((resolve) => setTimeout(resolve, ROUND_DELAY_MS));
    }

    for (const model of MODEL_CHAIN) {
      try {
        return await request(model);
      } catch (error) {
        if (isKeyError(error)) throw error;

        lastError = error;
        const reason = error instanceof ApiError ? error.status : 'no response';
        console.warn(`⏳ Gemini model ${model} failed (${reason}) — trying the next model`);
      }
    }
  }

  throw lastError;
}

interface GenerateJsonParams<Schema extends z.ZodType> {
  system: string;
  prompt: string;
  // The shape the AI must reply in — the reply is validated against it
  schema: Schema;
}

// Sends one prompt to the LLM and returns its reply as validated, typed JSON
export async function generateJson<Schema extends z.ZodType>({
  system,
  prompt,
  schema,
}: GenerateJsonParams<Schema>): Promise<z.infer<Schema>> {
  try {
    const response = await withModelFallback((model) =>
      getClient().models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction: system,
          responseMimeType: 'application/json',
          responseJsonSchema: z.toJSONSchema(schema),
          httpOptions: { timeout: REQUEST_TIMEOUT_MS },
        },
      })
    );

    if (response.promptFeedback?.blockReason) {
      throw new AiError('The AI declined to work with this material. Try a different material or topic.', 422);
    }

    const finishReason = response.candidates?.[0]?.finishReason;
    if (finishReason === 'MAX_TOKENS') {
      throw new AiError('The AI response was cut off. Try generating fewer questions at a time.', 502);
    }

    const text = response.text;
    if (!text) {
      throw new AiError('The AI returned an empty response. Please try again.', 502);
    }

    const parsed = schema.safeParse(JSON.parse(text));
    if (!parsed.success) {
      console.error('❌ AI reply did not match the expected shape:', parsed.error.issues);
      throw new AiError('The AI returned a response in an unexpected format. Please try again.', 502);
    }

    return parsed.data;
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new AiError('The AI returned a response in an unexpected format. Please try again.', 502);
    }
    throw toAiError(error);
  }
}
