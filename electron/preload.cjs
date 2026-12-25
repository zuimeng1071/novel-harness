// 只暴露模型流式请求与保留状态/响应头的通用缓冲请求；页面没有 Node、fs、ipcRenderer 的任意访问权。
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('novelDesktop', {
  startStream(request) {
    ipcRenderer.send('model:start', request);
  },
  cancelStream(id) {
    ipcRenderer.send('model:cancel', id);
  },
  onChunk(callback) {
    const listener = (_event, id, text) => callback(id, text);
    ipcRenderer.on('model:chunk', listener);
    return () => ipcRenderer.removeListener('model:chunk', listener);
  },
  onDone(callback) {
    const listener = (_event, id) => callback(id);
    ipcRenderer.on('model:done', listener);
    return () => ipcRenderer.removeListener('model:done', listener);
  },
  onError(callback) {
    const listener = (_event, id, message) => callback(id, message);
    ipcRenderer.on('model:error', listener);
    return () => ipcRenderer.removeListener('model:error', listener);
  },
  requestText(request) {
    return ipcRenderer.invoke('net:request', request);
  },
});
