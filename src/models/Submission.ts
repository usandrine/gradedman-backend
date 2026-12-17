import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
  Unique,
  Index,
} from 'typeorm';
import { Exam } from './Exam';
import { User } from './User';
import { SubmissionAnswer } from './SubmissionAnswer';

// in_progress → submitted → graded
export type SubmissionStatus = 'in_progress' | 'submitted' | 'graded';

// One student's attempt at one exam. A student gets a single attempt per exam.
@Entity('submissions')
@Unique(['exam_id', 'student_id'])
export class Submission {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  exam_id: number;

  @ManyToOne(() => Exam, (exam) => exam.submissions, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'exam_id' })
  exam: Exam;

  @Index()
  @Column({ type: 'int' })
  student_id: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'student_id' })
  student: User;

  @Column({ type: 'varchar', default: 'in_progress' })
  status: SubmissionStatus;

  // The timer runs from here — the server decides the deadline, not the browser
  @CreateDateColumn({ type: 'timestamptz' })
  started_at: Date;

  @Column({ type: 'timestamptz', nullable: true })
  submitted_at: Date | null;

  // Filled in by grading
  @Column({ type: 'real', nullable: true })
  score: number | null;

  // True when the server closed the attempt because time ran out before the student handed it in
  @Column({ type: 'boolean', default: false })
  timed_out: boolean;

  // Why automatic grading failed — the teacher can run it again
  @Column({ type: 'text', nullable: true })
  grading_error: string | null;

  @OneToMany(() => SubmissionAnswer, (answer) => answer.submission, { cascade: ['insert'] })
  answers: SubmissionAnswer[];
}
