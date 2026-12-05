import { test } from "../../fixtures/built-app.ts"
import { BuiltAppPage } from "../../pages/BuiltAppPage.ts"

test("once it's been opened, the app opens with no server, never keeping the API's answers", async ({
  server,
  page
}) => {
  const matt = await server.devLoginUser()
  await matt.addDomain("Home", "H")
  await matt.addTask("Fix the tap", { domain: "H" })
  const app = new BuiltAppPage(page)

  await app.openLookedAfter(`${server.httpUrl}/`)
  // The API still answers through the worker.
  await app.expectTaskShown("Fix the tap")

  await server.close()
  const offline = await app.reload()
  await offline.expectServerUnreachable()
  await offline.expectNotSignedOut()
})
