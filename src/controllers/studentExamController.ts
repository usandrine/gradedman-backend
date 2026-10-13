import { Request, Response } from 'express';
import AppDataSource from '../database/db';
import { Exam } from '../models/Exam';
import { ExamQuestion } from '../models/ExamQuestion';
import { Submission } from '../models/Submission';
import { SubmissionAnswer } from '../models/SubmissionAnswer';
import { ApiResponse } from '../helpers/apiResponse';
import { gradeSubmission } from '../services/grader';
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

const getDeadline = (submission: Submission, exam: Exam) =>
  new Date(submission.started_at.getTime() + exam.duration_minutes * 60_000);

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

    const exam = examId
      ? await AppDataSource.getRepository(Exam).findOne({
          where: { id: examId },
          relations: { questions: true },
          order: { questions: { position: 'ASC' } },
        })
      : null;

    if (!exam) {
      return ApiResponse.notFound(res, 'Exam not found');
    }

    const submissionRepo = AppDataSource.getRepository(Submission);
    let submission = await submissionRepo.findOne({ where: { exam_id: exam.id, student_id: studentId } });

    if (submission && submission.status !== 'in_progress') {
      return ApiResponse.conflict(res, 'You have already submitted this exam');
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
        deadline: getDeadline(submission, exam),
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

    const submissionRepo = AppDataSource.getRepository(Submission);
    const submission = examId
      ? await submissionRepo.findOne({ where: { exam_id: examId, student_id: studentId } })
      : null;

    if (!submission) {
      return ApiResponse.notFound(res, 'You have not started this exam');
    }

    if (submission.status !== 'in_progress') {
      return ApiResponse.conflict(res, 'You have already submitted this exam');
    }

    const questions = await AppDataSource.getRepository(ExamQuestion).find({ where: { exam_id: submission.exam_id } });
    const answerByQuestion = new Map(answers.map((answer) => [answer.questionId, answer]));

    // One row per question — unanswered ones are stored empty so grading sees every question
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
      // Closing the attempt first means only one of two simultaneous submits can get through
      const closed = await manager.update(
        Submission,
        { id: submission.id, status: 'in_progress' },
        { status: 'submitted', submitted_at: new Date() }
      );
      if (closed.affected !== 1) return false;

      await manager.insert(SubmissionAnswer, rows);
      return true;
    });

    if (!accepted) {
      return ApiResponse.conflict(res, 'You have already submitted this exam');
    }

    // Not awaited: grading continues after the response is sent. The client polls for the result.
    void gradeSubmission(submission.id);

    return ApiResponse.success(res, 'Exam submitted', {
      status: 'submitted',
      answered: rows.filter((row) => row.answer_text !== null || row.selected_option !== null).length,
      total: rows.length,
    });
  }
}
