#!/usr/bin/env node
/**
 * Creates a new Prisma migration by diffing the live database (DATABASE_URL, already migrated with
 * `npm run db:migrate`) against prisma/schema.prisma.
 *
 * Why not `prisma migrate dev`? It needs a separate "shadow" database. The local `prisma dev` server is
 * a single PGlite database, so the shadow and main databases collide. This works on any PostgreSQL.
 *
 * Usage: npm run db:new-migration -- <name>     then: npm run db:migrate
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, existsSync } from "node:fs";
import path from "node:path";

const name = (process.argv[2] ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "_");
if (!name) {
  console.error("Usage: npm run db:new-migration -- <name>");
  process.exit(1);
}

const d = new Date();
const pad = (n) => String(n).padStart(2, "0");
const stamp = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
const dir = path.join("prisma", "migrations", `${stamp}_${name}`);
const file = path.join(dir, "migration.sql");
mkdirSync(dir, { recursive: true });

const bin = path.join("node_modules", ".bin", process.platform === "win32" ? "prisma.cmd" : "prisma");
execFileSync(bin, ["migrate", "diff", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--script", "-o", file], {
  stdio: "inherit",
  shell: process.platform === "win32",
});

const sql = existsSync(file) ? readFileSync(file, "utf8") : "";
if (!sql.replace(/--.*$/gm, "").trim()) {
  rmSync(dir, { recursive: true, force: true });
  console.log("No schema changes. No migration created.");
} else {
  console.log(`Created ${file}. Review it, then run: npm run db:migrate`);
}
