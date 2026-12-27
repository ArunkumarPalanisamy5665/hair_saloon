import dotenv from 'dotenv';
import path from 'path';
import { parseApiEnv } from '@styleai/config';
import { buildApp } from './app';
import { seedDatabase } from './db/seed';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

async function main() {
  const env = parseApiEnv(process.env);
  if (!path.isAbsolute(env.STORAGE_LOCAL_DIR)) {
    env.STORAGE_LOCAL_DIR = path.resolve(__dirname, '../../..', env.STORAGE_LOCAL_DIR);
  }
  const { app, db } = await buildApp({ env, enableWorker: true });

  await seedDatabase(db, env.ADMIN_SEED_EMAIL, env.ADMIN_SEED_PASSWORD);

  await app.listen({ port: env.API_PORT, host: env.API_HOST });
  app.log.info(`StyleAI API listening on http://${env.API_HOST}:${env.API_PORT}`);
}

main().catch((err) => {
  console.error('Failed to start StyleAI API:', err);
  process.exit(1);
});
