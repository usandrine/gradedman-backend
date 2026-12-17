import { Router } from 'express';
import { CourseController } from '../controllers/courseController';
import { authMiddleware, studentOnly, teacherOnly } from '../middleware/authMiddleware';
import { validate } from '../middleware/validate';
import { courseSchema, decideEnrollmentsSchema } from '../validators/courseValidators';

const router = Router();

router.use(authMiddleware);

// Both roles — each gets its own view
router.get('/', CourseController.list);
router.get('/:id', CourseController.getOne);

// Students
router.post('/:id/enroll', studentOnly, CourseController.requestEnrollment);
router.delete('/:id/enroll', studentOnly, CourseController.cancelEnrollment);

// Teachers
router.post('/', teacherOnly, validate(courseSchema), CourseController.create);
router.put('/:id', teacherOnly, validate(courseSchema), CourseController.update);
router.delete('/:id', teacherOnly, CourseController.remove);
router.patch('/:id/enrollments', teacherOnly, validate(decideEnrollmentsSchema), CourseController.decideEnrollments);

export default router;
