import { Router } from 'express';
import { QuestionController } from '../controllers/questionController';
import { authMiddleware, teacherOnly } from '../middleware/authMiddleware';
import { validate } from '../middleware/validate';
import { generateQuestionsSchema } from '../validators/questionValidators';

const router = Router();

router.use(authMiddleware, teacherOnly);

router.post('/generate', validate(generateQuestionsSchema), QuestionController.generate);

export default router;
