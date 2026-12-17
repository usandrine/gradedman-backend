import { Router } from 'express';
import { MaterialController } from '../controllers/materialController';
import { authMiddleware, teacherOnly } from '../middleware/authMiddleware';
import { uploadMaterial } from '../middleware/upload';
import { validate } from '../middleware/validate';
import { moveMaterialSchema } from '../validators/courseValidators';

const router = Router();

router.use(authMiddleware);

// Teachers and enrolled students — the controller checks who may read it
router.get('/:id/view', MaterialController.view);

// Everything else is for the teacher who owns the material
router.post('/', teacherOnly, uploadMaterial, MaterialController.upload);
router.get('/', teacherOnly, MaterialController.list);
router.patch('/:id', teacherOnly, validate(moveMaterialSchema), MaterialController.move);
router.post('/:id/process', teacherOnly, MaterialController.process);
router.delete('/:id', teacherOnly, MaterialController.remove);

export default router;
