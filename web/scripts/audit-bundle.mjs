import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');
const indexHtmlPath = path.join(distDir, 'index.html');

const MAX_ENTRY_JS_GZIP_BYTES = 200 * 1024; // 200 kB
const FORBIDDEN_MOCK_STRINGS = [
  'Reply drafted for Sarah regarding the Q4 budget',
  'thread-budget',
  'Simulation mode, no backend',
];

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(2)} kB`;
}

function collectAssetHrefs(html, regex) {
  const hrefs = [];
  let match;
  while ((match = regex.exec(html)) !== null) {
    if (match[1]) hrefs.push(match[1]);
  }
  return hrefs;
}

if (!fs.existsSync(indexHtmlPath)) {
  console.error(`ERROR: ${indexHtmlPath} not found. Run "npm run build" first.`);
  process.exit(1);
}

const html = fs.readFileSync(indexHtmlPath, 'utf8');

const entryJsRefs = [
  ...collectAssetHrefs(html, /<script[^>]+src="([^"]+\.js)"/g),
  ...collectAssetHrefs(html, /<link[^>]+rel="modulepreload"[^>]+href="([^"]+\.js)"/g),
];
const entryCssRefs = collectAssetHrefs(html, /<link[^>]+rel="stylesheet"[^>]+href="([^"]+\.css)"/g);

const errors = [];

let totalJsRaw = 0;
let totalJsGzip = 0;
console.log('Entry JS assets:');
for (const href of entryJsRefs) {
  const relPath = href.replace(/^\//, '');
  const fullPath = path.join(distDir, relPath);
  const content = fs.readFileSync(fullPath);
  const gz = zlib.gzipSync(content, { level: 9 }).length;
  totalJsRaw += content.length;
  totalJsGzip += gz;
  console.log(`  - ${relPath}: ${formatKb(content.length)} raw | ${formatKb(gz)} gzip-9`);

  if (relPath.includes('markdown')) {
    errors.push(`Forbidden eager markdown JS asset in dist/index.html: ${relPath}`);
  }
}

let totalCssRaw = 0;
let totalCssGzip = 0;
console.log('Entry CSS assets:');
for (const href of entryCssRefs) {
  const relPath = href.replace(/^\//, '');
  const fullPath = path.join(distDir, relPath);
  const content = fs.readFileSync(fullPath);
  const gz = zlib.gzipSync(content, { level: 9 }).length;
  totalCssRaw += content.length;
  totalCssGzip += gz;
  console.log(`  - ${relPath}: ${formatKb(content.length)} raw | ${formatKb(gz)} gzip-9`);

  if (relPath.includes('markdown')) {
    errors.push(`Forbidden eager markdown CSS asset in dist/index.html: ${relPath}`);
  }
}

console.log(
  `\nTotal Entry JS:  ${formatKb(totalJsRaw)} raw | ${formatKb(totalJsGzip)} gzip-9 (limit: ${formatKb(MAX_ENTRY_JS_GZIP_BYTES)})`,
);
console.log(`Total Entry CSS: ${formatKb(totalCssRaw)} raw | ${formatKb(totalCssGzip)} gzip-9`);

if (totalJsGzip > MAX_ENTRY_JS_GZIP_BYTES) {
  errors.push(
    `Entry JS gzip-9 size (${formatKb(totalJsGzip)}) exceeds budget (${formatKb(MAX_ENTRY_JS_GZIP_BYTES)}).`,
  );
}

// Verify production entry bundles and sourcemaps contain zero mock.ts references or fixture strings.
const assetsDir = path.join(distDir, 'assets');
const assetFiles = fs.readdirSync(assetsDir);
const indexJsFiles = assetFiles.filter((f) => /^index-.*\.js$/.test(f));

if (indexJsFiles.length === 0) {
  errors.push('No dist/assets/index-*.js file found.');
}

for (const jsFile of indexJsFiles) {
  const jsPath = path.join(assetsDir, jsFile);
  const jsText = fs.readFileSync(jsPath, 'utf8');
  for (const needle of FORBIDDEN_MOCK_STRINGS) {
    if (jsText.includes(needle)) {
      errors.push(`Forbidden mock string "${needle}" found in ${jsFile}`);
    }
  }

  const mapPath = `${jsPath}.map`;
  if (fs.existsSync(mapPath)) {
    const mapText = fs.readFileSync(mapPath, 'utf8');
    const parsed = JSON.parse(mapText);
    const sources = Array.isArray(parsed.sources) ? parsed.sources : [];
    const mockSources = sources.filter((s) => typeof s === 'string' && /(?:^|\/)mock\.ts$/.test(s));
    if (mockSources.length > 0) {
      errors.push(`Forbidden mock.ts source found in ${jsFile}.map: ${mockSources.join(', ')}`);
    }
  }
}

// Also check all production sourcemaps for mock.ts
for (const file of assetFiles) {
  if (!file.endsWith('.js.map')) continue;
  const parsed = JSON.parse(fs.readFileSync(path.join(assetsDir, file), 'utf8'));
  const sources = Array.isArray(parsed.sources) ? parsed.sources : [];
  const mockSources = sources.filter((s) => typeof s === 'string' && /(?:^|\/)mock\.ts$/.test(s));
  if (mockSources.length > 0) {
    errors.push(`Forbidden mock.ts source found in ${file}: ${mockSources.join(', ')}`);
  }
}

if (errors.length > 0) {
  console.error('\nBundle audit FAILED:');
  for (const err of errors) {
    console.error(`  ✗ ${err}`);
  }
  process.exit(1);
}

console.log('\nBundle audit PASSED.');
