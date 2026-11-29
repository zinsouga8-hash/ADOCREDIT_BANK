import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import { env } from '../config/env.ts';

export async function runPostgresMigrations(pool: Pool): Promise<void> {
  const migrationPath = path.resolve(process.cwd(), 'migrations', '001_init.sql');
  const sql = fs.readFileSync(migrationPath, 'utf8');
  await pool.query(sql);
}

// CLI execution (`npm run migrate`) — safe inside bundled dist/server.mjs
const isMigrateCli = Boolean(
  process.argv[1] && /[/\\]migrate\.(ts|js|mjs)$/.test(process.argv[1])
);
if (isMigrateCli && import.meta.url === `file://${process.argv[1]}`) {
  if (!env.databaseUrl) {
    console.error('DATABASE_URL est manquant. Veuillez configurer votre URL Supabase PostgreSQL.');
    process.exit(1);
  }
  const pool = new Pool({
    connectionString: env.databaseUrl,
    ssl: env.databaseUrl.includes('localhost') ? false : { rejectUnauthorized: false },
  });
  runPostgresMigrations(pool)
    .then(async () => {
      console.log('Migration PostgreSQL ADOCREDIT BANK appliquée avec succès.');
      await pool.end();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Erreur lors de la migration PostgreSQL:', err);
      await pool.end();
      process.exit(1);
    });
}
