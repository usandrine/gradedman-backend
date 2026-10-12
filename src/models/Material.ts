import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { User } from './User';

// uploaded → processing → ready | failed
export type MaterialStatus = 'uploaded' | 'processing' | 'ready' | 'failed';

@Entity('materials')
export class Material {
  @PrimaryGeneratedColumn()
  id: number;

  // Name of the file as the teacher uploaded it
  @Column({ type: 'varchar', length: 255 })
  original_name: string;

  // Name on disk inside the uploads folder — never sent to the client
  @Column({ type: 'varchar', length: 255 })
  stored_name: string;

  @Column({ type: 'varchar', length: 150 })
  mime_type: string;

  @Column({ type: 'int' })
  size: number;

  @Column({ type: 'varchar', default: 'uploaded' })
  status: MaterialStatus;

  // How many chunks were stored in the vector store once processing finished
  @Column({ type: 'int', default: 0 })
  chunk_count: number;

  // Why processing failed — shown to the teacher
  @Column({ type: 'text', nullable: true })
  error_message: string | null;

  @Column({ type: 'int' })
  uploaded_by: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'uploaded_by' })
  uploader: User;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;
}
