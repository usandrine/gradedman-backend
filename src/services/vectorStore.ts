import AppDataSource from '../database/db';
import { MaterialChunk } from '../models/MaterialChunk';
import { embedQuery, embedTexts } from './embeddings';

export interface ChunkMatch {
  id: number;
  material_id: number;
  chunk_index: number;
  content: string;
  // 1 = identical meaning, 0 = unrelated
  similarity: number;
}

// Embeds the chunks and replaces whatever was stored for this material before
export async function saveChunks(materialId: number, chunks: string[]): Promise<number> {
  const embeddings = await embedTexts(chunks);

  await AppDataSource.transaction(async (manager) => {
    await manager.delete(MaterialChunk, { material_id: materialId });
    await manager.save(
      MaterialChunk,
      chunks.map((content, index) => ({
        material_id: materialId,
        chunk_index: index,
        content,
        embedding: embeddings[index],
      })),
      { chunk: 100 }
    );
  });

  return chunks.length;
}

// All chunks of a material in reading order, or an evenly spaced sample when there are more than `limit`
export async function getChunks(materialId: number, limit: number): Promise<MaterialChunk[]> {
  const chunks = await AppDataSource.getRepository(MaterialChunk).find({
    where: { material_id: materialId },
    order: { chunk_index: 'ASC' },
  });

  if (chunks.length <= limit) return chunks;

  const step = chunks.length / limit;
  return Array.from({ length: limit }, (_, i) => chunks[Math.floor(i * step)]);
}

// Finds the chunks of a material whose meaning is closest to the query
export async function searchChunks(materialId: number, query: string, limit = 5): Promise<ChunkMatch[]> {
  const queryVector = `[${(await embedQuery(query)).join(',')}]`;

  // <=> is pgvector's cosine distance operator
  return AppDataSource.query(
    `SELECT id, material_id, chunk_index, content, 1 - (embedding <=> $1::vector) AS similarity
       FROM material_chunks
      WHERE material_id = $2
      ORDER BY embedding <=> $1::vector
      LIMIT $3`,
    [queryVector, materialId, limit]
  );
}
