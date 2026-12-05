export const CLIENT_HEADER = "X-Taxa-Client"

export enum ClientName {
  WEB = "web",
  CLI = "cli"
}

export interface ClientId {
  name: ClientName
  /** Such as "0.17.0". */
  version: string
  /** The commit, for the log and for telling builds of one version apart. */
  build?: string
}

const VERSION = /^(\d+)\.(\d+)\.(\d+)/

/** "web/0.17.0+abc1234": what a client sends to say what it is. */
export const clientHeader = ({ name, version, build }: ClientId): string =>
  `${name}/${version}${build ? `+${build}` : ""}`

const clientNamed = (name: string): ClientName | undefined =>
  Object.values(ClientName).find((known) => known.valueOf() === name)

/** Who sent it, or nothing if it's missing or not in this form: an unknown caller is let through. */
export const parseClient = (header: string | undefined): ClientId | undefined => {
  const match = /^([a-z]+)\/(\d+\.\d+\.\d+[^+\s]*)(?:\+(\S+))?$/.exec(header?.trim() ?? "")
  if (!match) return undefined
  const name = clientNamed(match[1] ?? "")
  const version = match[2]
  return name && version ? { name, version, build: match[3] } : undefined
}

const partsOf = (version: string): number[] => (VERSION.exec(version) ?? []).slice(1).map(Number)

/** Whether `version` is older than `minimum`, going by major, minor and patch. */
export const isOlder = (version: string, minimum: string): boolean => {
  const have = partsOf(version)
  const need = partsOf(minimum)
  for (let index = 0; index < need.length; index++) {
    const difference = (have[index] ?? 0) - (need[index] ?? 0)
    if (difference !== 0) return difference < 0
  }
  return false
}

export type ClientMinimums = Partial<Record<ClientName, string>>

/** "web/0.17.0, cli/0.16.0" as the server's setting writes them. */
export const parseMinimums = (text: string): ClientMinimums => {
  const minimums: ClientMinimums = {}
  for (const entry of text.split(",").filter((part) => part.trim() !== "")) {
    const [name, version, ...rest] = entry.trim().split("/")
    const known = clientNamed(name ?? "")
    if (!known || !version || rest.length > 0 || !/^\d+\.\d+\.\d+$/.test(version))
      throw new Error(`"${entry.trim()}" isn't a client and version such as web/0.17.0`)
    minimums[known] = version
  }
  return minimums
}

/** The oldest version that may call, if this client is older than that. */
export const requiredVersion = (client: ClientId | undefined, minimums: ClientMinimums): string | undefined => {
  const minimum = client && minimums[client.name]
  return client && minimum && isOlder(client.version, minimum) ? minimum : undefined
}
