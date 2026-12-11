import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";

/**
 * One PrismaClient per process. In development, Next.js hot reload re-evaluates modules,
 * so the instance is kept on globalThis to avoid exhausting connections.
 */
const globalForDb = globalThis as unknown as { __cineforgeDb?: PrismaClient };

function createClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set. See ENVIRONMENT-VARIABLES.md.");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

export const db: PrismaClient = globalForDb.__cineforgeDb ?? createClient();
if (process.env.NODE_ENV !== "production") globalForDb.__cineforgeDb = db;
