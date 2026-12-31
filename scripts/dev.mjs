// Starts the game server and the page server together. Stop both with Ctrl+C.
import { spawn } from "node:child_process";
const run = (...args) => spawn(process.execPath, args, { stdio: "inherit" });
const all = [run("--import", "tsx", "--watch", "server/index.ts"), run("node_modules/vite/bin/vite.js")];
const stop = () => { all.forEach((p) => p.kill()); process.exit(); };
process.on("SIGINT", stop); process.on("SIGTERM", stop); all.forEach((p) => p.on("exit", stop));
