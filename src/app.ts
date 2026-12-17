import 'reflect-metadata';
import express, { Application, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import multer from 'multer';

import { env } from './config/env';
import { MAX_FILE_SIZE_MB } from './middleware/upload';
import authRoutes from './routes/authRoutes';
import materialRoutes from './routes/materialRoutes';
import questionRoutes from './routes/questionRoutes';
import examRoutes from './routes/examRoutes';
import courseRoutes from './routes/courseRoutes';
import notificationRoutes from './routes/notificationRoutes';

const app: Application = express();

// Middleware
// The frontend is on another domain, so the browser asks permission (a preflight) before most calls.
// maxAge lets it cache the answer for a day instead of paying an extra round trip on every request.
app.use(cors({ origin: env.CLIENT_URL, credentials: true, maxAge: 86_400 }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Health check
app.get('/', (req: Request, res: Response) => {
  res.json({ message: 'Gradedman API is running ✅', version: '1.0.0' });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/materials', materialRoutes);
app.use('/api/questions', questionRoutes);
app.use('/api/exams', examRoutes);
app.use('/api/courses', courseRoutes);
app.use('/api/notifications', notificationRoutes);

// 404 handler — must come after all routes
app.use((req: Request, res: Response) => {
  res.status(404).json({ success: false, message: `Route ${req.originalUrl} not found` });
});

// Global error handler — must be registered last
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? `File is too large. Maximum size is ${MAX_FILE_SIZE_MB}MB`
        : err.message;
    return res.status(400).json({ success: false, message });
  }

  const status = err.status || 500;

  if (status >= 500) {
    console.error('❌ Error:', err);
  }

  res.status(status).json({
    success: false,
    message: status < 500 || env.NODE_ENV === 'development' ? err.message : 'Internal server error',
  });
});

export default app;
