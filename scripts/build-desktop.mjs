// 构建 Windows 桌面 zip：Vite 构建 → 组装最小运行目录 → @electron/packager → zip 到 output/。
// 运行前需已安装依赖（pnpm install）；打包时会下载/复用 Electron 运行时缓存。
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packager } from '@electron/packager';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageJson = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = packageJson.version;
const isWindows = process.platform === 'win32';

function run(command, args, cwd = root) {
  const result = spawnSync(command, args, {
    cwd,
    env: process.env,
    stdio: 'inherit',
    shell: isWindows,
  });
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} 失败（退出码 ${result.status}）`);
}

if (!isWindows) throw new Error('桌面 zip 构建脚本目前只支持在 Windows 上运行');

run('pnpm', ['build']);

// 只把运行时真正需要的文件放进打包目录，避免把 React/Capacitor/开发依赖带进安装包。
const stageDir = path.join(root, '.desktop-stage');
const outputRoot = path.join(root, 'output');
const unpackedRoot = path.join(outputRoot, 'desktop');
const electronCacheDir = path.join(outputRoot, '.electron-cache');
rmSync(stageDir, { recursive: true, force: true });
rmSync(unpackedRoot, { recursive: true, force: true });
mkdirSync(stageDir, { recursive: true });
mkdirSync(unpackedRoot, { recursive: true });
cpSync(path.join(root, 'dist'), path.join(stageDir, 'dist'), { recursive: true });
cpSync(path.join(root, 'electron'), path.join(stageDir, 'electron'), { recursive: true });
writeFileSync(
  path.join(stageDir, 'package.json'),
  `${JSON.stringify(
    {
      name: 'novel-harness',
      productName: 'Novel Harness',
      version,
      private: true,
      description: packageJson.description,
      main: 'electron/main.cjs',
    },
    null,
    2,
  )}\n`,
);

// 直接用已安装的 electron/dist 打一个本地 zip 给 packager 用，避免打包时再联网下载运行时。
const electronVersion = JSON.parse(
  readFileSync(path.join(root, 'node_modules', 'electron', 'package.json'), 'utf8'),
).version;
const electronDistDir = path.join(root, 'node_modules', 'electron', 'dist');
const electronZipPath = path.join(electronCacheDir, `electron-v${electronVersion}-win32-x64.zip`);
if (!existsSync(electronZipPath)) {
  mkdirSync(electronCacheDir, { recursive: true });
  const zipElectron = [
    "$ErrorActionPreference='Stop'",
    `Compress-Archive -Path '${electronDistDir}\\*' -DestinationPath '${electronZipPath}' -CompressionLevel Optimal -Force`,
  ].join('; ');
  run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', zipElectron]);
}

try {
  const appPaths = await packager({
    dir: stageDir,
    out: unpackedRoot,
    name: 'Novel Harness',
    executableName: 'Novel Harness',
    platform: 'win32',
    arch: 'x64',
    electronVersion,
    electronZipDir: electronCacheDir,
    overwrite: true,
    asar: true,
    icon: path.join(root, 'build', 'icon.ico'),
    appVersion: version,
    prune: false,
    win32metadata: {
      CompanyName: 'Novel Harness',
      FileDescription: 'Novel Harness — 本地优先的 AI 小说写作工作台',
      OriginalFilename: 'Novel Harness.exe',
      ProductName: 'Novel Harness',
      InternalName: 'novel-harness',
    },
  });
  const appDir = appPaths[0];
  if (appDir === undefined || !existsSync(path.join(appDir, 'Novel Harness.exe'))) {
    throw new Error('打包完成但没有找到 Novel Harness.exe');
  }
  // packager 默认输出 "Novel Harness-win32-x64" 目录；改成更干净的解压文件夹名。
  const finalDir = path.join(unpackedRoot, 'Novel Harness');
  renameSync(appDir, finalDir);

  const zipPath = path.join(outputRoot, `novel-harness-v${version}-win64.zip`);
  const zipCommand = [
    "$ErrorActionPreference='Stop'",
    `Compress-Archive -LiteralPath '${finalDir}' -DestinationPath '${zipPath}' -CompressionLevel Optimal -Force`,
  ].join('; ');
  run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', zipCommand]);

  console.log(`\n桌面版: ${zipPath}`);
  console.log(`大小: ${(statSync(zipPath).size / 1024 / 1024).toFixed(2)} MB`);
  console.log(`解压后运行 "Novel Harness\\Novel Harness.exe" 即可，免安装。`);
} finally {
  rmSync(stageDir, { recursive: true, force: true });
}
