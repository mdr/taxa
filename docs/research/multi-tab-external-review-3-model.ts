import assert from "node:assert/strict"

// Each run starts with the device holding X in A. The person always belongs to A
// and may join or leave B. X may also move somewhere they never belong.
const Domain = { A: "A", B: "B", OUTSIDE: "OUTSIDE" } as const
type Domain = (typeof Domain)[keyof typeof Domain]

interface Move {
  type: "MOVE"
  from: Domain
  to: Domain
}

interface Membership {
  type: "MEMBERSHIP"
}

interface FeedState {
  server: Domain
  member: boolean
  log: (Move | Membership)[]
  staged?: Domain | undefined
  cursor: number
  fetchDomain: boolean
}

function visible(domain: Domain, member: boolean): boolean {
  return domain === Domain.A || (domain === Domain.B && member)
}

const initial: FeedState = {
  server: Domain.A,
  member: true,
  log: [],
  staged: Domain.A,
  cursor: 0,
  fetchDomain: false
}

let finalPages = 0
let emptyReads = 0
function exploreFeed(state: FeedState, trace: string[]): void {
  const { server, member, log, staged, cursor, fetchDomain } = state
  if (log.length < 4) {
    for (const to of Object.values(Domain)) {
      if (to === server) continue
      exploreFeed({ ...state, server: to, log: [...log, { type: "MOVE", from: server, to }] }, [
        ...trace,
        `move to ${to}`
      ])
    }
    exploreFeed({ ...state, member: !member, log: [...log, { type: "MEMBERSHIP" }] }, [
      ...trace,
      member ? "leave B" : "join B"
    ])
  }
  if (fetchDomain) {
    const replacement = member && server === Domain.B ? Domain.B : staged === Domain.B ? undefined : staged
    exploreFeed({ ...state, staged: replacement, fetchDomain: false }, [...trace, "replace B"])
    return
  }
  // A page size of one, like readFeed's exact-limit case. Read values and
  // membership at request time. The final short page can jump invisible rows.
  const index = log.findIndex(
    (row, i) => i >= cursor && (row.type === "MEMBERSHIP" || visible(row.from, member) || visible(row.to, member))
  )
  if (index === -1) {
    finalPages++
    if (log.length === 0) emptyReads++
    assert.equal(staged, visible(server, member) ? server : undefined, trace.join(" -> "))
    return
  }
  const row = log[index]
  const next = { ...state, cursor: index + 1 }
  if (row.type === "MOVE") next.staged = visible(server, member) ? server : undefined
  else if (member) next.fetchDomain = true
  else if (staged === Domain.B) next.staged = undefined
  exploreFeed(next, [...trace, `read row ${index + 1} (${row.type})`])
}
exploreFeed(initial, [])
assert.ok(emptyReads > 0)
console.log(`Membership and moves: ${finalPages} final-page snapshots agree with the staged copy.`)

// Two rows already queued in order. The session starts T, then a task update
// makes T wait. Each sender marks, commits on the server, and records success.
const Status = { OPEN: "OPEN", IN_PROGRESS: "IN_PROGRESS", WAITING: "WAITING" } as const
type Status = (typeof Status)[keyof typeof Status]

function exploreOrder(includeEffects: boolean): { total: number; reversed: number; witness?: string } {
  let total = 0
  let reversed = 0
  let witness: string | undefined
  const labels = [
    ["mark session", "apply session", "answer session"],
    ["mark task", "apply task", "answer task"]
  ]
  function visit(session: number, task: number, status: Status, trace: string[]): void {
    if (session === 3 && task === 3) {
      total++
      if (status !== Status.WAITING) {
        reversed++
        witness ??= trace.join(" -> ")
      }
      return
    }
    if (session < 3)
      visit(session + 1, task, session === 1 ? Status.IN_PROGRESS : status, [...trace, labels[0][session]])
    if (task < 3 && !(includeEffects && task === 0 && session < 3))
      visit(session, task + 1, task === 1 ? Status.WAITING : status, [...trace, labels[1][task]])
  }
  visit(0, 0, Status.OPEN, [])
  return { total, reversed, ...(witness && { witness }) }
}
const targets = exploreOrder(false)
const effects = exploreOrder(true)
assert.equal(targets.total, 20)
assert.equal(targets.reversed, 10)
assert.equal(effects.total, 1)
assert.equal(effects.reversed, 0)
console.log("Primary record and pending creates only:", targets)
console.log("Including session's effect on T:", effects)
