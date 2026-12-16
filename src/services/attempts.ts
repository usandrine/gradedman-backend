import AppDataSource from '../database/db';
import { ExamQuestion } from '../models/ExamQuestion';
import { Submission } from '../models/Submission';
import { SubmissionAnswer } from '../models/SubmissionAnswer';
import { gradeSubmission } from './grader';
import type { SubmitExamInput } from '../validators/examValidators';

// Extra time after the deadline for the browser's automatic hand-in to arrive over a slow connection.
// Answers that arrive later than this are refused — the server, not the browser, decides when time is up.
export const SUBMIT_GRACE_MS = 60_000;

// How often attempts that were abandoned (browser closed, connection lost) are closed
const SWEEP_INTERVAL_MS = 60_000;

export const getDeadline = (startedAt: Date, durationMinutes: number) =>
  new Date(startedAt.getTime() + durationMinutes * 60_000);

export const isPastGrace = (startedAt: Date, durationMinutes: number, now = Date.now()) =>
  now > getDeadline(startedAt, durationMinutes).getTime() + SUBMIT_GRACE_MS;

interface CloseOptions {
  timedOut: boolean;
  submittedAt: Date;
}

// Closes an attempt that is still in progress, stores one answer row per question, and starts grading.
// Returns null when the attempt was already closed — e.g. two submits arriving at the same moment.
export async function closeAttempt(
  submission: Pick<Submission, 'id' | 'exam_id'>,
  answers: SubmitExamInput['answers'],
  { timedOut, submittedAt }: CloseOptions
): Promise<{ answered: number; total: number } | null> {
  const questions = await AppDataSource.getRepository(ExamQuestion).find({ where: { exam_id: submission.exam_id } });
  const answerByQuestion = new Map(answers.map((answer) => [answer.questionId, answer]));

  // Unanswered questions are stored empty so grading sees every question
  const rows = questions.map((question) => {
    const given = answerByQuestion.get(question.id);
    const isMultipleChoice = question.type === 'multiple_choice';
    const selected = given?.selectedOption ?? null;

    return {
      submission_id: submission.id,
      question_id: question.id,
      answer_text: isMultipleChoice ? null : given?.text?.trim() || null,
      selected_option: isMultipleChoice && selected !== null && selected < question.options.length ? selected : null,
    };
  });

  const accepted = await AppDataSource.transaction(async (manager) => {
    // Closing the attempt first means only one of two simultaneous closes can get through
    const closed = await manager.update(
      Submission,
      { id: submission.id, status: 'in_progress' },
      { status: 'submitted', submitted_at: submittedAt, timed_out: timedOut }
    );
    if (closed.affected !== 1) return false;

    if (rows.length > 0) await manager.insert(SubmissionAnswer, rows);
    return true;
  });

  if (!accepted) return null;

  // Not awaited: grading continues after the response is sent. The client polls for the result.
  void gradeSubmission(submission.id);

  return {
    answered: rows.filter((row) => row.answer_text !== null || row.selected_option !== null).length,
    total: rows.length,
  };
}

// Closes every attempt whose time (plus the grace period) has run out. They are handed in empty:
// the answers only ever lived in the student's browser, which never sent them.
export async function closeExpiredAttempts(): Promise<void> {
  const expired = await AppDataSource.getRepository(Submission)
    .createQueryBuilder('submission')
    .innerJoinAndSelect('submission.exam', 'exam')
    .where("submission.status = 'in_progress'")
    .andWhere(
      'submission.started_at + make_interval(mins => exam.duration_minutes) + make_interval(secs => :graceSeconds) < now()',
      { graceSeconds: SUBMIT_GRACE_MS / 1000 }
    )
    .getMany();

  for (const submission of expired) {
    const result = await closeAttempt(submission, [], {
      timedOut: true,
      submittedAt: getDeadline(submission.started_at, submission.exam.duration_minutes),
    });
    if (result) console.log(`⏰ Submission ${submission.id} closed: time ran out`);
  }
}

// Runs closeExpiredAttempts now and then every minute for as long as the server runs
export function startAttemptSweeper(): void {
  const sweep = () =>
    closeExpiredAttempts().catch((error) => console.error('❌ Failed to close expired attempts:', error));

  void sweep();
  setInterval(sweep, SWEEP_INTERVAL_MS).unref();
}
