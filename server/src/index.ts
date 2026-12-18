import { app } from "./app";
import { startWorker } from "./engine/worker";

const port = Number(process.env.PORT ?? 3001);
if (process.env.NO_WORKER !== "1") startWorker(); // in-process worker loop; also exposed as POST /api/internal/tick
export default { port, fetch: app.fetch };
console.log(`alcovia engine on http://localhost:${port}`);
