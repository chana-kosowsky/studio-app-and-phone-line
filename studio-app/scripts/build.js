// Builds the studio app: npm run build  -> dist/Studio Demo/ (a folder)
// 1. Runs the calculation tests (a failing test stops the build).
// 2. Builds the app folder with electron-builder (settings in package.json, "build", target "dir").
// 3. Checks the app inside: only src/ and package.json, never sample or test data.
// 4. Names the folder "Studio Demo".
// Why a folder and not one portable exe: the portable exe unpacked itself to Temp on every start
// (about 25 seconds, and Avast blocked the unpacked copy), and opening it a second time showed an
// English "cannot be closed, Retry" message instead of bringing the open window to the front.
// The click tests (npm run test:ui) take a few minutes; run them before a release too.
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(DIST, 'Studio Demo');
const run = (cmd) => execSync(cmd, { cwd: ROOT, stdio: 'inherit' });

console.log('\n== 1. tests ==');
run('npm test');

console.log('\n== 2. build ==');
fs.rmSync(DIST, { recursive: true, force: true });
run('npx electron-builder --win --x64');

console.log('\n== 3. check ==');
const asar = require('@electron/asar');
const archive = path.join(DIST, 'win-unpacked', 'resources', 'app.asar');
const files = asar.listPackage(archive).map((f) => f.replace(/\\/g, '/'));
const forbidden = files.filter((f) => /dev-data|test-data|\/scripts\/|\/shots\/|\/docs\/|\.test\.js$/.test(f));
if (forbidden.length) {
  console.error('Files that must not be in the app:\n  ' + forbidden.join('\n  '));
  process.exit(1);
}

console.log('\n== 4. folder ==');
fs.renameSync(path.join(DIST, 'win-unpacked'), OUT);
const exe = path.join(OUT, 'Studio Demo.exe');
if (!fs.existsSync(exe)) { console.error('Missing: ' + exe); process.exit(1); }
const { version } = require(path.join(ROOT, 'package.json'));
const size = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size), 0);
console.log(`OK: ${files.length} files in the app, nothing from tests or sample data.`);
console.log(`Version ${version}: ${OUT} (${Math.round(size(OUT) / 1048576)} MB)`);
