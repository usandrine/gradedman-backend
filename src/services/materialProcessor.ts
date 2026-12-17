import fs from 'fs/promises';
import path from 'path';
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';
import AppDataSource from '../database/db';
import { Material } from '../models/Material';
import { UPLOAD_DIR } from '../middleware/upload';
import { extractText } from './textExtractor';
import { saveChunks } from './vectorStore';
import { isFileStorageEnabled, storeFile } from './fileStorage';
import { notify, notifyCourseStudents } from './notifications';

const splitter = new RecursiveCharacterTextSplitter({ chunkSize: 500, chunkOverlap: 50 });

// Errors whose message is safe and useful to show the teacher
class ProcessingError extends Error {}

const localPath = (material: Material) => path.join(UPLOAD_DIR, material.stored_name);

// The file from the local upload folder, or — after a redeploy wiped it — from Cloudinary
async function loadFile(material: Material): Promise<Buffer> {
  try {
    return await fs.readFile(localPath(material));
  } catch {
    if (!material.file_url) {
      throw new ProcessingError('The original file is no longer on the server. Delete this material and upload it again.');
    }
    const response = await fetch(material.file_url);
    if (!response.ok) throw new ProcessingError('The original file could not be downloaded. Please upload it again.');
    return Buffer.from(await response.arrayBuffer());
  }
}

// Copies the file to Cloudinary once, so it can be read in the app and survives redeploys.
// A storage failure does not stop the AI processing: only the reader is affected.
async function keepOriginal(material: Material, data: Buffer) {
  if (material.file_url || !isFileStorageEnabled()) return;

  try {
    const stored = await storeFile(data, material.stored_name);
    Object.assign(material, {
      file_url: stored.url,
      file_public_id: stored.publicId,
      file_resource_type: stored.resourceType,
      page_count: stored.pageCount,
    });
    await AppDataSource.getRepository(Material).update(material.id, {
      file_url: stored.url,
      file_public_id: stored.publicId,
      file_resource_type: stored.resourceType,
      page_count: stored.pageCount,
    });
  } catch (error) {
    console.error(`⚠️ Material ${material.id}: the original file could not be stored for reading:`, error);
  }
}

// The RAG ingestion pipeline:  document → text → chunks → embeddings → stored
// Never throws — the outcome is written to the material's status.
export async function processMaterial(materialId: number): Promise<void> {
  const materialRepo = AppDataSource.getRepository(Material);

  const material = await materialRepo.findOne({ where: { id: materialId }, relations: { course: true } });
  if (!material) return;

  // Processing again a material that already worked: students were told about it the first time
  const wasReadyBefore = material.chunk_count > 0;

  await materialRepo.update(materialId, { status: 'processing', error_message: null });

  try {
    const data = await loadFile(material);
    await keepOriginal(material, data);

    const text = await extractText(data, path.extname(material.stored_name).toLowerCase());

    if (text.length < 50) {
      throw new ProcessingError(
        'No readable text was found in this file. Scanned or image-only documents are not supported yet.'
      );
    }

    const chunks = await splitter.splitText(text);
    const chunkCount = await saveChunks(materialId, chunks);

    await materialRepo.update(materialId, { status: 'ready', chunk_count: chunkCount });
    console.log(`📄 Material ${materialId} processed: ${chunkCount} chunks`);

    // Safely on Cloudinary now — the local copy is no longer needed
    if (material.file_url) await fs.unlink(localPath(material)).catch(() => undefined);

    await notify(material.uploaded_by, {
      type: 'material_ready',
      title: `"${material.original_name}" is ready`,
      body: 'You can now generate questions from it.',
      link: `/dashboard/teacher/materials/${material.id}`,
    });

    if (material.course && !wasReadyBefore) {
      await notifyCourseStudents(material.course.id, {
        type: 'material_added',
        title: `New material in ${material.course.title}`,
        body: material.original_name,
        link: `/dashboard/student/materials/${material.id}`,
      });
    }
  } catch (error) {
    console.error(`❌ Failed to process material ${materialId}:`, error);

    const message =
      error instanceof ProcessingError
        ? error.message
        : 'This file could not be processed. It may be corrupted or password-protected.';

    await materialRepo.update(materialId, { status: 'failed', chunk_count: 0, error_message: message });

    await notify(material.uploaded_by, {
      type: 'material_failed',
      title: `"${material.original_name}" could not be processed`,
      body: message,
      link: '/dashboard/teacher/upload',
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
