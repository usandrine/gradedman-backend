import 'reflect-metadata';
import { env } from './config/env';
import app from './app';
import AppDataSource from './database/db';
import { failInterruptedMaterials } from './services/materialProcessor';
import { gradePendingSubmissions } from './services/grader';

async function startServer() {
  try {
    // Connect to database first
    await AppDataSource.initialize();
    console.log('✅ Database connected successfully');

    await failInterruptedMaterials();
    // Not awaited — the server can start taking requests while leftover grading finishes
    void gradePendingSubmissions();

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
