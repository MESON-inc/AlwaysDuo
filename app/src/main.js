import { app } from "electron";
import { join } from "node:path";
import { environment } from "./relay-config.js";
import { removeLeftovers } from "./session.js";
import { forgetWindow } from "./shared-window.js";
import { openShareWindow } from "./window.js";

if (!app.isPackaged && environment === "dev") {
  app.setName("AlwaysDuo DEV");
  app.setPath("userData", join(app.getPath("appData"), app.getName()));
}
const show = () => openShareWindow(import.meta.dirname);
if (!app.requestSingleInstanceLock()) app.quit();
else {
  if (environment === "dev") {
    process.env.ALWAYSDUO_SESSIONS = join(app.getPath("userData"), "sessions");
  }
  removeLeftovers();
  forgetWindow();
  app.on("second-instance", show);
  app.on("window-all-closed", () => app.quit());
  void app.whenReady().then(show);
}
