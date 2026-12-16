import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import AppDataSource from '../database/db';
import { env } from '../config/env';
import { User } from '../models/User';
import { ApiResponse } from '../helpers/apiResponse';
import { LoginInput, RegisterInput } from '../validators/authValidators';

// 10 rounds is the recommended minimum and ~4x faster than 12. Hashes made with 12 still verify.
const BCRYPT_ROUNDS = 10;

const signToken = (user: User) =>
  jwt.sign({ userId: user.id, email: user.email, role: user.role }, env.JWT_SECRET, {
    expiresIn: '7d',
  });

// Never return the password hash in a response
const toPublicUser = ({ password, ...publicUser }: User) => publicUser;

export class AuthController {
  // POST /api/auth/register
  static async register(req: Request, res: Response) {
    const { name, email, password, role } = req.body as RegisterInput;

    const userRepo = AppDataSource.getRepository(User);

    // Hashing doesn't depend on the lookup, so both run at the same time.
    // Never store plain passwords.
    const [existing, hashedPassword] = await Promise.all([
      userRepo.findOne({ where: { email } }),
      bcrypt.hash(password, BCRYPT_ROUNDS),
    ]);
    if (existing) {
      return ApiResponse.conflict(res, 'Email already registered');
    }

    const user = await userRepo.save(userRepo.create({ name, email, password: hashedPassword, role }));

    return ApiResponse.created(res, 'Registration successful', {
      user: toPublicUser(user),
      token: signToken(user),
    });
  }

  // POST /api/auth/login
  static async login(req: Request, res: Response) {
    const { email, password } = req.body as LoginInput;

    const userRepo = AppDataSource.getRepository(User);
    const user = await userRepo.findOne({ where: { email } });

    if (!user || !(await bcrypt.compare(password, user.password))) {
      return ApiResponse.unauthorized(res, 'Invalid email or password');
    }

    if (!user.is_active) {
      return ApiResponse.forbidden(res, 'This account has been deactivated');
    }

    return ApiResponse.success(res, 'Login successful', {
      user: toPublicUser(user),
      token: signToken(user),
    });
  }

  // GET /api/auth/me  — get current logged-in user
  static async getMe(req: Request, res: Response) {
    const userRepo = AppDataSource.getRepository(User);
    const user = await userRepo.findOne({ where: { id: req.user!.userId } });

    // 401 (not 404) so the client drops a token whose account no longer exists
    if (!user || !user.is_active) {
      return ApiResponse.unauthorized(res, 'Account not found');
    }

    return ApiResponse.success(res, 'User retrieved', toPublicUser(user));
  }
}
