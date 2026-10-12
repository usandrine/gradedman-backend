import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { ApiResponse } from '../helpers/apiResponse';
import { UserRole } from '../models/User';

export interface AuthUser {
  userId: number;
  email: string;
  role: UserRole;
}

// Makes req.user available (and typed) on every Express request
declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const authMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return ApiResponse.unauthorized(res, 'No token provided');
  }

  try {
    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, env.JWT_SECRET) as AuthUser;

    req.user = {
      userId: decoded.userId,
      email: decoded.email,
      role: decoded.role,
    };

    next();
  } catch (error) {
    return ApiResponse.unauthorized(res, 'Invalid or expired token');
  }
};

// Restrict a route to one or more roles — use after authMiddleware
export const requireRole = (...roles: UserRole[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return ApiResponse.forbidden(res, `Only ${roles.join(' or ')}s can access this resource`);
    }
    next();
  };
};

export const teacherOnly = requireRole('teacher');
export const studentOnly = requireRole('student');
