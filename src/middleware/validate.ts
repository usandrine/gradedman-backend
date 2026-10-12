import { Request, Response, NextFunction } from 'express';
import { ZodType } from 'zod';
import { ApiResponse } from '../helpers/apiResponse';

// Validates req.body against a Zod schema and replaces it with the parsed result
export const validate = (schema: ZodType) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body ?? {});

    if (!result.success) {
      const errors = result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }));
      return ApiResponse.badRequest(res, errors[0].message, errors);
    }

    req.body = result.data;
    next();
  };
};
