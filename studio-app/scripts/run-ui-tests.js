// Runs every click-through test in scripts/ui-tests against fresh sample data in .test-data.
// Usage: npm run test:ui
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const electron = require('electron'); // path to electron.exe
const run = (args) => spawnSync(electron, ['.', '--shot', '--out=shots/test-run.png', ...args], { cwd: root, encoding: 'utf8', timeout: 90000 });

fs.rmSync(path.join(root, '.test-data'), { recursive: true, force: true });
run(['--screen=today']); // creates the data file
execFileSync(process.execPath, [path.join(__dirname, 'seed-dev.js'), '40', '--test'], { stdio: 'inherit' });

let failed = 0;
for (const file of fs.readdirSync(path.join(__dirname, 'ui-tests')).sort()) {
  const screen = file.replace('-flow.js', '');
  const out = run([`--screen=${screen}`, `--exec=scripts/ui-tests/${file}`]).stdout || '';
  const line = (out.match(/exec result: (.*)/) || [])[1] || 'no result (did the app start?)';
  const ok = !/FAILED|ERROR|no result/.test(line);
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${screen}: ${line}`);
}
process.exit(failed ? 1 : 0);
