import { In } from 'typeorm';
import AppDataSource from '../database/db';
import { Notification } from '../models/Notification';
import { Enrollment } from '../models/Enrollment';

export interface NotificationInput {
  type: string;
  title: string;
  body?: string | null;
  link?: string | null;
}

// Notifications are a side effect: a failure is logged and never breaks the action that caused it
export async function notify(userIds: number | number[], input: NotificationInput): Promise<void> {
  const ids = [...new Set(Array.isArray(userIds) ? userIds : [userIds])];
  if (ids.length === 0) return;

  try {
    await AppDataSource.getRepository(Notification).insert(
      ids.map((userId) => ({
        user_id: userId,
        type: input.type,
        title: input.title.slice(0, 200),
        body: input.body ?? null,
        link: input.link ?? null,
      }))
    );
  } catch (error) {
    console.error('❌ Failed to store notifications:', error);
  }
}

// Every student whose enrollment in one of these courses is approved
export async function approvedStudentIds(courseIds: number | number[]): Promise<number[]> {
  const ids = Array.isArray(courseIds) ? courseIds : [courseIds];
  if (ids.length === 0) return [];

  const enrollments = await AppDataSource.getRepository(Enrollment).find({
    where: { course_id: In(ids), status: 'approved' },
    select: { student_id: true },
  });
  return enrollments.map((enrollment) => enrollment.student_id);
}

export async function notifyCourseStudents(courseId: number, input: NotificationInput) {
  try {
    await notify(await approvedStudentIds(courseId), input);
  } catch (error) {
    console.error('❌ Failed to notify course students:', error);
  }
}
