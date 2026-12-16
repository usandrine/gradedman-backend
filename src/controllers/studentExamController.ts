import { Request, Response } from 'express';
import AppDataSource from '../database/db';
import { Exam } from '../models/Exam';
import { ExamQuestion } from '../models/ExamQuestion';
import { Submission } from '../models/Submission';
import { ApiResponse } from '../helpers/apiResponse';
import { closeAttempt, getDeadline, isPastGrace } from '../services/attempts';
import { ProctorEvent } from '../models/ProctorEvent';
import { ProctorEventsInput, SubmitExamInput } from '../validators/examValidators';

// Students must never receive the answers
const toStudentQuestion = ({ id, position, type, question, options, marks }: ExamQuestion) => ({
  id,
  position,
  type,
  question,
  options,
  marks,
});

const parseId = (req: Request) => {
  const id = Number(req.params.id);
  return Number.isInteger(id) ? id : null;
};

// What a student can do with exams
export class StudentExamController {
  // GET /api/exams/available  — published exams, each with this student's attempt (if any)
  static async listAvailable(req: Request, res: Response) {
    const studentId = req.user!.userId;

    const [exams, submissions] = await Promise.all([
      AppDataSource.getRepository(Exam).find({
        where: { status: 'published' },
        relations: { creator: true },
        select: { creator: { name: true } },
        order: { created_at: 'DESC' },
      }),
      AppDataSource.getRepository(Submission).find({ where: { student_id: studentId } }),
    ]);

    const submissionByExam = new Map(submissions.map((submission) => [submission.exam_id, submission]));

    const data = exams.map(({ creator, created_by, status, ...exam }) => {
      const submission = submissionByExam.get(exam.id);

      return {
        ...exam,
        teacher_name: creator.name,
        submission: submission
          ? {
              status: submission.status,
              started_at: submission.started_at,
              submitted_at: submission.submitted_at,
              score: submission.score,
            }
          : null,
      };
    });

    return ApiResponse.success(res, 'Exams retrieved', data);
  }

  // POST /api/exams/:id/start  — begins the attempt (or resumes it) and returns the questions
  static async start(req: Request, res: Response) {
    const examId = parseId(req);
    const studentId = req.user!.userId;

    if (!examId) {
      return ApiResponse.notFound(res, 'Exam not found');
    }

    const submissionRepo = AppDataSource.getRepository(Submission);
    // The exam and this student's attempt are looked up at the same time
    let [exam, submission] = await Promise.all([
      AppDataSource.getRepository(Exam).findOne({
        where: { id: examId },
        relations: { questions: true },
        order: { questions: { position: 'ASC' } },
      }),
      submissionRepo.findOne({ where: { exam_id: examId, student_id: studentId } }),
    ]);

    if (!exam) {
      return ApiResponse.notFound(res, 'Exam not found');
    }

    if (submission && submission.status !== 'in_progress') {
      return ApiResponse.conflict(res, 'You have already submitted this exam');
    }

    // Coming back to an attempt whose time is over: close it instead of handing out the questions again
    if (submission && isPastGrace(submission.started_at, exam.duration_minutes)) {
      await closeAttempt(submission, [], {
        timedOut: true,
        submittedAt: getDeadline(submission.started_at, exam.duration_minutes),
      });
      return ApiResponse.conflict(res, 'The time for this exam has run out');
    }

    if (!submission) {
      // An attempt that is already running may continue after the exam is unpublished, but no new ones start
      if (exam.status !== 'published') {
        return ApiResponse.notFound(res, 'Exam not found');
      }

      // The page can ask to start twice at the same moment (React does this in development).
      // ON CONFLICT DO NOTHING lets the second request reuse the first one's attempt instead of failing.
      await submissionRepo
        .createQueryBuilder()
        .insert()
        .values({ exam_id: exam.id, student_id: studentId })
        .orIgnore()
        .execute();

      submission = await submissionRepo.findOneOrFail({ where: { exam_id: exam.id, student_id: studentId } });
    }

    return ApiResponse.success(res, 'Exam started', {
      exam: {
        id: exam.id,
        title: exam.title,
        description: exam.description,
        duration_minutes: exam.duration_minutes,
        total_marks: exam.total_marks,
        questions: exam.questions.map(toStudentQuestion),
      },
      submission: {
        id: submission.id,
        started_at: submission.started_at,
        deadline: getDeadline(submission.started_at, exam.duration_minutes),
        // Lets the browser correct its countdown if its clock is wrong
        server_time: new Date(),
      },
    });
  }

  // POST /api/exams/:id/proctor-events  — the exam page reports tab switches, copy/paste attempts, etc.
  static async recordProctorEvents(req: Request, res: Response) {
    const { events } = req.body as ProctorEventsInput;
    const examId = parseId(req);

    const submission = examId
      ? await AppDataSource.getRepository(Submission).findOne({
          where: { exam_id: examId, student_id: req.user!.userId, status: 'in_progress' },
        })
      : null;

    // Only an exam that is being taken right now is monitored — anything else is quietly ignored
    if (submission) {
      await AppDataSource.getRepository(ProctorEvent).insert(
        events.map((event) => ({
          submission_id: submission.id,
          type: event.type,
          away_ms: event.type === 'tab_return' ? (event.awayMs ?? null) : null,
          chars: event.type === 'typing_burst' ? (event.chars ?? null) : null,
        }))
      );
    }

    return ApiResponse.success(res, 'Recorded');
  }

  // POST /api/exams/:id/submit  — hands in the answers and closes the attempt
  static async submit(req: Request, res: Response) {
    const { answers } = req.body as SubmitExamInput;
    const examId = parseId(req);
    const studentId = req.user!.userId;

    const submission = examId
      ? await AppDataSource.getRepository(Submission).findOne({
          where: { exam_id: examId, student_id: studentId },
          relations: { exam: true },
        })
      : null;

    if (!submission) {
      return ApiResponse.notFound(res, 'You have not started this exam');
    }

    if (submission.status !== 'in_progress') {
      return ApiResponse.conflict(res, 'You have already submitted this exam');
    }

    const { exam } = submission;
    const deadline = getDeadline(submission.started_at, exam.duration_minutes);

    // Too late, even counting the grace period: the attempt is closed without these answers
    if (isPastGrace(submission.started_at, exam.duration_minutes)) {
      await closeAttempt(submission, [], { timedOut: true, submittedAt: deadline });
      return ApiResponse.conflict(res, 'Time is up — your answers arrived after the exam closed');
    }

    const outcome = await closeAttempt(submission, answers, { timedOut: false, submittedAt: new Date() });

    if (!outcome) {
      return ApiResponse.conflict(res, 'You have already submitted this exam');
    }

    return ApiResponse.success(res, 'Exam submitted', { status: 'submitted', ...outcome });
  }
}
