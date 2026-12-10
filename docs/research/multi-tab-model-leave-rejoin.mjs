// The feed's membership rules, reduced: one domain D, one task T in it, one unrelated record U.
// Does any order of leave / purge / rejoin / unrelated edits / paged reads leave T on the device for good?
// Usage: node leave-rejoin.mjs [replace]   ("replace": joining replaces what the device holds for the domain)
const REPLACE = process.argv[2] === "replace"
const clone = (o) => JSON.parse(JSON.stringify(o))
const init = {
  member: true,
  exists: true,
  log: [],
  dev: { hasT: true, cursor: 0, pend: null },
  left: { leave: 1, join: 1, purge: 1, edit: 2 }
}
const page = (s, since, L) => {
  const vis = s.log.map((k, i) => ({ k, seq: i + 1 })).filter((r) => r.seq > since && (r.k !== "T" || s.member))
  const rows = vis.slice(0, L),
    more = rows.length === L
  const kinds = [...new Set(rows.map((r) => r.k))]
  return {
    cursor: more ? rows.at(-1).seq : s.log.length,
    more,
    recs: kinds.map((k) => (k === "M" ? { scope: s.member } : k === "T" ? { T: s.member && s.exists } : { U: 1 }))
  }
}
const next = (s) => {
  const out = []
  const ev = (name, f) => {
    const n = clone(s)
    n.left[name]--
    f(n)
    out.push([name, n])
  }
  if (s.left.leave && s.member)
    ev("leave", (n) => {
      n.member = false
      n.log.push("M")
    })
  if (s.left.join && !s.member)
    ev("join", (n) => {
      n.member = true
      n.log.push("M")
    })
  if (s.left.purge && s.exists)
    ev("purge", (n) => {
      n.exists = false
      n.log.push("T")
    })
  if (s.left.edit) ev("edit", (n) => n.log.push("U"))
  for (const L of [1, 2]) {
    const p = page(s, s.dev.cursor, L)
    if (p.cursor === s.dev.cursor && !p.recs.length) continue
    const n = clone(s)
    for (const r of p.recs) {
      if ("scope" in r) {
        if (!r.scope) n.dev.hasT = false
        else n.dev.pend = "join"
      }
      if ("T" in r) n.dev.hasT = r.T
    }
    n.dev.cursor = p.cursor
    out.push([`read page of ${L}`, n])
  }
  if (s.dev.pend) {
    const n = clone(s)
    n.dev.pend = null
    const has = n.member && n.exists
    n.dev.hasT = REPLACE ? has : n.dev.hasT || has
    out.push(["copy the domain", n])
  }
  return out
}
const settle = (s) => {
  let c = clone(s)
  for (let i = 0; i < 20; i++) {
    const r = next(c).find(([n]) => n.startsWith("read") || n === "copy the domain")
    if (!r) break
    c = r[1]
  }
  return c
}
const seen = new Map([[JSON.stringify(init), null]])
let q = [init],
  bad = null
while (q.length && !bad) {
  const nq = []
  for (const s of q)
    for (const [name, n] of next(s)) {
      const k = JSON.stringify(n)
      if (seen.has(k)) continue
      seen.set(k, [JSON.stringify(s), name])
      const c = settle(n)
      if (c.dev.hasT !== (c.member && c.exists)) {
        bad = k
        break
      }
      nq.push(n)
    }
  q = nq
}
console.log(`joining ${REPLACE ? "replaces" : "only adds"}: states=${seen.size}`)
if (!bad) console.log("no order leaves the device wrong once it has read to the end")
else {
  const tr = []
  for (let e = seen.get(bad); e; e = seen.get(e[0])) tr.unshift(e[1])
  console.log("device keeps a task the server no longer shows:", tr.join(" | "))
}
