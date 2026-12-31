#!/usr/bin/env node
import { createProgram } from "./program.js";

// A reader that stops early (`ofs-kit compile ... | head`) is not an error.
process.stdout.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EPIPE") process.exit();
  throw err;
});

createProgram()
  .parseAsync(process.argv)
  .catch((err: unknown) => {
    process.stderr.write(`ofs-kit: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 2;
  });
