// 开发桌面：起 Vite → 等它监听 → 起 Electron 指向该 URL；Electron 退出后关 Vite。
import { spawn } from 'node:child_process';
import { createServer } from 'vite';
import electronPath from 'electron';

const server = await createServer({ server: { host: '127.0.0.1', port: 5178, strictPort: true } });
await server.listen();
const url = server.resolvedUrls?.local?.[0] ?? 'http://127.0.0.1:5178/';
console.log(`[novel-harness] Vite: ${url}`);

const env = { ...process.env, NOVEL_DEV_URL: url };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electronPath, ['electron/main.cjs', '--no-sandbox'], {
  stdio: 'inherit',
  env,
  windowsHide: false,
});
let closing = false;
async function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  await server.close().catch(() => undefined);
  process.exitCode = code;
}
child.on('exit', (code) => {
  void shutdown(code ?? 0);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    child.kill();
    void shutdown(0);
  });
}
