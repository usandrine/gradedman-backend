import path from 'path';
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';
import AppDataSource from '../database/db';
import { Material } from '../models/Material';
import { UPLOAD_DIR } from '../middleware/upload';
import { extractText } from './textExtractor';
import { saveChunks } from './vectorStore';

const splitter = new RecursiveCharacterTextSplitter({ chunkSize: 500, chunkOverlap: 50 });

// Errors whose message is safe and useful to show the teacher
class ProcessingError extends Error {}

// The RAG ingestion pipeline:  document → text → chunks → embeddings → stored
// Never throws — the outcome is written to the material's status.
export async function processMaterial(materialId: number): Promise<void> {
  const materialRepo = AppDataSource.getRepository(Material);

  const material = await materialRepo.findOne({ where: { id: materialId } });
  if (!material) return;

  await materialRepo.update(materialId, { status: 'processing', error_message: null });

  try {
    const text = await extractText(path.join(UPLOAD_DIR, material.stored_name));

    if (text.length < 50) {
      throw new ProcessingError(
        'No readable text was found in this file. Scanned or image-only documents are not supported yet.'
      );
    }

    const chunks = await splitter.splitText(text);
    const chunkCount = await saveChunks(materialId, chunks);

    await materialRepo.update(materialId, { status: 'ready', chunk_count: chunkCount });
    console.log(`📄 Material ${materialId} processed: ${chunkCount} chunks`);
  } catch (error) {
    console.error(`❌ Failed to process material ${materialId}:`, error);

    await materialRepo.update(materialId, {
      status: 'failed',
      chunk_count: 0,
      error_message:
        error instanceof ProcessingError
          ? error.message
          : 'This file could not be processed. It may be corrupted or password-protected.',
    });
  }
}

// Processing runs in-process, so anything still "processing" at startup was cut off by a restart
export async function failInterruptedMaterials(): Promise<void> {
  await AppDataSource.getRepository(Material).update(
    { status: 'processing' },
    { status: 'failed', error_message: 'Processing was interrupted. Please try again.' }
  );
}
