import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";

/**
 * One PrismaClient per process. In development, Next.js hot reload re-evaluates modules,
 * so the instance is kept on globalThis to avoid exhausting connections.
 * The cache is keyed by DATABASE_URL: when `.env` changes (Next reloads it in dev),
 * the stale pool is closed and a new client is created instead of reusing old credentials.
 */
const globalForDb = globalThis as unknown as {
  __cineforgeDbByUrl?: { url: string; client: PrismaClient };
  /** Legacy cache slot (bare client, no URL) from older builds — closed if present. */
  __cineforgeDb?: PrismaClient;
};

if (globalForDb.__cineforgeDb) {
  void globalForDb.__cineforgeDb.$disconnect?.().catch(() => {});
  delete globalForDb.__cineforgeDb;
}

function createClient(connectionString: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

function getClient(): PrismaClient {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. See ENVIRONMENT-VARIABLES.md.");
  const cached = globalForDb.__cineforgeDbByUrl;
  // After `prisma generate`, dev hot reload loads a new PrismaClient class: an instance of the
  // old class doesn't know the new schema, so it is replaced too.
  if (cached?.client && cached.url === url && cached.client instanceof PrismaClient) return cached.client;
  if (cached?.client) void cached.client.$disconnect().catch(() => {});
  const client = createClient(url);
  if (process.env.NODE_ENV !== "production") globalForDb.__cineforgeDbByUrl = { url, client };
  return client;
}

export const db: PrismaClient = getClient();
