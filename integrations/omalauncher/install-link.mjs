import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';

const [input] = process.argv.slice(2);
let origin;
try {
  const address = new URL(input);
  if (address.protocol === 'https:' && !address.username && !address.password &&
      !address.search && !address.hash && address.pathname === '/' &&
      /^[\w.-]+(?::\d+)?$/.test(address.host) && !address.hostname.endsWith('.invalid')) {
    origin = address.origin;
  }
} catch {
  // The usage message below also covers invalid or missing input.
}

if (!origin) {
  console.error('Usage: node integrations/omalauncher/install-link.mjs https://your-career-ops-host');
  process.exitCode = 1;
} else {
  const template = readFileSync(new URL('./career-ops-events.owl', import.meta.url), 'utf8');
  const widget = template.replace('https://career-ops.example.invalid', origin);
  const compressed = deflateRawSync(widget, { level: 9 }).toString('base64url');
  console.log(`https://simonschubert.github.io/omarchy-widgets/w#owl1.${compressed}`);
}
