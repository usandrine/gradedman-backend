import { Request, Response } from 'express';
import { In } from 'typeorm';
import AppDataSource from '../database/db';
import { Course } from '../models/Course';
import { Enrollment } from '../models/Enrollment';
import { Material } from '../models/Material';
import { Exam } from '../models/Exam';
import { Submission } from '../models/Submission';
import { ApiResponse } from '../helpers/apiResponse';
import { notify } from '../services/notifications';
import { CourseInput, DecideEnrollmentsInput } from '../validators/courseValidators';

const parseId = (value: unknown) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};

// Loads a course by the :id param, but only if it belongs to the logged-in teacher
export const findOwnCourse = (courseId: unknown, teacherId: number) => {
  const id = parseId(courseId);
  return id ? AppDataSource.getRepository(Course).findOne({ where: { id, created_by: teacherId } }) : null;
};

// Material fields the client may see
const toPublicMaterial = (material: Material) => ({
  id: material.id,
  original_name: material.original_name,
  mime_type: material.mime_type,
  size: material.size,
  status: material.status,
  page_count: material.page_count,
  created_at: material.created_at,
});

// How many rows of `entity` each course has, as { courseId: count }
async function countPerCourse(
  entity: typeof Material | typeof Exam | typeof Enrollment,
  courseIds: number[],
  where = ''
): Promise<Map<number, number>> {
  if (courseIds.length === 0) return new Map();

  const rows: { course_id: number; count: string }[] = await AppDataSource.getRepository(entity)
    .createQueryBuilder('row')
    .select('row.course_id', 'course_id')
    .addSelect('COUNT(*)', 'count')
    .where('row.course_id IN (:...courseIds)', { courseIds })
    .andWhere(where || '1=1')
    .groupBy('row.course_id')
    .getRawMany();

  return new Map(rows.map((row) => [Number(row.course_id), Number(row.count)]));
}

export class CourseController {
  // GET /api/courses
  //   teacher → their own courses, with student and request counts
  //   student → every course (the catalogue), each with this student's enrollment status
  static async list(req: Request, res: Response) {
    const { userId, role } = req.user!;
    const courseRepo = AppDataSource.getRepository(Course);

    const courses =
      role === 'teacher'
        ? await courseRepo.find({ where: { created_by: userId }, order: { created_at: 'DESC' } })
        : await courseRepo.find({
            relations: { creator: true },
            select: { creator: { id: true, name: true } },
            order: { created_at: 'DESC' },
          });

    const ids = courses.map((course) => course.id);

    const [materials, exams, students, pending, mine] = await Promise.all([
      countPerCourse(Material, ids, "row.status = 'ready'"),
      countPerCourse(Exam, ids, role === 'teacher' ? '' : "row.status = 'published'"),
      countPerCourse(Enrollment, ids, "row.status = 'approved'"),
      role === 'teacher' ? countPerCourse(Enrollment, ids, "row.status = 'pending'") : new Map<number, number>(),
      role === 'student'
        ? AppDataSource.getRepository(Enrollment).find({ where: { student_id: userId } })
        : Promise.resolve([] as Enrollment[]),
    ]);

    const statusByCourse = new Map(mine.map((enrollment) => [enrollment.course_id, enrollment.status]));

    const data = courses.map(({ creator, ...course }) => ({
      ...course,
      teacher_name: creator?.name,
      material_count: materials.get(course.id) ?? 0,
      exam_count: exams.get(course.id) ?? 0,
      student_count: students.get(course.id) ?? 0,
      ...(role === 'teacher'
        ? { pending_count: pending.get(course.id) ?? 0 }
        : { enrollment_status: statusByCourse.get(course.id) ?? null }),
    }));

    return ApiResponse.success(res, 'Courses retrieved', data);
  }

  // POST /api/courses
  static async create(req: Request, res: Response) {
    const { title, description } = req.body as CourseInput;
    const courseRepo = AppDataSource.getRepository(Course);

    const course = await courseRepo.save(
      courseRepo.create({ title, description: description || null, created_by: req.user!.userId })
    );

    return ApiResponse.created(res, 'Course created', {
      ...course,
      material_count: 0,
      exam_count: 0,
      student_count: 0,
      pending_count: 0,
    });
  }

