/**
 * Generation worker: `npm run worker`. Runs alongside the web server and processes queued jobs.
 * Several workers may run at once; jobs are leased with FOR UPDATE SKIP LOCKED.
 */
import "dotenv/config";
import { runWorkerTick } from "./jobs";
import { registeredAdapterKeys } from "./adapters";

const IDLE_MS = 5000;
let stopping = false;

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    stopping = true;
    console.log(`Received ${sig}, finishing the current step…`);
  });
}

async function main() {
  const adapters = registeredAdapterKeys();
  console.log(`CINEFORGE worker started. Adapters: ${adapters.length ? adapters.join(", ") : "none (jobs will fail until one is installed)"}.`);
  while (!stopping) {
    let worked = false;
    try {
      worked = await runWorkerTick();
    } catch (e) {
      console.error("Worker step failed:", e instanceof Error ? e.message : e);
    }
    if (!worked) await new Promise((r) => setTimeout(r, IDLE_MS));
  }
  process.exit(0);
}

void main();
