import { test } from "../../fixtures/built-app.ts"
import { BuiltAppPage } from "../../pages/app/BuiltAppPage.ts"

test("once it's been opened, the app opens with no server, showing what was last kept", async ({ server, page }) => {
  const matt = await server.devLoginUser()
  await matt.addDomain("Home", "H")
  await matt.addTask("Fix the tap", { domain: "H" })
  const app = new BuiltAppPage(page)

  await app.openLookedAfter(`${server.httpUrl}/`)
  await app.expectTaskShown("Fix the tap")
  await app.expectCopyKept()

  await server.close()
  const offline = await app.reload()
  await app.expectOffline()
  await app.expectTaskShown("Fix the tap")
  await offline.expectNotSignedOut()
})
