import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
for (const file of ['tests/braces-patch.test.mjs', 'tests/braces-value-queue.test.mjs']) {
  const result = spawnSync(process.execPath, ['--test', file], {
    cwd: root,
    env: { PATH: process.env.PATH },
    stdio: 'inherit',
    timeout: 30000
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
