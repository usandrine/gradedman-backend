import { Router } from 'express';
import { ExamController } from '../controllers/examController';
import { StudentExamController } from '../controllers/studentExamController';
import { ResultController } from '../controllers/resultController';
import { authMiddleware, studentOnly, teacherOnly } from '../middleware/authMiddleware';
import { validate } from '../middleware/validate';
import {
  createExamSchema,
  overrideGradeSchema,
  proctorEventsSchema,
  submitExamSchema,
  updateExamStatusSchema,
} from '../validators/examValidators';
import { moveMaterialSchema } from '../validators/courseValidators';

const router = Router();

router.use(authMiddleware);

// Students — "/available" must stay above "/:id" so it isn't read as an id
router.get('/available', studentOnly, StudentExamController.listAvailable);
router.post('/:id/start', studentOnly, StudentExamController.start);
router.post('/:id/submit', studentOnly, validate(submitExamSchema), StudentExamController.submit);
router.post(
  '/:id/proctor-events',
  studentOnly,
  validate(proctorEventsSchema),
  StudentExamController.recordProctorEvents
);
router.get('/:id/result', studentOnly, ResultController.myResult);

// Teachers
router.post('/', teacherOnly, validate(createExamSchema), ExamController.create);
router.get('/', teacherOnly, ExamController.list);
router.get('/:id', teacherOnly, ExamController.getOne);
router.put('/:id', teacherOnly, validate(createExamSchema), ExamController.update);
router.patch('/:id/course', teacherOnly, validate(moveMaterialSchema), ExamController.setCourse);
router.patch('/:id/status', teacherOnly, validate(updateExamStatusSchema), ExamController.updateStatus);
router.delete('/:id', teacherOnly, ExamController.remove);
router.get('/:id/submissions', teacherOnly, ResultController.listSubmissions);
router.get('/:id/submissions/:submissionId', teacherOnly, ResultController.getSubmission);
router.post('/:id/submissions/:submissionId/grade', teacherOnly, ResultController.regrade);
router.patch(
  '/:id/submissions/:submissionId/answers/:questionId',
  teacherOnly,
  validate(overrideGradeSchema),
  ResultController.overrideGrade
);

export default router;
