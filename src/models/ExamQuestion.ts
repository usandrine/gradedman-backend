import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, Index } from 'typeorm';
import { Exam } from './Exam';
import type { Difficulty, QuestionType } from '../validators/questionValidators';

@Entity('exam_questions')
export class ExamQuestion {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'int' })
  exam_id: number;

  @ManyToOne(() => Exam, (exam) => exam.questions, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'exam_id' })
  exam: Exam;

  // Order of the question inside the exam, starting at 0
  @Column({ type: 'int' })
  position: number;

  @Column({ type: 'varchar' })
  type: QuestionType;

  @Column({ type: 'varchar' })
  difficulty: Difficulty;

  @Column({ type: 'text' })
  question: string;

  // Multiple choice only — empty for short answer
  @Column({ type: 'jsonb', default: () => "'[]'" })
  options: string[];

  // Multiple choice only — index into options. Never sent to students.
  @Column({ type: 'int', nullable: true })
  correct_option: number | null;

  // Model answer (short answer) or explanation (multiple choice). Never sent to students.
  @Column({ type: 'text' })
  answer: string;

  @Column({ type: 'int' })
  marks: number;
}
