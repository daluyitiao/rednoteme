import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixModelConfig, parseArgs } from '../scripts/fix-desktop-model-config.mjs';

test('parseArgs defaults to dry run with the known broken model', () => {
  const options = parseArgs(['/tmp/example']);

  assert.equal(options.fromModel, 'gpt-5.5');
  assert.equal(options.toModel, 'gpt-5.2');
  assert.equal(options.write, false);
  assert.deepEqual(options.paths, ['/tmp/example']);
});

test('fixModelConfig reports matching files without rewriting during dry run', async () => {
  const root = await mkdtemp(join(tmpdir(), 'desktop-model-dry-run-'));
  const config = join(root, 'config.json');
  await writeFile(config, '{"model":"gpt-5.5"}\n');

  try {
    const result = await fixModelConfig({ paths: [root] });
    const contents = await readFile(config, 'utf8');

    assert.deepEqual(result.changed, [config]);
    assert.equal(contents, '{"model":"gpt-5.5"}\n');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('fixModelConfig rewrites the unavailable model when --write behavior is enabled', async () => {
  const root = await mkdtemp(join(tmpdir(), 'desktop-model-write-'));
  const config = join(root, 'settings.toml');
  await writeFile(config, 'model = "gpt-5.5"\n');

  try {
    const result = await fixModelConfig({ paths: [root], write: true, toModel: 'gpt-5.2' });
    const contents = await readFile(config, 'utf8');

    assert.deepEqual(result.changed, [config]);
    assert.equal(contents, 'model = "gpt-5.2"\n');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('fixModelConfig rewrites same-length model references in desktop storage files with backup', async () => {
  const root = await mkdtemp(join(tmpdir(), 'desktop-model-storage-'));
  const storage = join(root, '000003.ldb');
  await writeFile(storage, Buffer.from('prefix\0gpt-5.5\0suffix'));

  try {
    const result = await fixModelConfig({ paths: [root], write: true, toModel: 'gpt-5.2' });
    const contents = await readFile(storage, 'utf8');
    const backup = await readFile(`${storage}.bak`, 'utf8');

    assert.deepEqual(result.changed, [storage]);
    assert.equal(contents, 'prefix\0gpt-5.2\0suffix');
    assert.equal(backup, 'prefix\0gpt-5.5\0suffix');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
