import { DataSource } from 'typeorm';
import { env } from '../config/env';
import { User } from '../models/User';
import { Material } from '../models/Material';
import { MaterialChunk } from '../models/MaterialChunk';

const AppDataSource = new DataSource({
  type: 'postgres',
  url: env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
  synchronize: env.NODE_ENV !== 'production', // Auto-creates tables in dev — use migrations in production
  logging: false,
  entities: [User, Material, MaterialChunk],
  migrations: [],
  subscribers: [],
});

export default AppDataSource;
