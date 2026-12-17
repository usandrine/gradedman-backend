import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import multer from 'multer';

export const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
// Cloudinary's free plan accepts files up to 10 MB
export const MAX_FILE_SIZE_MB = 10;

// extension → mime type. Only formats the AI pipeline can extract text from.
export const ALLOWED_FILE_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Rejected uploads carry a status so the global error handler answers 400, not 500
export class UploadError extends Error {
  status = 400;
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  // Random name on disk — the original name is user input and is only kept in the database
  filename: (req, file, cb) => cb(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
});

export const uploadMaterial = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE_MB * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();

    if (ALLOWED_FILE_TYPES[ext] !== file.mimetype) {
      return cb(new UploadError('Only PDF, DOCX and PPTX files are allowed'));
    }
    cb(null, true);
  },
}).single('file');
