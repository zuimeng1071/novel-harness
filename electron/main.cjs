// Electron 主进程：只做窗口 + 模型请求的原生流式转发。
// 不接触作品数据：会话、消息、文档全部在渲染层 IndexedDB；密钥只随用户设置传给模型端点。
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('node:path');

// Windows 上 GPU 进程沙箱在管理员权限/部分虚拟机环境会启动失败，Chromium 会直接退出；
// 只放宽 GPU 子进程的沙箱，渲染进程沙箱保持开启；应用只加载本地 dist，不加载远程页面。
if (process.platform === 'win32') app.commandLine.appendSwitch('disable-gpu-sandbox');

const activeStreams = new Map();
const STREAM_ID_PATTERN = /^[A-Za-z0-9_-]{1,96}$/;
const MAX_ERROR_BODY_CHARS = 1600;
const MAX_BUFFERED_RESPONSE_BYTES = 4 * 1024 * 1024;
const BUFFERED_REQUEST_TIMEOUT_MS = 70_000;
const BUFFERED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']);

function sendTo(sender, channel, ...args) {
  try {
    if (!sender.isDestroyed()) {
      sender.send(channel, ...args);
    }
  } catch {
    // 渲染窗口已经关闭：丢弃这条推送
  }
}

function validateRequest(request) {
  if (request === null || typeof request !== 'object') {
    throw new Error('无效的模型请求');
  }
  if (typeof request.id !== 'string' || !STREAM_ID_PATTERN.test(request.id)) {
    throw new Error('无效的请求 id');
  }
  if (typeof request.url !== 'string') {
    throw new Error('缺少模型接口地址');
  }
  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('模型接口地址只支持 http/https');
  }
  const method = typeof request.method === 'string' && request.method !== '' ? request.method : 'POST';
  const headers = {};
  if (request.headers !== null && typeof request.headers === 'object') {
    for (const [key, value] of Object.entries(request.headers)) {
      if (typeof value === 'string') {
        headers[key] = value;
      }
    }
  }
  const body = typeof request.body === 'string' ? request.body : '';
  return { id: request.id, url: url.toString(), method, headers, body };
}

function validateBufferedRequest(rawRequest) {
  if (rawRequest === null || typeof rawRequest !== 'object') {
    throw new Error('无效的通用请求');
  }
  if (typeof rawRequest.url !== 'string') throw new Error('缺少请求地址');
  let url;
  try {
    url = new URL(rawRequest.url);
  } catch {
    throw new Error('无效的请求地址');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('请求地址只支持 http/https');
  }
  if (url.username !== '' || url.password !== '') {
    throw new Error('请求地址不能包含账号或密码');
  }
  const method = typeof rawRequest.method === 'string' && rawRequest.method !== ''
    ? rawRequest.method.toUpperCase()
    : 'GET';
  if (!BUFFERED_METHODS.has(method)) throw new Error('不支持的请求方法');
  const headers = {};
  if (rawRequest.headers !== null && typeof rawRequest.headers === 'object') {
    for (const [key, value] of Object.entries(rawRequest.headers)) {
      if (typeof value === 'string') headers[key] = value;
    }
  }
  const body = typeof rawRequest.body === 'string' ? rawRequest.body : '';
  return { url: url.toString(), method, headers, body };
}

/** 通用缓冲请求：用于 MCP/嵌入等需要真实状态码与响应头的非模型流式接口。 */
async function handleBufferedRequest(rawRequest) {
  const request = validateBufferedRequest(rawRequest);
  let response;
  try {
    response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body === '' || request.method === 'GET' || request.method === 'HEAD'
        ? undefined
        : request.body,
      signal: AbortSignal.timeout(BUFFERED_REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new Error(`请求超时（${Math.round(BUFFERED_REQUEST_TIMEOUT_MS / 1000)} 秒）`);
    }
    throw new Error('网络请求失败');
  }
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BUFFERED_RESPONSE_BYTES) {
    throw new Error('响应体过大，已拒绝读取');
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > MAX_BUFFERED_RESPONSE_BYTES) {
    throw new Error('响应体过大，已拒绝读取');
  }
  const headers = {};
  response.headers.forEach((value, key) => {
    headers[key] = value;
  });
  return {
    status: response.status,
    statusText: response.statusText,
    headers,
    body: new TextDecoder('utf-8').decode(buffer),
  };
}

async function readErrorBody(response) {
  try {
    const text = await response.text();
    return text.length > MAX_ERROR_BODY_CHARS ? `${text.slice(0, MAX_ERROR_BODY_CHARS)}…` : text;
  } catch {
    return '';
  }
}

async function handleModelStream(event, rawRequest) {
  const sender = event.sender;
  let request;
  try {
    request = validateRequest(rawRequest);
  } catch (error) {
    if (rawRequest !== null && typeof rawRequest === 'object' && typeof rawRequest.id === 'string') {
      sendTo(sender, 'model:error', rawRequest.id, error instanceof Error ? error.message : String(error));
    }
    return;
  }

  if (activeStreams.has(request.id)) {
    sendTo(sender, 'model:error', request.id, '重复的请求 id');
    return;
  }

  const controller = new AbortController();
  activeStreams.set(request.id, controller);
  try {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body === '' ? undefined : request.body,
      signal: controller.signal,
    });

    if (!response.ok) {
      const body = await readErrorBody(response);
      const detail = body.trim() === '' ? response.statusText : body.trim();
      throw new Error(`HTTP ${response.status}${detail === '' ? '' : `：${detail}`}`);
    }
    if (response.body === null) {
      throw new Error('模型接口没有返回内容');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value === undefined) continue;
      received += value.byteLength;
      const text = decoder.decode(value, { stream: true });
      if (text !== '') sendTo(sender, 'model:chunk', request.id, text);
    }
    const tail = decoder.decode();
    if (tail !== '') sendTo(sender, 'model:chunk', request.id, tail);
    if (received === 0) {
      throw new Error('模型接口返回了空响应');
    }
    sendTo(sender, 'model:done', request.id);
  } catch (error) {
    if (controller.signal.aborted) {
      // 由用户取消触发：渲染侧已通过 abortSignal 结束，这里不用再报错
    } else {
      const message = error instanceof Error ? error.message : String(error);
      sendTo(sender, 'model:error', request.id, message);
    }
  } finally {
    if (activeStreams.get(request.id) === controller) {
      activeStreams.delete(request.id);
    }
  }
}

ipcMain.on('model:start', (event, request) => {
  void handleModelStream(event, request);
});

ipcMain.on('model:cancel', (_event, id) => {
  if (typeof id !== 'string') return;
  const controller = activeStreams.get(id);
  if (controller !== undefined) {
    controller.abort();
    activeStreams.delete(id);
  }
});

ipcMain.handle('net:request', (_event, request) => handleBufferedRequest(request));

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#f5f1e8',
    autoHideMenuBar: true,
    title: 'Novel Harness',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.NOVEL_DEV_URL;
  if (typeof devUrl === 'string' && devUrl !== '') {
    void window.loadURL(devUrl);
  } else {
    void window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  for (const controller of activeStreams.values()) controller.abort();
  activeStreams.clear();
  if (process.platform !== 'darwin') app.quit();
});
