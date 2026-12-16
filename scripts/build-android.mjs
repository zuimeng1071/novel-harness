// 构建 Android debug APK：Web 构建 → Capacitor 同步 → Gradle → 复制到 output/。
// 依赖本机 JDK 21 / Android SDK / Gradle 缓存；SDK 路径可用 ANDROID_HOME 或 android/local.properties，
// Java 用 JAVA_HOME，Gradle 缓存可用 GRADLE_USER_HOME。CI 或首次构建时可去掉 GRADLE_OFFLINE。
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const androidDir = path.join(root, 'android');
const isWindows = process.platform === 'win32';
const packageJson = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = packageJson.version;

function run(command, args, cwd = root, extraEnv = {}) {
  const result = spawnSync(command, args, {
    cwd,
    env: { ...process.env, ...extraEnv },
    stdio: 'inherit',
    shell: isWindows,
  });
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} 失败（退出码 ${result.status}）`);
}

function timestamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

run('pnpm', ['build']);
run('pnpm', ['exec', 'cap', 'sync', 'android']);

const gradleArgs = ['assembleDebug', '--console=plain'];
if (process.env.GRADLE_OFFLINE === '1' || process.env.GRADLE_OFFLINE === 'true') gradleArgs.push('--offline');
if (process.env.JAVA_HOME === undefined || process.env.JAVA_HOME === '') {
  console.warn('提示：未设置 JAVA_HOME，将使用 PATH 中的 Java。需要 JDK 21。');
}
run(isWindows ? 'gradlew.bat' : './gradlew', gradleArgs, androidDir);

const apkPath = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
if (!existsSync(apkPath)) throw new Error(`构建成功但没有找到 APK：${apkPath}`);
const bytes = readFileSync(apkPath);
const sha256 = createHash('sha256').update(bytes).digest('hex');
const outputDir = path.join(root, 'output');
mkdirSync(outputDir, { recursive: true });
const name = `novel-harness-v${version}-${timestamp()}.apk`;
const versionedPath = path.join(outputDir, name);
copyFileSync(apkPath, versionedPath);
copyFileSync(apkPath, path.join(outputDir, 'novel-harness-latest.apk'));

console.log(`\nAPK: ${versionedPath}`);
console.log(`大小: ${(statSync(versionedPath).size / 1024 / 1024).toFixed(2)} MB`);
console.log(`SHA256: ${sha256}`);
