// Verifies every package in package-lock.json was published at least MIN_DAYS ago.
// Usage: node scripts/check-deps-age.js   (exit code 1 if any package is too new)
const { execFileSync } = require('child_process');
const path = require('path');

const MIN_DAYS = 14;
const lock = require(path.join(__dirname, '..', 'package-lock.json'));
const cutoff = Date.now() - MIN_DAYS * 864e5;
const problems = [];

for (const [p, info] of Object.entries(lock.packages)) {
  if (!p) continue;
  const name = p.split('node_modules/').pop();
  try {
    const out = execFileSync('npm', ['view', name, 'time', '--json'], { shell: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const published = new Date(JSON.parse(out)[info.version]);
    if (!(published <= cutoff)) problems.push(`${name}@${info.version} published ${published.toISOString().slice(0, 10)}`);
  } catch {
    problems.push(`${name}@${info.version}: could not check`);
  }
}

if (problems.length) {
  console.log(`Packages newer than ${MIN_DAYS} days:\n  ` + problems.join('\n  '));
  process.exit(1);
}
console.log(`All packages are at least ${MIN_DAYS} days old.`);
