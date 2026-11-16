import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
await mkdir(new URL('../vendor/', import.meta.url), { recursive: true });
const files = ['legacy/build/pdf.mjs', 'legacy/build/pdf.worker.mjs', 'LICENSE'];
const hashes = {};
for (const file of files) {
  const source = new URL(`../node_modules/pdfjs-dist/${file}`, import.meta.url);
  const name = file.split('/').at(-1);
  await copyFile(source, new URL(`../vendor/${name}`, import.meta.url));
  hashes[name] = createHash('sha256').update(await readFile(source)).digest('hex');
}
await writeFile(new URL('../vendor/provenance.json', import.meta.url), JSON.stringify({ package: 'pdfjs-dist', version: '6.5.438', build: 'legacy (bundled compatibility polyfills)', source: 'https://github.com/mozilla/pdf.js', license: 'Apache-2.0', sha256: hashes }, null, 2) + '\n');
console.log('Bundled PDF.js module, worker and Apache license. No runtime downloads.');
