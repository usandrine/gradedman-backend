import { In } from 'typeorm';
import AppDataSource from '../database/db';
import { ProctorEvent } from '../models/ProctorEvent';

export interface ProctoringSummary {
  // Times the student left the exam tab or window
  tab_switches: number;
  // Total time spent away, in seconds
  away_seconds: number;
  // Copy, cut, paste and right-click attempts (all of them were blocked)
  blocked_actions: number;
}

const emptySummary = (): ProctoringSummary => ({ tab_switches: 0, away_seconds: 0, blocked_actions: 0 });

function summarize(events: ProctorEvent[]): ProctoringSummary {
  const summary = emptySummary();
  let awayMs = 0;

  for (const event of events) {
    if (event.type === 'tab_switch') summary.tab_switches++;
    else if (event.type === 'tab_return') awayMs += event.away_ms ?? 0;
    else summary.blocked_actions++;
  }

  summary.away_seconds = Math.round(awayMs / 1000);
  return summary;
}

// Summaries for many submissions at once, keyed by submission id
export async function getProctoringSummaries(submissionIds: number[]): Promise<Map<number, ProctoringSummary>> {
  const summaries = new Map(submissionIds.map((id) => [id, emptySummary()]));
  if (submissionIds.length === 0) return summaries;

  const events = await AppDataSource.getRepository(ProctorEvent).find({
    where: { submission_id: In(submissionIds) },
  });

  const bySubmission = new Map<number, ProctorEvent[]>();
  for (const event of events) {
    bySubmission.set(event.submission_id, [...(bySubmission.get(event.submission_id) ?? []), event]);
  }
  for (const [id, list] of bySubmission) {
    summaries.set(id, summarize(list));
  }

  return summaries;
}

// One submission's summary plus the events in the order they happened
export async function getProctoringReport(submissionId: number) {
  const events = await AppDataSource.getRepository(ProctorEvent).find({
    where: { submission_id: submissionId },
    order: { created_at: 'ASC', id: 'ASC' },
  });

  return {
    ...summarize(events),
    events: events.map(({ type, away_ms, created_at }) => ({ type, away_ms, created_at })),
  };
}
