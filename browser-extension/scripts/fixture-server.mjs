import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const files = new Set(['/panel.css', '/src/panel.mjs', '/src/core.mjs', '/src/agent-client.mjs', '/src/profiles.mjs', '/vendor/pdf.mjs', '/vendor/pdf.worker.mjs', '/fixtures/preview.mjs', '/fixtures/application.html', '/fixtures/application.js', '/fixtures/wizard.html', '/fixtures/wizard.js']);
const server = createServer(async (request, response) => {
  try {
    if (request.method !== 'GET') { response.writeHead(405); response.end(); return; }
    const path = new URL(request.url, 'http://127.0.0.1').pathname;
    if (path === '/preview') {
      let html = await readFile(new URL('panel.html', root), 'utf8');
      html = html.replace('href="panel.css"', 'href="/panel.css"').replace('src="src/panel.mjs"', 'src="/fixtures/preview.mjs"');
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); response.end(html); return;
    }
    if (!files.has(path)) { response.writeHead(404); response.end('Not found'); return; }
    const bytes = await readFile(new URL('.' + path, root));
    const mime = path.endsWith('.css') ? 'text/css' : path.endsWith('.html') ? 'text/html' : 'text/javascript';
    response.writeHead(200, { 'Content-Type': mime + '; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); response.end(bytes);
  } catch { response.writeHead(500); response.end('Fixture unavailable'); }
});
server.listen(3778, '127.0.0.1', () => console.log('Synthetic preview: http://127.0.0.1:3778/preview?tab=1\nLocal form: http://127.0.0.1:3778/fixtures/application.html'));
