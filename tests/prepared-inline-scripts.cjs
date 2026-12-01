// Run after python cloudflare_prepare.py to catch malformed inline scripts.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../dist/index.html'), 'utf8');
let count = 0;
for (const [, attrs, script] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
  if (/\bsrc\s*=/.test(attrs)) continue;
  new vm.Script(script, {filename: `prepared-inline-${++count}.js`});
}
assert(count > 0);
assert.match(html, /<script defer src="rf-delibird-winter\.js\?v=\d+"><\/script><\/body>/);
assert.equal((html.match(/src="rf-delibird-winter\.js/g) || []).length, 1);
console.log(`Parsed ${count} inline scripts; event script is included once.`);
