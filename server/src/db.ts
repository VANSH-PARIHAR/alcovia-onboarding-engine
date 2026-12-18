import postgres from "postgres";

export const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://localhost:5432/alcovia";
// One shared pool. Use sql.begin(async tx => ...) for anything that must be atomic.
export const sql = postgres(DATABASE_URL, { max: 10, onnotice: () => {} });
export type Sql = typeof sql;
