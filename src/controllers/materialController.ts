import fs from 'fs/promises';
import path from 'path';
import { Request, Response } from 'express';
import AppDataSource from '../database/db';
import { Material } from '../models/Material';
import { ApiResponse } from '../helpers/apiResponse';
import { UPLOAD_DIR } from '../middleware/upload';
import { processMaterial } from '../services/materialProcessor';

// stored_name is an internal detail — the client only needs the rest
const toPublicMaterial = ({ stored_name, ...publicMaterial }: Material) => publicMaterial;

const removeFile = (storedName: string) =>
  fs.unlink(path.join(UPLOAD_DIR, storedName)).catch(() => undefined);

// Loads a material by the :id param, but only if it belongs to the logged-in teacher
const findOwnMaterial = (req: Request) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id)) return null;

  return AppDataSource.getRepository(Material).findOne({
    where: { id, uploaded_by: req.user!.userId },
  });
};

export class MaterialController {
  // POST /api/materials  (multipart/form-data, field name: "file")
  static async upload(req: Request, res: Response) {
    const file = req.file;

    if (!file) {
      return ApiResponse.badRequest(res, 'Please choose a file to upload');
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
          uploaded_by: req.user!.userId,
        })
      );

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
      order: { created_at: 'DESC' },
    });

    return ApiResponse.success(res, 'Materials retrieved', materials.map(toPublicMaterial));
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
    await AppDataSource.getRepository(Material).save(material);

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

    return ApiResponse.success(res, 'Material deleted');
  }
}
