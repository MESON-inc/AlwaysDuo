const { contextBridge, ipcRenderer } = require("electron");
const invoke = name => (...args) => ipcRenderer.invoke("alwaysduo:" + name, ...args);
contextBridge.exposeInMainWorld("share", {
  legalStatus: invoke("legalStatus"), legalOpen: invoke("legalOpen"), legalAccept: invoke("legalAccept"),
  connection: invoke("connection"), cli: invoke("cli"),
  skill: invoke("skill"),
  environment: invoke("environment"), settings: invoke("settings"), configure: invoke("configure"),
  list: invoke("list"), select: invoke("select"), start: invoke("start"),
  failure: invoke("failure"), present: invoke("present"),
  poll: invoke("poll"), submit: invoke("submit"), stop: invoke("stop"),
});
