/**
 * Generation worker: `npm run worker`. Runs alongside the web server and processes queued jobs.
 * Several workers may run at once; jobs are leased with FOR UPDATE SKIP LOCKED.
 */
import "dotenv/config";
import { runWorkerTick } from "./jobs";
import { registeredAdapterKeys } from "./adapters";
import { runRenderTick } from "../render/service";
import { ffmpegVersion } from "../render/ffmpeg";

const IDLE_MS = 5000;
let stopping = false;

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    stopping = true;
    console.log(`Received ${sig}, finishing the current step…`);
  });
}

/** Runs one kind of work in its own loop, so a long movie export never delays video generation. */
async function loop(name: string, tick: () => Promise<boolean>) {
  while (!stopping) {
    let worked = false;
    try {
      worked = await tick();
    } catch (e) {
      console.error(`${name} step failed:`, e instanceof Error ? e.message : e);
    }
    if (!worked) await new Promise((r) => setTimeout(r, IDLE_MS));
  }
}

async function main() {
  const adapters = registeredAdapterKeys();
  const ffmpeg = await ffmpegVersion();
  console.log(`CINEFORGE worker started. Adapters: ${adapters.length ? adapters.join(", ") : "none (jobs will fail until one is installed)"}.`);
  console.log(ffmpeg ? `Movie export: ${ffmpeg}` : "Movie export: OFF (ffmpeg not found; install it or set FFMPEG_PATH).");
  await Promise.all([loop("Generation", runWorkerTick), loop("Export", runRenderTick)]);
  process.exit(0);
}

void main();
