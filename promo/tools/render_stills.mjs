// Preview helper: bundle once, render many stills for visual QA.
// Usage: node tools/render_stills.mjs --frames 60,150,550 --out-dir out/preview
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle } from '@remotion/bundler';
import { renderStill, selectComposition } from '@remotion/renderer';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const chromeCandidates = [
  process.env.REMOTION_BROWSER_EXECUTABLE,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);
const browserExecutable = chromeCandidates.find((candidate) => fs.existsSync(candidate));
if (!browserExecutable) throw new Error('System Chrome was not found');

function parseArg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const frames = parseArg(
  'frames',
  '0,60,150,320,550,790,885,1080,1340,1500,1780,2000,2280,2530,2635',
)
  .split(',')
  .map((value) => Number(value))
  .filter(Number.isFinite);
const outDir = path.resolve(projectRoot, parseArg('out-dir', 'out/preview'));
const compositionId = parseArg('composition', 'NovelHarnessPromo');
const bundleDir = path.join(projectRoot, 'out', 'tmp', `preview-bundle-${compositionId}`);
fs.mkdirSync(outDir, { recursive: true });
fs.rmSync(bundleDir, { recursive: true, force: true });
fs.mkdirSync(bundleDir, { recursive: true });

const browserOptions = { browserExecutable, chromeMode: 'chrome-for-testing' };
console.log(`[stills] bundling…`);
const serveUrl = await bundle({
  entryPoint: path.join(projectRoot, 'src', 'index.ts'),
  publicDir: path.join(projectRoot, 'public'),
  outDir: bundleDir,
});
const composition = await selectComposition({
  serveUrl,
  id: compositionId,
  inputProps: {},
  timeoutInMilliseconds: 180000,
  ...browserOptions,
});
console.log(`[stills] composition ${composition.width}x${composition.height} @ ${composition.fps}fps`);

for (const frame of frames) {
  const started = Date.now();
  const output = path.join(outDir, `frame-${String(frame).padStart(4, '0')}.png`);
  await renderStill({
    composition,
    serveUrl,
    output,
    frame,
    imageFormat: 'png',
    inputProps: {},
    overwrite: true,
    timeoutInMilliseconds: 180000,
    ...browserOptions,
    onBrowserLog: (log) => {
      if (log.text.toLowerCase().includes('error') || log.type === 'error') {
        console.error(`[browser:${frame}] ${log.text.slice(0, 500)}`);
      }
    },
  });
  console.log(`[stills] ${frame} -> ${path.relative(projectRoot, output)} (${Date.now() - started}ms)`);
}
