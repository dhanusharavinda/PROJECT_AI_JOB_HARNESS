// Optional local validation. Does not print resume text or contact values.
import { readFile } from 'node:fs/promises';
import { resumeSuggestions } from '../src/core.mjs';
import { getDocument } from '../vendor/pdf.mjs';
const path = process.argv[2];
if (!path) throw new Error('Pass the explicit local PDF path to inspect.');
const bytes = new Uint8Array(await readFile(path));
const task = getDocument({ data: bytes, isEvalSupported: false, useWorkerFetch: false, disableFontFace: true });
try {
  const pdf = await task.promise; let text = ''; const headerLinks = [];
  for (let index = 1; index <= pdf.numPages; index++) {
    const page = await pdf.getPage(index); const content = await page.getTextContent();
    text += content.items.map(item => item.str + (item.hasEOL ? '\n' : ' ')).join('') + '\n';
    if (index === 1) for (const link of await page.getAnnotations()) if (link.url && link.rect?.[1] >= page.view[1] + (page.view[3] - page.view[1]) * .65) headerLinks.push(link.url);
  }
  console.log(JSON.stringify({ pages: pdf.numPages, textExtracted: text.trim().length > 0, headerLinkCount: headerLinks.length, suggestedFields: Object.keys(resumeSuggestions(text, headerLinks)) }, null, 2));
} finally { await task.destroy(); }
