// Production renderer: one bundle, H.264 + AAC, local system Chrome.
// Usage: node tools/render_video.mjs [--out out/novel-harness-promo.mp4] [--range 0-2639] [--crf 16]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');

function parseArg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const chromeExecutable = [
  process.env.REMOTION_BROWSER_EXECUTABLE,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
].find((candidate) => candidate && fs.existsSync(candidate));
if (!chromeExecutable) throw new Error('System Chrome was not found');

const output = path.resolve(projectRoot, parseArg('out', 'out/novel-harness-promo.mp4'));
const compositionId = parseArg('composition', 'NovelHarnessPromo');
const reportPath = path.resolve(projectRoot, parseArg('report', 'out/render-report.json'));
const crf = Number(parseArg('crf', '16'));
const concurrency = Number(parseArg('concurrency', process.env.REMOTION_CONCURRENCY || '2'));
const imageFormat = parseArg('image-format', 'png');
const rangeArg = parseArg('range', '');
const frameRange = rangeArg
  ? rangeArg.split('-').map((value) => Number(value)).filter(Number.isFinite)
  : undefined;
if (frameRange && (frameRange.length !== 2 || frameRange[0] < 0 || frameRange[1] < frameRange[0])) {
  throw new Error(`Invalid --range: ${rangeArg}`);
}

const tmpDir = path.join(projectRoot, 'out', 'tmp', 'render-bundle');
const partPath = output.endsWith('.mp4') ? output.replace(/\.mp4$/, '.part.mp4') : `${output}.part.mp4`;
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.mkdirSync(tmpDir, { recursive: true });
fs.rmSync(partPath, { force: true });

const browserOptions = { browserExecutable: chromeExecutable, chromeMode: 'chrome-for-testing' };
console.log(`[render] bundling project…`);
const serveUrl = await bundle({
  entryPoint: path.join(projectRoot, 'src', 'index.ts'),
  publicDir: path.join(projectRoot, 'public'),
  outDir: tmpDir,
});
const composition = await selectComposition({
  serveUrl,
  id: compositionId,
  inputProps: {},
  timeoutInMilliseconds: 180000,
  ...browserOptions,
});
console.log(
  `[render] ${composition.width}x${composition.height} @ ${composition.fps}fps · ${composition.durationInFrames} frames · range=${frameRange ? frameRange.join('-') : 'full'} · concurrency=${concurrency} · crf=${crf}`,
);

const startedAt = Date.now();
let lastLogged = -1;
let lastStage = '';
const result = await renderMedia({
  composition,
  serveUrl,
  outputLocation: partPath,
  codec: 'h264',
  crf,
  pixelFormat: 'yuv420p',
  colorSpace: 'bt709',
  imageFormat,
  ...(imageFormat === 'jpeg' ? { jpegQuality: 95 } : {}),
  audioCodec: 'aac',
  audioBitrate: '320k',
  concurrency,
  overwrite: true,
  timeoutInMilliseconds: 180000,
  ...(frameRange ? { frameRange } : {}),
  ...browserOptions,
  onBrowserLog: (log) => {
    if (log.text.toLowerCase().includes('error') || log.type === 'error') {
      console.error(`[browser] ${log.text.slice(0, 500)}`);
    }
  },
  onProgress: ({ renderedFrames, encodedFrames, stitchStage, progress }) => {
    const now = Date.now();
    const elapsed = Math.round((now - startedAt) / 1000);
    const bucket = Math.floor(progress * 100);
    if (bucket !== lastLogged || stitchStage !== lastStage || now - startedAt > 0 && renderedFrames % 90 === 0) {
      const total = frameRange ? frameRange[1] - frameRange[0] + 1 : composition.durationInFrames;
      console.log(
        `[render] ${(progress * 100).toFixed(1)}% rendered=${renderedFrames}/${total} encoded=${encodedFrames} stage=${stitchStage} elapsed=${elapsed}s`,
      );
      lastLogged = bucket;
      lastStage = stitchStage;
    }
  },
});
fs.renameSync(partPath, output);
const stat = fs.statSync(output);
const summary = {
  output,
  bytes: stat.size,
  crf,
  concurrency,
  frameRange: frameRange ?? null,
  elapsedSec: Math.round((Date.now() - startedAt) / 1000),
};
fs.writeFileSync(
  reportPath,
  JSON.stringify({ ...summary, resultKeys: Object.keys(result ?? {}) }, null, 2),
);
console.log(JSON.stringify(summary));
