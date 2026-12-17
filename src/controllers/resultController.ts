import { Request, Response } from 'express';
import AppDataSource from '../database/db';
import { Exam } from '../models/Exam';
import { Submission } from '../models/Submission';
import { SubmissionAnswer } from '../models/SubmissionAnswer';
import { ApiResponse } from '../helpers/apiResponse';
import { gradeSubmission } from '../services/grader';
import { emptySummary, getExamProctoringSummaries, getProctoringReport } from '../services/proctoring';
import { OverrideGradeInput } from '../validators/examValidators';
import { Notification } from '../models/Notification';
import { notify } from '../services/notifications';
import { IsNull } from 'typeorm';

const parseParam = (value: unknown) => {
  const id = Number(value);
  return Number.isInteger(id) ? id : null;
};

const findOwnExam = (req: Request) => {
  const id = parseParam(req.params.id);
  return id ? AppDataSource.getRepository(Exam).findOne({ where: { id, created_by: req.user!.userId } }) : null;
};

// A submission as shown on a result page. Answers and marking are only included once it is graded,
// so a student can never read the correct answers of an exam that is still being marked.
async function buildResult(submission: Submission, exam: Exam, student?: { name: string; email: string }) {
  const base = {
    submission_id: submission.id,
    exam: { id: exam.id, title: exam.title, total_marks: exam.total_marks, question_count: exam.question_count },
    student,
    status: submission.status,
    score: submission.score,
    submitted_at: submission.submitted_at,
    timed_out: submission.timed_out,
    grading_error: submission.grading_error,
  };

  if (submission.status !== 'graded') {
    return { ...base, answers: [] };
  }

  const answers = await AppDataSource.getRepository(SubmissionAnswer).find({
    where: { submission_id: submission.id },
    relations: { question: true },
    order: { question: { position: 'ASC' } },
  });

  return {
    ...base,
    answers: answers.map(({ question, ...answer }) => ({
      question_id: question.id,
      type: question.type,
      question: question.question,
      options: question.options,
      marks: question.marks,
      correct_option: question.correct_option,
      model_answer: question.answer,
      answer_text: answer.answer_text,
      selected_option: answer.selected_option,
      score: answer.score,
      feedback: answer.feedback,
      graded_by_teacher: answer.graded_by_teacher,
    })),
  };
}

export class ResultController {
  // GET /api/exams/:id/result  — the logged-in student's own result
  static async myResult(req: Request, res: Response) {
    const examId = parseParam(req.params.id);

    const submission = examId
      ? await AppDataSource.getRepository(Submission).findOne({
          where: { exam_id: examId, student_id: req.user!.userId },
          relations: { exam: true },
        })
      : null;

    if (!submission || submission.status === 'in_progress') {
      return ApiResponse.notFound(res, 'You have not submitted this exam');
    }

    const result = await buildResult(submission, submission.exam);

    // Students don't need the technical reason grading failed
    return ApiResponse.success(res, 'Result retrieved', { ...result, grading_error: result.grading_error ? true : null });
  }

  // GET /api/exams/:id/submissions  — everyone who has handed in this exam (teacher)
  static async listSubmissions(req: Request, res: Response) {
    const examId = parseParam(req.params.id);

    // All three at once. The submissions and events are only used once the exam is confirmed to be this teacher's.
    const [exam, submissions, proctoring] = examId
      ? await Promise.all([
          findOwnExam(req),
          AppDataSource.getRepository(Submission).find({
            where: { exam_id: examId },
            relations: { student: true },
            order: { submitted_at: 'DESC' },
          }),
          getExamProctoringSummaries(examId),
        ])
      : [null, [], new Map()];

    if (!exam) {
      return ApiResponse.notFound(res, 'Exam not found');
    }

    return ApiResponse.success(res, 'Submissions retrieved', {
      exam: { id: exam.id, title: exam.title, total_marks: exam.total_marks, question_count: exam.question_count },
      submissions: submissions.map((submission) => ({
        proctoring: proctoring.get(submission.id) ?? emptySummary(),
        id: submission.id,
        student: { name: submission.student.name, email: submission.student.email },
        status: submission.status,
        score: submission.score,
        started_at: submission.started_at,
        submitted_at: submission.submitted_at,
        timed_out: submission.timed_out,
        grading_error: submission.grading_error,
      })),
    });
  }

