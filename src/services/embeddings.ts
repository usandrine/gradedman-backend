import type { FeatureExtractionPipeline } from '@huggingface/transformers';

// Text → vector. Runs a small open-source model locally, so no API key is needed.
// To switch provider (OpenAI, Voyage, ...) only this file has to change —
// but EMBEDDING_DIMENSIONS must match the new model and existing materials must be re-processed.
export const EMBEDDING_MODEL = 'Xenova/all-MiniLM-L6-v2';
export const EMBEDDING_DIMENSIONS = 384;

const BATCH_SIZE = 32;

let extractorPromise: Promise<FeatureExtractionPipeline> | null = null;

// The model is downloaded on first use (~25MB) and then cached on disk
const getExtractor = () => {
  if (!extractorPromise) {
    extractorPromise = import('@huggingface/transformers')
      .then(({ pipeline }) => pipeline('feature-extraction', EMBEDDING_MODEL) as Promise<FeatureExtractionPipeline>)
      .catch((error) => {
        // Let the next call try again instead of caching the failure forever
        extractorPromise = null;
        throw error;
      });
  }
  return extractorPromise;
};

export async function embedTexts(texts: string[]): Promise<number[][]> {
  const extractor = await getExtractor();
  const vectors: number[][] = [];

  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const output = await extractor(texts.slice(i, i + BATCH_SIZE), { pooling: 'mean', normalize: true });
    vectors.push(...(output.tolist() as number[][]));
  }

  return vectors;
}

export async function embedQuery(text: string): Promise<number[]> {
  const [vector] = await embedTexts([text]);
  return vector;
}
