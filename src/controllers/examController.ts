import { Request, Response } from 'express';
import AppDataSource from '../database/db';
import { Exam } from '../models/Exam';
import { ExamQuestion } from '../models/ExamQuestion';
import { ApiResponse } from '../helpers/apiResponse';
import { CreateExamInput, UpdateExamStatusInput } from '../validators/examValidators';

// Loads an exam by the :id param, but only if it belongs to the logged-in teacher
const findOwnExam = (req: Request, withQuestions = false) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id)) return null;

  return AppDataSource.getRepository(Exam).findOne({
    where: { id, created_by: req.user!.userId },
    relations: withQuestions ? { questions: true } : undefined,
    order: withQuestions ? { questions: { position: 'ASC' } } : undefined,
  });
};

// The teacher's side of exams. What students can do lives in studentExamController.
export class ExamController {
  // POST /api/exams  — saves reviewed questions as a draft exam
  static async create(req: Request, res: Response) {
    const { title, description, durationMinutes, questions } = req.body as CreateExamInput;

    const examRepo = AppDataSource.getRepository(Exam);

    const exam = await examRepo.save(
      examRepo.create({
        title,
        description: description || null,
        duration_minutes: durationMinutes,
        question_count: questions.length,
        total_marks: questions.reduce((sum, question) => sum + question.marks, 0),
        created_by: req.user!.userId,
        questions: questions.map((question, position) => ({
          ...question,
          position,
          // Short answer questions never carry options
          options: question.type === 'multiple_choice' ? question.options : [],
          correct_option: question.type === 'multiple_choice' ? question.correct_option : null,
        })) as ExamQuestion[],
      })
    );

    const { questions: _questions, ...summary } = exam;
    return ApiResponse.created(res, 'Exam saved as a draft', { ...summary, submission_count: 0 });
  }

  // GET /api/exams  — the logged-in teacher's exams, without their questions
  static async list(req: Request, res: Response) {
    const exams = await AppDataSource.getRepository(Exam)
      .createQueryBuilder('exam')
      .loadRelationCountAndMap('exam.submission_count', 'exam.submissions')
      .where('exam.created_by = :userId', { userId: req.user!.userId })
      .orderBy('exam.created_at', 'DESC')
      .getMany();

    return ApiResponse.success(res, 'Exams retrieved', exams);
  }

  // GET /api/exams/:id  — one exam with its questions and answers
  static async getOne(req: Request, res: Response) {
    const exam = await findOwnExam(req, true);

    if (!exam) {
      return ApiResponse.notFound(res, 'Exam not found');
    }

    return ApiResponse.success(res, 'Exam retrieved', exam);
  }

  // PATCH /api/exams/:id/status  — publish or unpublish
  static async updateStatus(req: Request, res: Response) {
    const { status } = req.body as UpdateExamStatusInput;
    const exam = await findOwnExam(req);

    if (!exam) {
      return ApiResponse.notFound(res, 'Exam not found');
    }

    exam.status = status;
    await AppDataSource.getRepository(Exam).save(exam);

    return ApiResponse.success(
      res,
      status === 'published' ? 'Exam published — students can now take it' : 'Exam moved back to draft',
      exam
    );
  }

  // DELETE /api/exams/:id  — also removes its questions and any student submissions
  static async remove(req: Request, res: Response) {
    const exam = await findOwnExam(req);

    if (!exam) {
      return ApiResponse.notFound(res, 'Exam not found');
    }

    await AppDataSource.getRepository(Exam).remove(exam);

    return ApiResponse.success(res, 'Exam deleted');
  }
}
