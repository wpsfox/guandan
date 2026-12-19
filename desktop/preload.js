/* 掼蛋 · 网页和外壳之间的桥（预加载脚本）
   网页只认 window.webkit.messageHandlers.guandan（和 macOS 的 Swift 外壳同一个接口），
   这里把它接到主进程。网页拿不到 Node，也拿不到 Electron 的其它东西。 */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("webkit", {
  messageHandlers: {
    guandan: {
      postMessage: (payload) => ipcRenderer.invoke("native", payload),
    },
  },
});
