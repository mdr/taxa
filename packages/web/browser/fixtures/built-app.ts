import { execFileSync } from "node:child_process"
import { join } from "node:path"
import { test as base } from "@playwright/test"
import { timeZone } from "@taxa/shared/dates/plain-date"
import { InProcessServer } from "../../../server/src/test-support/in-process-server.ts"

const WEB = join(import.meta.dirname, "../..")

/**
 * The web app as it's deployed: built, service worker and all, and served
 * by the test's own server from the same origin, as service workers need
 * (Playwright drives them in Chromium). Built once per worker, into a
 * folder of its own so workers don't overwrite each other's.
 */
export const test = base.extend<{ server: InProcessServer }, { builtApp: string }>({
  builtApp: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads a fixture's needs from its first parameter.
    async ({}, use, workerInfo) => {
      const folder = join(WEB, "../../smoke-out", `built-app-${workerInfo.workerIndex}`)
      execFileSync("pnpm", ["exec", "vp", "build", "--outDir", folder, "--emptyOutDir"], { cwd: WEB, stdio: "pipe" })
      await use(folder)
    },
    { scope: "worker", timeout: 120_000 }
  ],
  server: async ({ builtApp }, use) => {
    const server = await InProcessServer.start({
      webRoot: builtApp,
      devLogin: { name: "Matt", timeZone: timeZone("Europe/London") }
    })
    try {
      await use(server)
    } finally {
      await server.close().catch(() => undefined)
    }
  }
})
