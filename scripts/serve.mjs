// Tiny static server for local testing: npm run serve [-- dist] [-- --port 8080]. Serves under /ctrl/ to mimic GitHub Pages.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
const args = process.argv.slice(2);
const root = args.find(a => !a.startsWith('--')) || 'site';
const port = Number((args[args.indexOf('--port') + 1]) || 8080);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!p.startsWith('/ctrl/')) { res.writeHead(302, { location: '/ctrl/' }); return res.end(); }
  p = normalize(p.slice(5)); if (p.endsWith('/')) p += 'index.html';
  try { const b = await readFile(join(root, p)); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(b); }
  catch { res.writeHead(404); res.end('not found'); }
}).listen(port, () => console.log(`http://localhost:${port}/ctrl/  (serving ${root})`));
