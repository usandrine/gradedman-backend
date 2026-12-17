import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { User } from './User';
import { Course } from './Course';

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

  // Older materials, uploaded before courses existed, have none
  @Index()
  @Column({ type: 'int', nullable: true })
  course_id: number | null;

  @ManyToOne(() => Course, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'course_id' })
  course: Course | null;

  // Where the original file is kept for reading (Cloudinary). Null when it was never stored there.
  @Column({ type: 'text', nullable: true })
  file_url: string | null;

  // Cloudinary's id and type for the file — needed to delete it. Never sent to the client.
  @Column({ type: 'varchar', length: 255, nullable: true })
  file_public_id: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  file_resource_type: string | null;

  // Number of pages — known for PDFs, which are shown page by page
  @Column({ type: 'int', nullable: true })
  page_count: number | null;

  @Index()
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
