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

const AppDataSource = new DataSource({
  type: 'postgres',
  url: env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
  synchronize: env.NODE_ENV !== 'production', // Auto-creates tables in dev — use migrations in production
  logging: false,
  entities: [User, Material, MaterialChunk, Exam, ExamQuestion, Submission, SubmissionAnswer, ProctorEvent],
  migrations: [],
  subscribers: [],
});

export default AppDataSource;
