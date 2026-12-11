#!/usr/bin/env node
/**
 * Private PostgreSQL server for local development, using an existing PostgreSQL installation's
 * programs (initdb / pg_ctl). Does NOT touch any installed PostgreSQL service or its data.
 *
 *   node scripts/local-postgres.mjs init    create the cluster (once), random password, writes DATABASE_URL to .env
 *   node scripts/local-postgres.mjs start   start the server (after a reboot)
 *   node scripts/local-postgres.mjs stop    stop the server
 *   node scripts/local-postgres.mjs status
 *
 * Config (env or defaults): PG_BIN (auto-detected on Windows), PG_DATA (%LOCALAPPDATA%/cineforge/pgdata), PG_PORT (5434).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import os from "node:os";
import path from "node:path";

const isWin = process.platform === "win32";
const exe = (name) => (isWin ? `${name}.exe` : name);

function findBin() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  if (isWin) {
    const root = "C:\\Program Files\\PostgreSQL";
    if (existsSync(root)) {
      const versions = readdirSync(root).filter((v) => existsSync(path.join(root, v, "bin", "initdb.exe"))).sort((a, b) => Number(b) - Number(a));
      if (versions[0]) return path.join(root, versions[0], "bin");
    }
  }
  return ""; // rely on PATH
}

const BIN = findBin();
const bin = (name) => (BIN ? path.join(BIN, exe(name)) : exe(name));
const DATA = process.env.PG_DATA || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), ".local", "share"), "cineforge", "pgdata");
const PORT = process.env.PG_PORT || "5434";
const LOG = path.join(path.dirname(DATA), "postgres.log");
const DB = "cineforge";

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { stdio: opts.quiet ? "pipe" : "inherit", encoding: "utf8", ...opts });
}

function status() {
  try {
    run(bin("pg_ctl"), ["status", "-D", DATA], { quiet: true });
    return true;
  } catch {
    return false;
  }
}

function start() {
  if (!existsSync(path.join(DATA, "PG_VERSION"))) throw new Error(`No cluster at ${DATA}. Run: npm run db:local:init`);
  if (status()) return console.log(`PostgreSQL already running on port ${PORT}.`);
  // stdio "ignore": the server process would otherwise inherit our pipes and keep this script waiting forever.
  run(bin("pg_ctl"), ["start", "-D", DATA, "-l", LOG, "-w", "-o", `-p ${PORT} -c listen_addresses=localhost`], { stdio: "ignore" });
  console.log(`PostgreSQL started on localhost:${PORT} (data: ${DATA}).`);
}

function setEnv(updates) {
  const file = ".env";
  let s = existsSync(file) ? readFileSync(file, "utf8").replace(/^\uFEFF/, "") : "";
  for (const [k, v] of Object.entries(updates)) {
    const line = `${k}="${v}"`;
    s = new RegExp(`^${k}=.*$`, "m").test(s) ? s.replace(new RegExp(`^${k}=.*$`, "m"), line) : `${s.replace(/\s*$/, "\n")}${line}\n`;
  }
  writeFileSync(file, s);
}

function init() {
  if (existsSync(path.join(DATA, "PG_VERSION"))) {
    console.log(`Cluster already exists at ${DATA}.`);
    return start();
  }
  mkdirSync(DATA, { recursive: true });
  const password = randomBytes(18).toString("base64url");
  const pwfile = path.join(os.tmpdir(), `cf-pw-${randomBytes(4).toString("hex")}`);
  writeFileSync(pwfile, password, { mode: 0o600 });
  try {
    run(bin("initdb"), ["-D", DATA, "-U", "postgres", "--pwfile", pwfile, "-A", "scram-sha-256", "-E", "UTF8", "--locale=C"]);
  } finally {
    rmSync(pwfile, { force: true });
  }
  start();
  const env = { ...process.env, PGPASSWORD: password };
  run(bin("psql"), ["-h", "localhost", "-p", PORT, "-U", "postgres", "-d", "postgres", "-c", `CREATE DATABASE ${DB};`], { env });
  setEnv({ DATABASE_URL: `postgresql://postgres:${password}@localhost:${PORT}/${DB}` });
  console.log(`Created database "${DB}" and wrote DATABASE_URL to .env (password is random, stored only in .env).`);
}

const cmd = process.argv[2];
try {
  if (cmd === "init") init();
  else if (cmd === "start") start();
  else if (cmd === "stop") run(bin("pg_ctl"), ["stop", "-D", DATA, "-m", "fast"]);
  else if (cmd === "status") console.log(status() ? `running on port ${PORT}` : "stopped");
  else {
    console.log("Usage: node scripts/local-postgres.mjs init|start|stop|status");
    process.exit(1);
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
