import AppDataSource from '../database/db';
import { ProctorEvent } from '../models/ProctorEvent';

export interface ProctoringSummary {
  // Times the student left the exam tab or window
  tab_switches: number;
  // Total time spent away, in seconds
  away_seconds: number;
  // Copy, cut, paste, drag-and-drop and right-click attempts (all of them were blocked)
  blocked_actions: number;
  // Times a lot of text appeared in an answer at once instead of being typed
  typing_bursts: number;
}

export const emptySummary = (): ProctoringSummary => ({ tab_switches: 0, away_seconds: 0, blocked_actions: 0, typing_bursts: 0 });

function summarize(events: ProctorEvent[]): ProctoringSummary {
  const summary = emptySummary();
  let awayMs = 0;

  for (const event of events) {
    if (event.type === 'tab_switch') summary.tab_switches++;
    else if (event.type === 'tab_return') awayMs += event.away_ms ?? 0;
    else if (event.type === 'typing_burst') summary.typing_bursts++;
    else summary.blocked_actions++;
  }

  summary.away_seconds = Math.round(awayMs / 1000);
  return summary;
}

// Summaries for every submission of one exam, keyed by submission id. Submissions without events are absent.
export async function getExamProctoringSummaries(examId: number): Promise<Map<number, ProctoringSummary>> {
  const events = await AppDataSource.getRepository(ProctorEvent)
    .createQueryBuilder('event')
    .innerJoin('event.submission', 'submission')
    .where('submission.exam_id = :examId', { examId })
    .getMany();

  const bySubmission = new Map<number, ProctorEvent[]>();
  for (const event of events) {
    bySubmission.set(event.submission_id, [...(bySubmission.get(event.submission_id) ?? []), event]);
  }

  return new Map([...bySubmission].map(([id, list]) => [id, summarize(list)]));
}

// One submission's summary plus the events in the order they happened
export async function getProctoringReport(submissionId: number) {
  const events = await AppDataSource.getRepository(ProctorEvent).find({
    where: { submission_id: submissionId },
    order: { created_at: 'ASC', id: 'ASC' },
  });

  return {
    ...summarize(events),
    events: events.map(({ type, away_ms, chars, created_at }) => ({ type, away_ms, chars, created_at })),
  };
}
