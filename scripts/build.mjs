// Copies the static site to dist/. Relative URLs only, so dist/ works under any subpath (e.g. /ctrl/).
import { cpSync, rmSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const src = 'site', out = 'dist';
if (existsSync(out)) rmSync(out, { recursive: true });
cpSync(src, out, { recursive: true, filter: p => !/(^|\/)\.[^/]+$/.test(p) });
let n = 0; (function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : n++; } })(out);
console.log(`dist/ ready: ${n} files`);
