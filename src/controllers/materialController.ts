import fs from 'fs/promises';
import path from 'path';
import { Request, Response } from 'express';
import AppDataSource from '../database/db';
import { Material } from '../models/Material';
import { MaterialChunk } from '../models/MaterialChunk';
import { Enrollment } from '../models/Enrollment';
import { ApiResponse } from '../helpers/apiResponse';
import { UPLOAD_DIR } from '../middleware/upload';
import { processMaterial } from '../services/materialProcessor';
import { deleteFile, pdfPageUrl, type ResourceType } from '../services/fileStorage';
import { findOwnCourse } from './courseController';
import { MoveMaterialInput } from '../validators/courseValidators';

// Storage details are internal — the client only needs the rest
const toPublicMaterial = ({
  stored_name,
  file_public_id,
  file_resource_type,
  file_url,
  uploader,
  ...publicMaterial
}: Material) => ({ ...publicMaterial, course: publicMaterial.course ? { id: publicMaterial.course.id, title: publicMaterial.course.title } : null });

const removeFile = (storedName: string) =>
  fs.unlink(path.join(UPLOAD_DIR, storedName)).catch(() => undefined);

// Loads a material by the :id param, but only if it belongs to the logged-in teacher
const findOwnMaterial = (req: Request) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id)) return null;

  return AppDataSource.getRepository(Material).findOne({
    where: { id, uploaded_by: req.user!.userId },
    relations: { course: true },
  });
};

// Roughly one screen of text per page in the text reader
const TEXT_PAGE_CHARS = 3000;

