import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, Index } from 'typeorm';
import { Submission } from './Submission';
import { ExamQuestion } from './ExamQuestion';

@Entity('submission_answers')
export class SubmissionAnswer {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'int' })
  submission_id: number;

  @ManyToOne(() => Submission, (submission) => submission.answers, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'submission_id' })
  submission: Submission;

  @Column({ type: 'int' })
  question_id: number;

  @ManyToOne(() => ExamQuestion, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'question_id' })
  question: ExamQuestion;

  // Short answer questions
  @Column({ type: 'text', nullable: true })
  answer_text: string | null;

  // Multiple choice questions — index into the question's options
  @Column({ type: 'int', nullable: true })
  selected_option: number | null;

  // Filled in by grading
  @Column({ type: 'real', nullable: true })
  score: number | null;

  @Column({ type: 'text', nullable: true })
  feedback: string | null;

  // Set when the teacher changed the mark by hand — grading again keeps it instead of asking the AI
  @Column({ type: 'boolean', default: false })
  graded_by_teacher: boolean;
}
