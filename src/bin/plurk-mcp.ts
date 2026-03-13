#!/usr/bin/env node

import { runCli } from "../runtime.js";

const mode = process.argv[2] === "debug" ? "debug" : "mcp";

await runCli(mode);
