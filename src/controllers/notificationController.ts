import { Request, Response } from 'express';
import { In, IsNull } from 'typeorm';
import AppDataSource from '../database/db';
import { Notification } from '../models/Notification';
import { ApiResponse } from '../helpers/apiResponse';

const LIST_LIMIT = 30;

export class NotificationController {
  // GET /api/notifications  — the latest notifications and how many are unread
  static async list(req: Request, res: Response) {
    const userId = req.user!.userId;
    const repo = AppDataSource.getRepository(Notification);

    const [items, unread] = await Promise.all([
      repo.find({ where: { user_id: userId }, order: { created_at: 'DESC' }, take: LIST_LIMIT }),
      repo.count({ where: { user_id: userId, read_at: IsNull() } }),
    ]);

    return ApiResponse.success(res, 'Notifications retrieved', {
      items: items.map(({ user_id, ...item }) => item),
      unread,
    });
  }

  // PATCH /api/notifications/read  — body { ids: number[] } marks those, no ids marks every one
  static async markRead(req: Request, res: Response) {
    const ids: unknown = req.body?.ids;
    const chosen = Array.isArray(ids) ? ids.filter((id) => Number.isInteger(id)).slice(0, 200) : null;

    await AppDataSource.getRepository(Notification).update(
      {
        user_id: req.user!.userId,
        read_at: IsNull(),
        ...(chosen ? { id: In(chosen) } : {}),
      },
      { read_at: new Date() }
    );

    return ApiResponse.success(res, 'Marked as read');
  }
}
