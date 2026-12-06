import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const script = process.argv[2];
if (!script) {
  console.error('Usage: node scripts/run-workspaces.mjs <script>');
  process.exit(1);
}

const hasWorkspaces = ['packages', 'apps'].some((dir) => {
  if (!existsSync(dir)) return false;
  return readdirSync(dir, { withFileTypes: true }).some(
    (entry) => entry.isDirectory() && existsSync(join(dir, entry.name, 'package.json')),
  );
});

if (!hasWorkspaces) {
  console.log(`No workspaces found yet; skipping "${script}".`);
  process.exit(0);
}

const result = spawnSync('npm', ['run', script, '--workspaces', '--if-present'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

process.exit(result.status ?? 1);
