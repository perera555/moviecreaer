import "server-only";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

/**
 * ffmpeg on the server (Phase 8). Uses FFMPEG_PATH when set, otherwise `ffmpeg` from PATH. ffmpeg is
 * run as a separate program (never through a shell), with a time limit and a capped error log.
 */

export function ffmpegPath() {
  return process.env.FFMPEG_PATH || "ffmpeg";
}

let cached: { at: number; version: string | null } | null = null;

/** The ffmpeg version line, or null when ffmpeg is not installed. Cached for a minute. */
export async function ffmpegVersion(): Promise<string | null> {
  if (cached && Date.now() - cached.at < 60_000) return cached.version;
  let version: string | null = null;
  try {
    const r = await runFfmpeg(["-hide_banner", "-version"], { timeoutMs: 15_000 });
    version = r.stdout.split("\n")[0]?.trim() || "ffmpeg";
  } catch {
    version = null;
  }
  cached = { at: Date.now(), version };
  return version;
}

export function clearFfmpegCache() {
  cached = null;
}

export async function runFfmpeg(args: string[], opts: { cwd?: string; timeoutMs?: number } = {}): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath(), args, { cwd: opts.cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    // Keep only the tail of the log: enough to explain a failure.
    child.stdout.on("data", (d: Buffer) => (stdout = (stdout + d.toString()).slice(-20_000)));
    child.stderr.on("data", (d: Buffer) => (stderr = (stderr + d.toString()).slice(-20_000)));
    const timer = setTimeout(() => child.kill("SIGKILL"), opts.timeoutMs ?? 20 * 60_000);
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(signal ? `ffmpeg stopped (${signal}); the export took too long.` : `ffmpeg failed (exit ${code}): ${lastLines(stderr)}`));
    });
  });
}

function lastLines(s: string) {
  return s.trim().split("\n").slice(-4).join(" | ").slice(0, 600);
}

/** A font for on-screen text: RENDER_FONT_FILE, or a common system font. Null when none is found. */
export function findFont(): string | null {
  const candidates = [
    process.env.RENDER_FONT_FILE,
    "C:/Windows/Fonts/arialbd.ttf",
    "C:/Windows/Fonts/arial.ttf",
    "C:/Windows/Fonts/segoeui.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/TTF/DejaVuSans.ttf",
    "/System/Library/Fonts/Supplemental/Arial.ttf",
  ];
  return candidates.find((p): p is string => !!p && existsSync(p)) ?? null;
}
