import { app } from "electron";
import { removeLeftovers } from "./session.js";
import { openShareWindow } from "./window.js";

const show = () => openShareWindow(import.meta.dirname);
if (!app.requestSingleInstanceLock()) app.quit();
else {
  removeLeftovers();
  app.on("second-instance", show);
  app.on("window-all-closed", () => app.quit());
  void app.whenReady().then(show);
}
