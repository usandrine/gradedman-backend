import { Router } from 'express';
import { MaterialController } from '../controllers/materialController';
import { authMiddleware, teacherOnly } from '../middleware/authMiddleware';
import { uploadMaterial } from '../middleware/upload';

const router = Router();

// Every material route is for logged-in teachers
router.use(authMiddleware, teacherOnly);

router.post('/', uploadMaterial, MaterialController.upload);
router.get('/', MaterialController.list);
router.post('/:id/process', MaterialController.process);
router.delete('/:id', MaterialController.remove);

export default router;
