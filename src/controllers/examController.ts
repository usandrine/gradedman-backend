import { Request, Response } from 'express';
import AppDataSource from '../database/db';
import { Exam } from '../models/Exam';
import { ExamQuestion } from '../models/ExamQuestion';
import { Submission } from '../models/Submission';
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

// Questions as they are stored, in the order the teacher gave them
const toQuestionRows = (questions: CreateExamInput['questions']) =>
  questions.map((question, position) => ({
    ...question,
    position,
    // Short answer questions never carry options
    options: question.type === 'multiple_choice' ? question.options : [],
    correct_option: question.type === 'multiple_choice' ? question.correct_option : null,
  }));

const countSubmissions = (examId: number) =>
  AppDataSource.getRepository(Submission).count({ where: { exam_id: examId } });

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
        questions: toQuestionRows(questions) as ExamQuestion[],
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
    const id = Number(req.params.id);
    // Both at once — the count is simply discarded when the exam turns out not to be this teacher's
    const [exam, submissionCount] = await Promise.all([
      findOwnExam(req, true),
      Number.isInteger(id) ? countSubmissions(id) : 0,
    ]);

    if (!exam) {
      return ApiResponse.notFound(res, 'Exam not found');
    }

    return ApiResponse.success(res, 'Exam retrieved', { ...exam, submission_count: submissionCount });
  }

  // PUT /api/exams/:id  — replaces the title, settings and questions.
  // Only before any student has started it: answers and marks are tied to the questions they were given.
  static async update(req: Request, res: Response) {
    const { title, description, durationMinutes, questions } = req.body as CreateExamInput;
    const exam = await findOwnExam(req);

    if (!exam) {
      return ApiResponse.notFound(res, 'Exam not found');
    }

    const saved = await AppDataSource.transaction(async (manager) => {
      // Checked inside the transaction, so an attempt started a moment ago is still seen
      if ((await manager.count(Submission, { where: { exam_id: exam.id } })) > 0) return false;

      await manager.delete(ExamQuestion, { exam_id: exam.id });
      await manager.insert(
        ExamQuestion,
        toQuestionRows(questions).map((question) => ({ ...question, exam_id: exam.id }))
      );
      await manager.update(Exam, exam.id, {
        title,
        description: description || null,
        duration_minutes: durationMinutes,
        question_count: questions.length,
        total_marks: questions.reduce((sum, question) => sum + question.marks, 0),
      });
      return true;
    });

    if (!saved) {
      return ApiResponse.conflict(
        res,
        'Students have already started this exam, so it can no longer be changed. Create a new exam instead.'
      );
    }

    const fresh = await findOwnExam(req, true);
    return ApiResponse.success(res, 'Exam updated', { ...fresh, submission_count: 0 });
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