  // PUT /api/courses/:id
  static async update(req: Request, res: Response) {
    const { title, description } = req.body as CourseInput;
    const course = await findOwnCourse(req.params.id, req.user!.userId);

    if (!course) return ApiResponse.notFound(res, 'Course not found');

    course.title = title;
    course.description = description || null;
    await AppDataSource.getRepository(Course).save(course);

    return ApiResponse.success(res, 'Course updated', course);
  }

  // DELETE /api/courses/:id  — its materials and exams are kept, without a course
  static async remove(req: Request, res: Response) {
    const course = await findOwnCourse(req.params.id, req.user!.userId);

    if (!course) return ApiResponse.notFound(res, 'Course not found');

    await AppDataSource.getRepository(Course).remove(course);
    return ApiResponse.success(res, 'Course deleted');
  }

  // GET /api/courses/:id
  //   teacher → everything: materials, exams and every enrollment
  //   student → the course; its materials and published exams only once approved
  static async getOne(req: Request, res: Response) {
    const { userId, role } = req.user!;
    const id = parseId(req.params.id);

    if (!id) return ApiResponse.notFound(res, 'Course not found');

    if (role === 'teacher') {
      const [course, materials, exams, enrollments] = await Promise.all([
        findOwnCourse(id, userId),
        AppDataSource.getRepository(Material).find({ where: { course_id: id }, order: { created_at: 'DESC' } }),
        AppDataSource.getRepository(Exam)
          .createQueryBuilder('exam')
          .loadRelationCountAndMap('exam.submission_count', 'exam.submissions')
          .where('exam.course_id = :id', { id })
          .orderBy('exam.created_at', 'DESC')
          .getMany(),
        AppDataSource.getRepository(Enrollment).find({
          where: { course_id: id },
          relations: { student: true },
          select: { student: { id: true, name: true, email: true } },
          order: { requested_at: 'DESC' },
        }),
      ]);

      if (!course) return ApiResponse.notFound(res, 'Course not found');

      return ApiResponse.success(res, 'Course retrieved', {
        ...course,
        materials: materials.map(toPublicMaterial),
        exams,
        enrollments: enrollments.map(({ student, ...enrollment }) => ({
          ...enrollment,
          student_name: student.name,
          student_email: student.email,
        })),
      });
    }

    const [course, enrollment] = await Promise.all([
      AppDataSource.getRepository(Course).findOne({
        where: { id },
        relations: { creator: true },
        select: { creator: { id: true, name: true } },
      }),
      AppDataSource.getRepository(Enrollment).findOne({ where: { course_id: id, student_id: userId } }),
    ]);

    if (!course) return ApiResponse.notFound(res, 'Course not found');

    const { creator, ...details } = course;
    const base = { ...details, teacher_name: creator.name, enrollment_status: enrollment?.status ?? null };

    if (enrollment?.status !== 'approved') {
      return ApiResponse.success(res, 'Course retrieved', { ...base, materials: [], exams: [] });
    }

    const [materials, exams] = await Promise.all([
      AppDataSource.getRepository(Material).find({
        where: { course_id: id, status: 'ready' },
        order: { created_at: 'DESC' },
      }),
      AppDataSource.getRepository(Exam).find({
        where: { course_id: id, status: 'published' },
        order: { created_at: 'DESC' },
      }),
    ]);

    const submissions = exams.length
      ? await AppDataSource.getRepository(Submission).find({
          where: { student_id: userId, exam_id: In(exams.map((exam) => exam.id)) },
        })
      : [];
    const submissionByExam = new Map(submissions.map((submission) => [submission.exam_id, submission]));

    return ApiResponse.success(res, 'Course retrieved', {
      ...base,
      materials: materials.map(toPublicMaterial),
      exams: exams.map((exam) => {
        const submission = submissionByExam.get(exam.id);
        return {
          id: exam.id,
          title: exam.title,
          description: exam.description,
          duration_minutes: exam.duration_minutes,
          question_count: exam.question_count,
          total_marks: exam.total_marks,
          created_at: exam.created_at,
          submission: submission
            ? {
                status: submission.status,
                started_at: submission.started_at,
                submitted_at: submission.submitted_at,
                score: submission.score,
              }
            : null,
        };
      }),
    });
  }

