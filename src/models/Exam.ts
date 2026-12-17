import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
  Index,
} from 'typeorm';
import { User } from './User';
import { Course } from './Course';
import { ExamQuestion } from './ExamQuestion';
import { Submission } from './Submission';

// draft: only the teacher sees it.  published: students can take it.
export type ExamStatus = 'draft' | 'published';

@Entity('exams')
export class Exam {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 150 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'int' })
  duration_minutes: number;

  @Column({ type: 'varchar', default: 'draft' })
  status: ExamStatus;

  // Stored so lists don't have to load every question
  @Column({ type: 'int' })
  question_count: number;

  @Column({ type: 'int' })
  total_marks: number;

  // Only students approved in this course see the exam. Exams made before courses existed have none.
  @Index()
  @Column({ type: 'int', nullable: true })
  course_id: number | null;

  @ManyToOne(() => Course, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'course_id' })
  course: Course | null;

  @Index()
  @Column({ type: 'int' })
  created_by: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'created_by' })
  creator: User;

  @OneToMany(() => ExamQuestion, (question) => question.exam, { cascade: ['insert'] })
  questions: ExamQuestion[];

  @OneToMany(() => Submission, (submission) => submission.exam)
  submissions: Submission[];

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;
}
