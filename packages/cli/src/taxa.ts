#!/usr/bin/env node
// Node doesn't compile enums: oxc-node does, found from here wherever `taxa` runs.
import "@oxc-node/core/register"

await import("./main.ts")
