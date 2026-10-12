import { Response } from 'express';

export class ApiResponse {
  static success(res: Response, message: string, data?: any, statusCode = 200) {
    return res.status(statusCode).json({ success: true, message, data });
  }

  static created(res: Response, message: string, data?: any) {
    return res.status(201).json({ success: true, message, data });
  }

  static badRequest(res: Response, message: string, errors?: any) {
    return res.status(400).json({ success: false, message, errors });
  }

  static unauthorized(res: Response, message = 'Unauthorized') {
    return res.status(401).json({ success: false, message });
  }

  static forbidden(res: Response, message = 'Forbidden') {
    return res.status(403).json({ success: false, message });
  }

  static notFound(res: Response, message = 'Not found') {
    return res.status(404).json({ success: false, message });
  }

  static conflict(res: Response, message: string) {
    return res.status(409).json({ success: false, message });
  }

  static serverError(res: Response, message = 'Internal server error') {
    return res.status(500).json({ success: false, message });
  }
}