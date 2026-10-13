import { Request, Response } from 'express';
import AppDataSource from '../database/db';
import { Material } from '../models/Material';
import { ApiResponse } from '../helpers/apiResponse';
import { generateQuestions } from '../services/questionGenerator';
import { GenerateQuestionsInput } from '../validators/questionValidators';

export class QuestionController {
  // POST /api/questions/generate
  // Returns the questions without saving them — the teacher reviews and edits them first
  static async generate(req: Request, res: Response) {
    const input = req.body as GenerateQuestionsInput;

    const material = await AppDataSource.getRepository(Material).findOne({
      where: { id: input.materialId, uploaded_by: req.user!.userId },
    });

    if (!material) {
      return ApiResponse.notFound(res, 'Material not found');
    }

    if (material.status !== 'ready') {
      return ApiResponse.conflict(res, 'This material is not ready yet. Wait for processing to finish.');
    }

    const questions = await generateQuestions(input);

    const message =
      questions.length < input.count
        ? `Only ${questions.length} of ${input.count} questions could be written from this material`
        : 'Questions generated';

    return ApiResponse.success(res, message, {
      material: { id: material.id, original_name: material.original_name },
      requested: input.count,
      questions,
    });
  }
}
