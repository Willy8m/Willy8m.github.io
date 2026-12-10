// Screenshots apps into <slug>/thumb.jpg and records a cache-busting `thumb` in apps.json.
// Usage: node thumbs.mjs <siteRoot> [slug ...]   (no slugs = every app missing a thumbnail)
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';

const root = resolve(process.argv[2]);
const apps = JSON.parse(readFileSync(join(root, 'apps.json'), 'utf8'));
let slugs = process.argv.slice(3).filter(s => apps.some(a => a.slug === s));
if (!slugs.length) slugs = apps.filter(a => !existsSync(join(root, a.slug, 'thumb.jpg'))).map(a => a.slug);
if (!slugs.length) { console.log('nothing to screenshot'); process.exit(0); }

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.wasm': 'application/wasm' };
const server = createServer((req, res) => {
  let p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(root)) { res.writeHead(403).end(); return; }
  if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
  if (!existsSync(p)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }).end(readFileSync(p));
}).listen(8123);

const browser = await chromium.launch();
const stamp = Date.now().toString(36);
for (const slug of slugs) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 750 }, colorScheme: 'dark' });
  try {
    await page.goto(`http://localhost:8123/${slug}/`, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(2500); // let animations / first frame settle
    await page.screenshot({ path: join(root, slug, 'thumb.jpg'), type: 'jpeg', quality: 72 });
    const a = apps.find(x => x.slug === slug); a.thumb = `${slug}/thumb.jpg?v=${stamp}`;
    console.log('shot', slug);
  } catch (e) { console.log('FAILED', slug, e.message); }
  await page.close();
}
await browser.close(); server.close();
writeFileSync(join(root, 'apps.json'), JSON.stringify(apps, null, 2) + '\n');