  // Loads one submission of one of the teacher's exams
  private static async findSubmission(req: Request) {
    const examId = parseParam(req.params.id);
    const submissionId = parseParam(req.params.submissionId);

    if (!examId || !submissionId) return null;

    // Looked up together; the submission only counts if the exam belongs to this teacher
    const [exam, submission] = await Promise.all([
      findOwnExam(req),
      AppDataSource.getRepository(Submission).findOne({
        where: { id: submissionId, exam_id: examId },
        relations: { student: true },
      }),
    ]);

    return exam && submission ? { exam, submission } : null;
  }

  // A teacher's view of one submission: the marked answers and the proctoring report, fetched together
  private static async teacherView(submission: Submission, exam: Exam) {
    const { name, email } = submission.student;
    const [result, proctoring] = await Promise.all([
      buildResult(submission, exam, { name, email }),
      getProctoringReport(submission.id),
    ]);
    return { ...result, proctoring };
  }

  // GET /api/exams/:id/submissions/:submissionId  — one student's marked answers (teacher)
  static async getSubmission(req: Request, res: Response) {
    const found = await ResultController.findSubmission(req);

    if (!found) {
      return ApiResponse.notFound(res, 'Submission not found');
    }

    const { exam, submission } = found;

    return ApiResponse.success(res, 'Submission retrieved', await ResultController.teacherView(submission, exam));
  }

  // POST /api/exams/:id/submissions/:submissionId/grade  — run grading again (teacher)
  static async regrade(req: Request, res: Response) {
    const found = await ResultController.findSubmission(req);

    if (!found) {
      return ApiResponse.notFound(res, 'Submission not found');
    }

    const { exam, submission } = found;

    if (submission.status === 'in_progress') {
      return ApiResponse.conflict(res, 'This student has not submitted yet');
    }

    // Awaited, unlike the automatic run after submitting — the teacher is waiting for the outcome
    await gradeSubmission(submission.id);

    const fresh = await AppDataSource.getRepository(Submission).findOneOrFail({
      where: { id: submission.id },
      relations: { student: true },
    });

    return ApiResponse.success(
      res,
      fresh.grading_error ? 'Grading failed again' : 'Submission graded',
      await ResultController.teacherView(fresh, exam)
    );
  }

  // PATCH /api/exams/:id/submissions/:submissionId/answers/:questionId  — the teacher sets one answer's mark by hand
  static async overrideGrade(req: Request, res: Response) {
    const { score, feedback } = req.body as OverrideGradeInput;
    const found = await ResultController.findSubmission(req);
    const questionId = parseParam(req.params.questionId);

    if (!found || !questionId) {
      return ApiResponse.notFound(res, 'Submission not found');
    }

    const { exam, submission } = found;

    if (submission.status !== 'graded') {
      return ApiResponse.conflict(res, 'Only a graded submission can be adjusted. Run the grading first.');
    }

    const answer = await AppDataSource.getRepository(SubmissionAnswer).findOne({
      where: { submission_id: submission.id, question_id: questionId },
      relations: { question: true },
    });

    if (!answer) {
      return ApiResponse.notFound(res, 'Answer not found');
    }

    if (score > answer.question.marks) {
      return ApiResponse.badRequest(res, `This question is worth at most ${answer.question.marks} marks`);
    }

    await AppDataSource.transaction(async (manager) => {
      await manager.update(SubmissionAnswer, answer.id, {
        score,
        // Left out → the existing feedback stays
        ...(feedback !== undefined && { feedback: feedback || null }),
        graded_by_teacher: true,
      });

      const { total } = await manager
        .createQueryBuilder(SubmissionAnswer, 'answer')
        .select('COALESCE(SUM(answer.score), 0)', 'total')
        .where('answer.submission_id = :id', { id: submission.id })
        .getRawOne();

      await manager.update(Submission, submission.id, { score: Number(total) });
    });

    const fresh = await AppDataSource.getRepository(Submission).findOneOrFail({
      where: { id: submission.id },
      relations: { student: true },
    });

    // A teacher often adjusts several answers in a row: one unread notice covers them all
    const link = `/dashboard/student/results/${exam.id}`;
    const alreadyTold = await AppDataSource.getRepository(Notification).exists({
      where: { user_id: fresh.student_id, type: 'mark_updated', link, read_at: IsNull() },
    });
    if (!alreadyTold) {
      await notify(fresh.student_id, {
        type: 'mark_updated',
        title: `Your teacher reviewed your marks for ${exam.title}`,
        body: 'Open your result to see the changes.',
        link,
      });
    }

    return ApiResponse.success(res, 'Mark updated', await ResultController.teacherView(fresh, exam));
  }
}
