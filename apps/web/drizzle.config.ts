import { defineConfig } from 'drizzle-kit';

// WARNING: Migrations under ./src/db/migrations/*.sql are hand-authored (FTS5 + triggers); apply with wrangler d1 migrations apply and do not overwrite 0000_init.sql.
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './src/db/migrations',
});