  // POST /api/courses/:id/enroll  — a student asks to join. Asking again after a refusal is allowed.
  static async requestEnrollment(req: Request, res: Response) {
    const studentId = req.user!.userId;
    const id = parseId(req.params.id);
    const course = id ? await AppDataSource.getRepository(Course).findOne({ where: { id } }) : null;

    if (!course) return ApiResponse.notFound(res, 'Course not found');

    const enrollmentRepo = AppDataSource.getRepository(Enrollment);
    const existing = await enrollmentRepo.findOne({ where: { course_id: course.id, student_id: studentId } });

    if (existing?.status === 'approved') return ApiResponse.conflict(res, 'You are already enrolled in this course');
    if (existing?.status === 'pending') return ApiResponse.conflict(res, 'Your request is already waiting for the teacher');

    if (existing) {
      await enrollmentRepo.update(existing.id, { status: 'pending', requested_at: new Date(), decided_at: null });
    } else {
      // ON CONFLICT DO NOTHING: a double click must not fail on the unique constraint
      await enrollmentRepo
        .createQueryBuilder()
        .insert()
        .values({ course_id: course.id, student_id: studentId })
        .orIgnore()
        .execute();
    }

    const student = await AppDataSource.query('SELECT name FROM users WHERE id = $1', [studentId]);
    await notify(course.created_by, {
      type: 'enrollment_requested',
      title: `${student[0]?.name ?? 'A student'} wants to join ${course.title}`,
      body: 'Accept or decline the request on the course page.',
      link: `/dashboard/teacher/courses/${course.id}?tab=students`,
    });

    return ApiResponse.created(res, 'Request sent — the teacher will review it', { enrollment_status: 'pending' });
  }

  // DELETE /api/courses/:id/enroll  — a student cancels a request or leaves the course
  static async cancelEnrollment(req: Request, res: Response) {
    const id = parseId(req.params.id);
    if (!id) return ApiResponse.notFound(res, 'Course not found');

    await AppDataSource.getRepository(Enrollment).delete({ course_id: id, student_id: req.user!.userId });
    return ApiResponse.success(res, 'You are no longer in this course', { enrollment_status: null });
  }

  // PATCH /api/courses/:id/enrollments  — accept or decline one, several, or every pending request.
  // Declining an approved student removes them from the course.
  static async decideEnrollments(req: Request, res: Response) {
    const { status, enrollmentIds, allPending } = req.body as DecideEnrollmentsInput;
    const course = await findOwnCourse(req.params.id, req.user!.userId);

    if (!course) return ApiResponse.notFound(res, 'Course not found');

    const enrollmentRepo = AppDataSource.getRepository(Enrollment);
    const targets = await enrollmentRepo.find({
      where: allPending
        ? { course_id: course.id, status: 'pending' }
        : { course_id: course.id, id: In(enrollmentIds ?? []) },
    });
    const changing = targets.filter((enrollment) => enrollment.status !== status);

    if (changing.length > 0) {
      await enrollmentRepo.update(
        { id: In(changing.map((enrollment) => enrollment.id)) },
        { status, decided_at: new Date() }
      );

      await notify(
        changing.map((enrollment) => enrollment.student_id),
        status === 'approved'
          ? {
              type: 'enrollment_approved',
              title: `You joined ${course.title}`,
              body: 'You can now read its materials and take its exams.',
              link: `/dashboard/student/courses/${course.id}`,
            }
          : {
              type: 'enrollment_rejected',
              title: `Your request to join ${course.title} was declined`,
              link: '/dashboard/student/courses',
            }
      );
    }

    const verb = status === 'approved' ? 'accepted' : 'declined';
    return ApiResponse.success(
      res,
      changing.length === 1 ? `1 request ${verb}` : `${changing.length} requests ${verb}`,
      { updated: changing.map((enrollment) => enrollment.id), status }
    );
  }
}
