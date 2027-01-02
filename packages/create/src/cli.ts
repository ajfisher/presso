#!/usr/bin/env node
import { createDeck, parseCreateArgs } from './index.js';

try {
  const { target, singleFile } = parseCreateArgs(process.argv.slice(2),
    'Usage: npm create presso@latest <directory> [--single-file] (or npx @ajfisher/presso-create@latest <directory> [--single-file])');
  await createDeck(target, { singleFile });
  console.log(`Created Presso deck in ${target}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
