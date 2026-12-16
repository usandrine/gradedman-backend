import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn, Index } from 'typeorm';
import { Submission } from './Submission';

export const PROCTOR_EVENT_TYPES = [
  'tab_switch', // left the exam tab or window
  'tab_return', // came back — away_ms says how long they were gone
  'copy',
  'cut',
  'paste',
  'right_click',
  'drop', // dragged text into the page
  'typing_burst', // a lot of text appeared in an answer at once, without typing — chars says how much
] as const;

export type ProctorEventType = (typeof PROCTOR_EVENT_TYPES)[number];

// Something a student did during an exam that the teacher may want to know about
@Entity('proctor_events')
export class ProctorEvent {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'int' })
  submission_id: number;

  @ManyToOne(() => Submission, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'submission_id' })
  submission: Submission;

  @Column({ type: 'varchar' })
  type: ProctorEventType;

  // Only for tab_return
  @Column({ type: 'int', nullable: true })
  away_ms: number | null;

  // Only for typing_burst
  @Column({ type: 'int', nullable: true })
  chars: number | null;

  // Set by the server when the event arrives — the browser's clock is not trusted
  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;
}