// The material's text rebuilt from its chunks, cut into pages. Used when the original file can't be shown.
async function textPages(materialId: number): Promise<string[]> {
  const chunks = await AppDataSource.getRepository(MaterialChunk).find({
    where: { material_id: materialId },
    select: { content: true, chunk_index: true },
    order: { chunk_index: 'ASC' },
  });

  // Neighbouring chunks share up to 50 characters (the splitter's overlap) — drop the repeat
  let text = '';
  for (const { content } of chunks) {
    let overlap = Math.min(60, text.length, content.length);
    while (overlap > 0 && !text.endsWith(content.slice(0, overlap))) overlap--;
    text += (text && overlap === 0 ? '\n' : '') + content.slice(overlap);
  }

  const pages: string[] = [];
  let rest = text.trim();
  while (rest.length > 0) {
    if (rest.length <= TEXT_PAGE_CHARS) {
      pages.push(rest);
      break;
    }
    // Break at the last paragraph (or sentence) end before the limit, so pages don't cut words
    const window = rest.slice(0, TEXT_PAGE_CHARS);
    const cut = Math.max(window.lastIndexOf('\n\n'), window.lastIndexOf('. ') + 1, TEXT_PAGE_CHARS / 2);
    pages.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return pages;
}

export class MaterialController {
  // POST /api/materials  (multipart/form-data: "courseId" and "file")
  static async upload(req: Request, res: Response) {
    const file = req.file;

    if (!file) {
      return ApiResponse.badRequest(res, 'Please choose a file to upload');
    }

    const course = await findOwnCourse(req.body?.courseId, req.user!.userId);

    if (!course) {
      await removeFile(file.filename);
      return ApiResponse.badRequest(res, 'Please choose one of your courses for this material');
    }

    const materialRepo = AppDataSource.getRepository(Material);

    try {
      const material = await materialRepo.save(
        materialRepo.create({
          // multer decodes names as latin1 — convert so accented names survive
          original_name: Buffer.from(file.originalname, 'latin1').toString('utf8'),
          stored_name: file.filename,
          mime_type: file.mimetype,
          size: file.size,
          status: 'processing',
          course_id: course.id,
          uploaded_by: req.user!.userId,
        })
      );
      material.course = course;

      // Not awaited: the AI processing continues after the response is sent.
      // The client polls the material's status to follow it.
      void processMaterial(material.id);

      return ApiResponse.created(res, 'File uploaded — processing started', toPublicMaterial(material));
    } catch (error) {
      // Don't leave an orphan file behind if the database write fails
      await removeFile(file.filename);
      throw error;
    }
  }

  // GET /api/materials  — the logged-in teacher's own materials
  static async list(req: Request, res: Response) {
    const materials = await AppDataSource.getRepository(Material).find({
      where: { uploaded_by: req.user!.userId },
      relations: { course: true },
      order: { created_at: 'DESC' },
    });

    return ApiResponse.success(res, 'Materials retrieved', materials.map(toPublicMaterial));
  }

  // PATCH /api/materials/:id  — move a material to another of the teacher's courses
  static async move(req: Request, res: Response) {
    const { courseId } = req.body as MoveMaterialInput;
    const [material, course] = await Promise.all([findOwnMaterial(req), findOwnCourse(courseId, req.user!.userId)]);

    if (!material) return ApiResponse.notFound(res, 'Material not found');
    if (!course) return ApiResponse.badRequest(res, 'Please choose one of your courses');

    await AppDataSource.getRepository(Material).update(material.id, { course_id: course.id });
    material.course_id = course.id;
    material.course = course;

    return ApiResponse.success(res, `Moved to ${course.title}`, toPublicMaterial(material));
  }

  // GET /api/materials/:id/view  — what the reader needs to show the document.
  // For the teacher who uploaded it, and for students approved in its course.
  static async view(req: Request, res: Response) {
    const { userId, role } = req.user!;
    const id = Number(req.params.id);

    const material = Number.isInteger(id)
      ? await AppDataSource.getRepository(Material).findOne({ where: { id }, relations: { course: true } })
      : null;

    let allowed = false;
    if (material) {
      if (role === 'teacher') {
        allowed = material.uploaded_by === userId;
      } else if (material.course_id && material.status === 'ready') {
        allowed = await AppDataSource.getRepository(Enrollment).exists({
          where: { course_id: material.course_id, student_id: userId, status: 'approved' },
        });
      }
    }

    if (!material || !allowed) return ApiResponse.notFound(res, 'Material not found');

    const base = {
      id: material.id,
      original_name: material.original_name,
      mime_type: material.mime_type,
      status: material.status,
      course: material.course ? { id: material.course.id, title: material.course.title } : null,
    };

    const isPdf = material.mime_type === 'application/pdf';

    // PDF: one picture per page, made by Cloudinary
    if (isPdf && material.file_public_id && material.page_count) {
      const publicId = material.file_public_id;
      const pages = Array.from({ length: material.page_count }, (_, i) => pdfPageUrl(publicId, i + 1)!);
      return ApiResponse.success(res, 'Material retrieved', { ...base, kind: 'pdf', pages, file_url: null });
    }

    // Word and PowerPoint: shown by Microsoft's free online viewer, which needs the file's public link
    if (!isPdf && material.file_url) {
      return ApiResponse.success(res, 'Material retrieved', { ...base, kind: 'office', pages: [], file_url: material.file_url });
    }

    // Original not available (uploaded before storage was set up): read the extracted text instead
    return ApiResponse.success(res, 'Material retrieved', {
      ...base,
      kind: 'text',
      pages: await textPages(material.id),
      file_url: null,
    });
  }

  // POST /api/materials/:id/process  — run the AI processing again (e.g. after a failure)
  static async process(req: Request, res: Response) {
    const material = await findOwnMaterial(req);

    if (!material) {
      return ApiResponse.notFound(res, 'Material not found');
    }

    if (material.status === 'processing') {
      return ApiResponse.conflict(res, 'This material is already being processed');
    }

    material.status = 'processing';
    material.error_message = null;
    await AppDataSource.getRepository(Material).update(material.id, { status: 'processing', error_message: null });

    void processMaterial(material.id);

    return ApiResponse.success(res, 'Processing started', toPublicMaterial(material));
  }

  // DELETE /api/materials/:id
  static async remove(req: Request, res: Response) {
    const material = await findOwnMaterial(req);

    if (!material) {
      return ApiResponse.notFound(res, 'Material not found');
    }

    // The material's chunks are removed with it (ON DELETE CASCADE)
    await AppDataSource.getRepository(Material).remove(material);
    await removeFile(material.stored_name);

    if (material.file_public_id) {
      await deleteFile(material.file_public_id, material.file_resource_type as ResourceType).catch((error) =>
        console.error(`⚠️ Could not delete material ${material.id} from Cloudinary:`, error)
      );
    }

    return ApiResponse.success(res, 'Material deleted');
  }
}
