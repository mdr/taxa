import { describe, expect, it } from "vite-plus/test"
import { configFrom } from "./config.ts"

describe("configFrom", () => {
  it("needs a database, and defaults the port, build and identity provider", () => {
    expect(() => configFrom({})).toThrow()
    expect(configFrom({ DATABASE_URL: "postgres://localhost/taxa" })).toEqual({
      PORT: 8787,
      DATABASE_URL: "postgres://localhost/taxa",
      TAXA_BUILD: "dev",
      TAXA_TIME_ZONE: "Europe/London",
      TAXA_OIDC_ISSUER: "https://accounts.google.com",
      TAXA_MIN_CLIENT: {}
    })
  })

  it("takes the address to listen on and the web app's folder, when given", () => {
    const config = configFrom({ DATABASE_URL: "postgres://x", HOST: "127.0.0.1", TAXA_WEB_ROOT: "/srv/taxa-web" })
    expect(config).toMatchObject({ HOST: "127.0.0.1", TAXA_WEB_ROOT: "/srv/taxa-web" })
  })

  it("reads the port as a number", () => {
    expect(configFrom({ DATABASE_URL: "postgres://localhost/taxa", PORT: "9000" }).PORT).toBe(9000)
  })
})

describe("configFrom's minimum clients", () => {
  it("reads them per client, and refuses what isn't one", () => {
    expect(configFrom({ DATABASE_URL: "postgres://x", TAXA_MIN_CLIENT: "web/0.17.0" }).TAXA_MIN_CLIENT).toEqual({
      web: "0.17.0"
    })
    expect(() => configFrom({ DATABASE_URL: "postgres://x", TAXA_MIN_CLIENT: "web/soon" })).toThrow()
  })
})

describe("configFrom's development login", () => {
  it("takes a person's name and a real time zone", () => {
    const config = configFrom({ DATABASE_URL: "postgres://x", TAXA_DEV_USER: "Matt", TAXA_TIME_ZONE: "Asia/Tokyo" })
    expect(config).toMatchObject({ TAXA_DEV_USER: "Matt", TAXA_TIME_ZONE: "Asia/Tokyo" })
    expect(() => configFrom({ DATABASE_URL: "postgres://x", TAXA_TIME_ZONE: "Mars/Olympus" })).toThrow()
  })
})
