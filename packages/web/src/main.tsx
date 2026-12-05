import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./app/App.tsx"
import "@fontsource-variable/inter"
import "./global.css"
import { appLogger } from "./telemetry/app-telemetry.ts"
import { LOG_CODES } from "./telemetry/codes.ts"
import { logUncaughtErrors } from "./telemetry/error-listeners.ts"
import { startTheme } from "./settings/theme.ts"
import { startServiceWorker } from "./update/service-worker.ts"
import { appDrafts, openDrafts } from "./local/app-drafts.ts"
import { closeLocalDb } from "./local/app-local-db.ts"

logUncaughtErrors(window, appLogger)
startTheme()
openDrafts()
// What's being written is kept as the page goes: a reload, an update, the app closed.
// Then the database is closed, as WebKit may drop it while the page sleeps: the next use opens it afresh.
window.addEventListener("pagehide", () => void appDrafts.flush().finally(closeLocalDb))
document.addEventListener("freeze", closeLocalDb)
// Built only: the development server serves files as they change.
if (import.meta.env.PROD) startServiceWorker()
appLogger.info(LOG_CODES.app.started, "the app started", { path: window.location.pathname })

const root = document.getElementById("root")
if (!root) throw new Error("index.html has no #root")

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>
)
