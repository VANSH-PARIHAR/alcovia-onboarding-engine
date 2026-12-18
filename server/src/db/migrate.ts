// Runs every *.sql in migrations/ in name order, once. `bun run db:reset` drops everything first.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "../db";

const dir = join(import.meta.dir, "migrations");
const reset = process.argv.includes("--reset");

if (reset) {
  await sql.unsafe(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
}
await sql`CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, at timestamptz DEFAULT now())`;
const done = new Set((await sql`SELECT name FROM _migrations`).map((r) => r.name));
for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  if (done.has(f)) continue;
  await sql.begin(async (tx) => {
    await tx.unsafe(readFileSync(join(dir, f), "utf8"));
    await tx`INSERT INTO _migrations (name) VALUES (${f})`;
  });
  console.log("migrated", f);
}
await sql.end();
