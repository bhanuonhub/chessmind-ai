import { parentPort } from "node:worker_threads";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const createStockfish = require("stockfish");
const engine = createStockfish("lite-single", (line) => {
  parentPort?.postMessage({ type: "line", line: String(line) });
});

parentPort?.on("message", ({ command }) => {
  if (command === "terminate") {
    engine.terminate();
    parentPort.close();
    return;
  }
  if (typeof command === "string") engine.processCommand(command);
});
