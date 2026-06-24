#!/usr/bin/env node
import { copyFile, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const DEFAULT_FROM_MODEL = 'gpt-5.5';
const DEFAULT_TO_MODEL = 'gpt-5.2';
const CONFIG_FILE_PATTERN = /\.(json|jsonc|toml|ya?ml|env|conf|config|ini|ldb|log|sqlite|sqlite3|db)$/i;
const SKIPPED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.next',
  '.turbo',
]);

export function parseArgs(argv) {
  const options = {
    fromModel: DEFAULT_FROM_MODEL,
    toModel: DEFAULT_TO_MODEL,
    write: false,
    backup: true,
    paths: [],
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === '--write') {
      options.write = true;
    } else if (arg === '--no-backup') {
      options.backup = false;
    } else if (arg === '--from') {
      options.fromModel = readOptionValue(argv, index, '--from');
      index += 1;
    } else if (arg === '--model') {
      options.toModel = readOptionValue(argv, index, '--model');
      index += 1;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      options.paths.push(arg);
    }
  }

  if (options.paths.length === 0) {
    options.paths = defaultSearchPaths();
  }

  return options;
}

function readOptionValue(argv, index, flag) {
  const value = argv[index + 1];
  if (!value || value.startsWith('-')) {
    throw new Error(`${flag} requires a value`);
  }
  return value;
}

function defaultSearchPaths() {
  const home = homedir();
  return [
    join(home, '.config'),
    join(home, '.config', 'ChatGPT'),
    join(home, 'Library', 'Application Support'),
    join(home, 'Library', 'Application Support', 'ChatGPT'),
    join(home, 'AppData', 'Roaming'),
    join(home, 'AppData', 'Roaming', 'ChatGPT'),
  ];
}

export async function fixModelConfig({
  paths,
  fromModel = DEFAULT_FROM_MODEL,
  toModel = DEFAULT_TO_MODEL,
  write = false,
  backup = true,
}) {
  const candidates = await collectConfigFiles(paths);
  const changed = [];

  const fromBytes = Buffer.from(fromModel);
  const toBytes = Buffer.from(toModel);
  if (fromBytes.length !== toBytes.length) {
    throw new Error('Replacement model must have the same byte length as the source model for safe storage repair.');
  }

  for (const file of candidates) {
    const original = await readFile(file);
    const updated = replaceBuffer(original, fromBytes, toBytes);
    if (updated === null) {
      continue;
    }

    changed.push(file);

    if (write) {
      if (backup) {
        await copyFile(file, `${file}.bak`);
      }
      await writeFile(file, updated);
    }
  }

  return {
    changed,
    scanned: candidates.length,
    write,
    backup,
    fromModel,
    toModel,
  };
}


function replaceBuffer(input, fromBytes, toBytes) {
  const firstIndex = input.indexOf(fromBytes);
  if (firstIndex === -1) {
    return null;
  }

  const output = Buffer.from(input);
  let index = firstIndex;
  while (index !== -1) {
    toBytes.copy(output, index);
    index = output.indexOf(fromBytes, index + fromBytes.length);
  }
  return output;
}

async function collectConfigFiles(paths) {
  const files = [];
  const seen = new Set();

  for (const inputPath of paths) {
    const path = resolve(inputPath);
    await collectPath(path, files, seen);
  }

  return files.sort();
}

async function collectPath(path, files, seen) {
  if (seen.has(path)) {
    return;
  }
  seen.add(path);

  let pathStat;
  try {
    pathStat = await stat(path);
  } catch {
    return;
  }

  if (pathStat.isFile()) {
    if (CONFIG_FILE_PATTERN.test(path)) {
      files.push(path);
    }
    return;
  }

  if (!pathStat.isDirectory()) {
    return;
  }

  const entries = await readdir(path, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory() && SKIPPED_DIRS.has(entry.name)) {
      continue;
    }
    await collectPath(join(path, entry.name), files, seen);
  }
}

function printHelp() {
  console.log(`Usage: node scripts/fix-desktop-model-config.mjs [options] [paths...]

Find desktop app config files that still reference an unavailable model and optionally replace it.

Options:
  --write          Rewrite matching files. Without this flag the command is a dry run.
  --no-backup      Do not create .bak files before rewriting.
  --from <model>   Model name to replace. Default: ${DEFAULT_FROM_MODEL}
  --model <model>  Replacement model. Default: ${DEFAULT_TO_MODEL}
  -h, --help       Show this help.

Examples:
  node scripts/fix-desktop-model-config.mjs ~/.config
  node scripts/fix-desktop-model-config.mjs --write --model gpt-5.2 ~/.config/YourApp/config.json
`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const result = await fixModelConfig(options);
  const mode = result.write ? 'updated' : 'would update';

  if (result.changed.length === 0) {
    console.log(`Scanned ${result.scanned} config file(s); no ${result.fromModel} references found.`);
    return;
  }

  console.log(`Scanned ${result.scanned} config file(s); ${mode} ${result.changed.length} file(s):`);
  for (const file of result.changed) {
    console.log(`- ${file}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
