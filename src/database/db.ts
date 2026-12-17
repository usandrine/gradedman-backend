import { DataSource } from 'typeorm';
import { env } from '../config/env';
import { User } from '../models/User';
import { Material } from '../models/Material';
import { MaterialChunk } from '../models/MaterialChunk';
import { Exam } from '../models/Exam';
import { ExamQuestion } from '../models/ExamQuestion';
import { Submission } from '../models/Submission';
import { SubmissionAnswer } from '../models/SubmissionAnswer';
import { ProctorEvent } from '../models/ProctorEvent';
import { Course } from '../models/Course';
import { Enrollment } from '../models/Enrollment';
import { Notification } from '../models/Notification';

// Connections that stay open for the whole life of the server
export const DB_POOL_MIN = 2;

const AppDataSource = new DataSource({
  type: 'postgres',
  url: env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
  // Creates and updates tables from the models — see DB_SYNC in config/env.ts
  synchronize: env.DB_SYNC ? env.DB_SYNC === 'true' : env.NODE_ENV !== 'production',
  logging: false,
  // Opening a connection to the database takes seconds (TLS + authentication), so keep a few open
  // instead of closing them after 10 idle seconds — the pg default, which made the first request
  // after any pause slow.
  extra: {
    min: DB_POOL_MIN,
    max: 10,
    idleTimeoutMillis: 60_000,
    keepAlive: true,
    connectionTimeoutMillis: 15_000,
  },
  entities: [User, Material, MaterialChunk, Exam, ExamQuestion, Submission, SubmissionAnswer, ProctorEvent,
    Course, Enrollment, Notification],
  migrations: [],
  subscribers: [],
});

export default AppDataSource;
