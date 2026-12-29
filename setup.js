#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline";
import { configure } from "./lib.js";

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log("Usage: node setup.js <endpoint> [fixtures.json]");
  console.log("       node setup.js   # prompt for endpoint and optional fixture path");
  process.exit(0);
}

let endpoint = args[0] ?? "";
let fixturePath = args[1] ?? "";
if (!endpoint) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const lines = rl[Symbol.asyncIterator]();
  try {
    process.stdout.write("Aperture endpoint (root or /v1 URL): ");
    endpoint = String((await lines.next()).value ?? "").trim();
    process.stdout.write("Optional model metadata fixture JSON path (blank for none): ");
    fixturePath = String((await lines.next()).value ?? "").trim();
  } finally {
    rl.close();
    process.stdin.destroy();
  }
}
if (!endpoint) {
  console.error("An Aperture endpoint is required.");
  process.exitCode = 1;
} else {
  try {
    const agentDir = execFileSync("omp", ["config", "path"], {
      encoding: "utf8",
      timeout: 5_000,
    }).trim();
    const result = await configure({ agentDir, endpoint, fixturePath });
    console.log(`Aperture config saved: ${result.configPath}`);
    console.log(`Discovered ${result.modelCount} models; ${result.contextCount} have context metadata.`);
    console.log(result.tailnet);
    console.log("Restart OMP or start a new session to load the provider.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
