import 'reflect-metadata';
import { env } from './config/env';
import app from './app';
import AppDataSource, { DB_POOL_MIN } from './database/db';
import { failInterruptedMaterials } from './services/materialProcessor';
import { gradePendingSubmissions } from './services/grader';
import { startAttemptSweeper } from './services/attempts';

async function startServer() {
  try {
    // Connect to database first
    await AppDataSource.initialize();
    console.log('✅ Database connected successfully');

    // Open the pool's standing connections now, so the first requests don't each pay for one
    await Promise.all(Array.from({ length: DB_POOL_MIN }, () => AppDataSource.query('SELECT 1')));

    await failInterruptedMaterials();
    // Not awaited — the server can start taking requests while leftover grading finishes
    void gradePendingSubmissions();
    // Closes attempts whose time ran out without the student handing them in
    startAttemptSweeper();

    // Then start Express server
    app.listen(env.PORT, () => {
      console.log(`✅ Server running on http://localhost:${env.PORT}`);
      console.log(`📋 Environment: ${env.NODE_ENV}`);
    });
  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

startServer();
