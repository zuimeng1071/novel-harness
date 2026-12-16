// 启动本地 Electron。显式清掉 ELECTRON_RUN_AS_NODE（若环境里残留，Electron 会退化成 Node）。
import { spawn } from 'node:child_process';
import electronPath from 'electron';

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const args = ['electron/main.cjs'];
// 开发机若以管理员身份运行，Chromium 沙箱会直接退出；开发启动脚本默认关沙箱。
if (process.env.NOVEL_DESKTOP_SANDBOX !== '1') args.push('--no-sandbox');

const child = spawn(electronPath, args, { stdio: 'inherit', env, windowsHide: false });
child.on('exit', (code) => {
  process.exitCode = code ?? 0;
});
