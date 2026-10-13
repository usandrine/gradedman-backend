import { Request, Response } from 'express';
import AppDataSource from '../database/db';
import { Exam } from '../models/Exam';
import { Submission } from '../models/Submission';
import { SubmissionAnswer } from '../models/SubmissionAnswer';
import { ApiResponse } from '../helpers/apiResponse';
import { gradeSubmission } from '../services/grader';
import { getProctoringReport, getProctoringSummaries } from '../services/proctoring';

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
    const exam = await findOwnExam(req);

    if (!exam) {
      return ApiResponse.notFound(res, 'Exam not found');
    }

    const submissions = await AppDataSource.getRepository(Submission).find({
      where: { exam_id: exam.id },
      relations: { student: true },
      order: { submitted_at: 'DESC' },
    });

    const proctoring = await getProctoringSummaries(submissions.map((submission) => submission.id));

    return ApiResponse.success(res, 'Submissions retrieved', {
      exam: { id: exam.id, title: exam.title, total_marks: exam.total_marks, question_count: exam.question_count },
      submissions: submissions.map((submission) => ({
        proctoring: proctoring.get(submission.id),
        id: submission.id,
        student: { name: submission.student.name, email: submission.student.email },
        status: submission.status,
        score: submission.score,
        started_at: submission.started_at,
        submitted_at: submission.submitted_at,
        grading_error: submission.grading_error,
      })),
    });
  }

  // Loads one submission of one of the teacher's exams
  private static async findSubmission(req: Request) {
    const exam = await findOwnExam(req);
    const submissionId = parseParam(req.params.submissionId);

    if (!exam || !submissionId) return null;

    const submission = await AppDataSource.getRepository(Submission).findOne({
      where: { id: submissionId, exam_id: exam.id },
      relations: { student: true },
    });

    return submission ? { exam, submission } : null;
  }

  // GET /api/exams/:id/submissions/:submissionId  — one student's marked answers (teacher)
  static async getSubmission(req: Request, res: Response) {
    const found = await ResultController.findSubmission(req);

    if (!found) {
      return ApiResponse.notFound(res, 'Submission not found');
    }

    const { exam, submission } = found;
    const { name, email } = submission.student;

    return ApiResponse.success(res, 'Submission retrieved', {
      ...(await buildResult(submission, exam, { name, email })),
      proctoring: await getProctoringReport(submission.id),
    });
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
    const { name, email } = fresh.student;

    return ApiResponse.success(res, fresh.grading_error ? 'Grading failed again' : 'Submission graded', {
      ...(await buildResult(fresh, exam, { name, email })),
      proctoring: await getProctoringReport(fresh.id),
    });
  }
}
