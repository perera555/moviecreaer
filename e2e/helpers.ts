import pg from "pg";

/** Reads the newest dev-outbox email for an address and extracts the link token for `path`. */
export async function tokenFromOutbox(email: string, path: string): Promise<string> {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    for (let i = 0; i < 20; i++) {
      const r = await client.query<{ text: string }>(
        `SELECT "text" FROM "EmailOutbox" WHERE "to" = $1 ORDER BY "createdAt" DESC LIMIT 1`,
        [email],
      );
      const m = r.rows[0]?.text.match(new RegExp(`${path}\\?token=([A-Za-z0-9_-]+)`));
      if (m?.[1]) return m[1];
      await new Promise((res) => setTimeout(res, 250));
    }
    throw new Error(`No ${path} email for ${email}`);
  } finally {
    await client.end();
  }
}

export async function cleanupUsers(emailLike: string) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query(`DELETE FROM "EmailOutbox" WHERE "to" LIKE $1`, [emailLike]);
    await client.query(`DELETE FROM "User" WHERE "email" LIKE $1`, [emailLike]);
  } finally {
    await client.end();
  }
}

// 1×1 transparent PNG.
export const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
