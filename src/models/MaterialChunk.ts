import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, Index } from 'typeorm';
import { Material } from './Material';
import { EMBEDDING_DIMENSIONS } from '../services/embeddings';

// One small piece of a material's text plus its embedding — this table is the vector store
@Entity('material_chunks')
export class MaterialChunk {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'int' })
  material_id: number;

  @ManyToOne(() => Material, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'material_id' })
  material: Material;

  // Position of the chunk inside the document
  @Column({ type: 'int' })
  chunk_index: number;

  @Column({ type: 'text' })
  content: string;

  // pgvector column. Not selected by default — vectors are large and only needed for search.
  @Column({ type: 'vector', length: EMBEDDING_DIMENSIONS, select: false })
  embedding: number[];
}
