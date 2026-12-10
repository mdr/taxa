// A small model of one device (two tabs sharing one database) syncing one record with a server,
// explored exhaustively within bounds. Rules: today (8929168) | fix (today + late-reply fix) | draft (fourth draft).
// Usage: node model.mjs <today|fix|draft> '<json bounds>'
import { createHash } from "node:crypto"
const [, , RULES = "today", cfgArg = "{}"] = process.argv
const cfg = {
  ops: 1,
  rm: 1,
  edit: 0,
  loss: 1,
  close: 0,
  tb: 0,
  pulls: 2,
  page: 99,
  max: 3e6,
  perPage: false,
  recheck: true,
  ...JSON.parse(cfgArg)
}
const DRAFT = RULES === "draft"
const FIX = RULES === "fix"
const clone = (o) => JSON.parse(JSON.stringify(o))
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const T0 = { ver: 1, val: [] }
const freshTab = () => ({
  ph: "idle",
  ready: true,
  T: clone(T0),
  cursor: 0,
  kept: 0,
  wn: 0,
  q: [],
  cur: null,
  infl: null,
  scratch: null,
  behind: false,
  pulls: cfg.pulls
})
const init = {
  srv: { T: clone(T0), gone: false, log: [], applied: {}, hist: [clone(T0)] },
  disk: { T: clone(T0), cursor: 0, wn: 0, rows: [] },
  tabs: [freshTab(), freshTab()],
  b: { ops: cfg.ops, rm: cfg.rm, edit: cfg.edit, loss: cfg.loss, close: cfg.close, tb: cfg.tb },
  made: [],
  clock: 1,
  order: false
}
const srvCur = (s) => (s.srv.gone ? null : s.srv.T)
const bySeq = (rows) => [...rows].sort((a, b) => a.seq - b.seq)
const sendable = (t) => bySeq(t.q).find((r) => !r.parked && (!DRAFT || r.pos == null))
const shown = (t) => {
  if (!t.ready || t.T == null) return null
  const ids = bySeq(t.q)
    .filter((r) => !r.parked && !(DRAFT && r.pos != null && r.pos <= t.cursor))
    .map((r) => r.id)
  return { ver: t.T.ver, val: t.T.val.concat(ids) }
}
const feedResp = (s, since) => {
  const rows = s.srv.log.length - since
  if (rows <= 0) return { recs: [], cursor: s.srv.log.length, more: false }
  const take = Math.min(rows, cfg.page)
  const more = rows > take
  return { recs: [s.srv.gone ? { gone: true } : clone(s.srv.T)], cursor: more ? since + take : s.srv.log.length, more }
}
const applyOp = (s, id) => {
  const a = s.srv.applied[id]
  if (a) return { ok: true, pos: a.pos, rec: { ver: a.ver, val: a.val } }
  if (s.srv.gone) return { ok: false }
  const mine = s.made.findIndex((m) => m.id === id)
  if (s.made.some((m, i) => i > mine && s.srv.applied[m.id])) s.order = true
  s.srv.T = { ver: s.srv.T.ver + 1, val: s.srv.T.val.concat(id) }
  s.srv.log.push(id)
  s.srv.applied[id] = { pos: s.srv.log.length, ver: s.srv.T.ver, val: s.srv.T.val }
  s.srv.hist.push(clone(s.srv.T))
  return { ok: true, pos: s.srv.log.length, rec: clone(s.srv.T) }
}
const put = (held, rec) => (held == null || held.ver <= rec.ver ? rec : held)
const applyRecs = (held, recs) => {
  let T = held
  for (const r of recs) T = r.gone ? null : put(T, r)
  return T
}

const enabled = (s) => {
  const out = []
  s.tabs.forEach((t, i) => {
    if (t.dead) return
    if (t.ph === "idle") {
      if (t.pulls > 0) out.push([i, "pull"])
    } else if (t.ph === "reply" || t.ph === "feedR") {
      out.push([i, "deliver"])
      if (s.b.loss > 0) out.push([i, "lose"])
    } else out.push([i, "step"])
    if (t.ready && s.b.ops > 0 && shown(t) != null) out.push([i, "make"])
    if (s.b.tb > 0)
      for (const r of t.q) {
        const m = s.made.find((x) => x.id === r.id)
        const d = s.disk.rows.find((x) => x.id === r.id)
        if (
          m.tab === i &&
          !r.parked &&
          t.cur !== r.id &&
          !t.q.some((x) => x.seq > r.seq) &&
          d &&
          !d.marked &&
          !s.disk.rows.some((x) => x.seq > d.seq)
        )
          out.push([i, "tb", r.id])
      }
    if (s.b.close > 0) out.push([i, "close"])
  })
  if (!s.srv.gone && s.b.rm > 0) out.push(["x", "rm"])
  if (!s.srv.gone && s.b.edit > 0) out.push(["x", "edit"])
  return out
}
const reloadAll = (s, t) => {
  t.T = clone(s.disk.T)
  t.cursor = t.kept = s.disk.cursor
  t.wn = s.disk.wn
  t.q = clone(s.disk.rows)
  t.ready = true
  t.behind = false
  t.scratch = null
}
const perform = (s, [i, kind, arg]) => {
  if (i === "x") {
    if (kind === "rm") {
      s.srv.gone = true
      s.b.rm--
      s.srv.log.push(null)
      s.srv.hist.push(null)
    } else {
      s.srv.T = { ver: s.srv.T.ver + 1, val: s.srv.T.val.concat("e") }
      s.b.edit--
      s.srv.log.push(null)
      s.srv.hist.push(clone(s.srv.T))
    }
    return
  }
  const t = s.tabs[i],
    disk = s.disk
  if (kind === "pull") {
    t.pulls--
    t.ph = DRAFT ? "load" : t.behind || !t.ready ? "loadCopy" : "load"
    return
  }
  if (kind === "make") {
    const id = "x" + s.made.length
    const seq = DRAFT ? Math.max(0, ...disk.rows.map((r) => r.seq)) + 1 : s.clock++
    const row = { id, seq, marked: false, pos: null, parked: false }
    t.q.push(clone(row))
    disk.rows.push(row)
    s.made.push({ id, tab: i, tb: false })
    s.b.ops--
    return
  }
  if (kind === "tb") {
    disk.rows = disk.rows.filter((r) => r.id !== arg)
    t.q = t.q.filter((r) => r.id !== arg)
    s.made.find((m) => m.id === arg).tb = true
    s.b.tb--
    return
  }
  if (kind === "close") {
    s.tabs[i] = { ...freshTab(), ready: false, T: null, wn: -1, pulls: t.pulls, ph: DRAFT ? "load" : "loadCopy" }
    s.b.close--
    return
  }
  if (kind === "lose") {
    t.infl = null
    t.cur = null
    t.scratch = null
    t.ph = "idle"
    s.b.loss--
    return
  }
  if (kind === "step") {
    if (t.ph === "loadCopy") {
      t.T = clone(disk.T)
      t.cursor = t.kept = disk.cursor
      t.behind = false
      t.ready = true
      t.ph = "load"
      return
    }
    if (t.ph === "load") {
      if (DRAFT) {
        if (disk.wn !== t.wn) reloadAll(s, t)
        else t.q = clone(disk.rows)
      } else t.q = clone(disk.rows)
      t.ph = "send"
      return
    }
    if (t.ph === "send") {
      const r = sendable(t)
      if (!r) {
        t.ph = "feed"
        return
      }
      const d = disk.rows.find((x) => x.id === r.id)
      if (!d) {
        if (DRAFT) t.ph = "load"
        else t.q = t.q.filter((x) => x.id !== r.id)
        return
      }
      if (DRAFT) {
        if (d.pos != null) {
          r.pos = d.pos
          return
        }
        if (d.parked) {
          r.parked = true
          return
        }
        if (disk.rows.some((x) => x.seq < d.seq && !x.parked && x.pos == null)) {
          t.ph = "load"
          return
        }
      }
      d.marked = true
      r.marked = true
      t.cur = r.id
      t.ph = "post"
      return
    }
    if (t.ph === "post") {
      t.infl = applyOp(s, t.cur)
      t.ph = "reply"
      return
    }
    if (t.ph === "feed") {
      t.infl = feedResp(s, t.scratch ? t.scratch.cursor : t.cursor)
      t.ph = "feedR"
      return
    }
    if (t.ph === "clean") {
      disk.rows = disk.rows.filter((r) => !(r.pos != null && r.pos <= disk.cursor))
      t.q = t.q.filter((r) => !(r.pos != null && r.pos <= t.cursor))
      t.ph = "idle"
      return
    }
    throw new Error("step " + t.ph)
  }
  if (kind === "deliver" && t.ph === "reply") {
    const re = t.infl,
      id = t.cur
    t.infl = null
    t.cur = null
    t.ph = "send"
    const d = disk.rows.find((x) => x.id === id),
      r = t.q.find((x) => x.id === id)
    if (!re.ok) {
      if (r) r.parked = true
      if (d) d.parked = true
      return
    }
    if (DRAFT) {
      if (r) r.pos = re.pos
      if (d) d.pos = re.pos
      return
    }
    if (!FIX || re.pos > t.cursor) t.T = put(t.T, re.rec)
    t.q = t.q.filter((x) => x.id !== id)
    if (!FIX || re.pos > disk.cursor) disk.T = put(disk.T, re.rec)
    disk.rows = disk.rows.filter((x) => x.id !== id)
    return
  }
  if (kind === "deliver" && t.ph === "feedR") {
    const re = t.infl
    t.infl = null
    if (DRAFT && !cfg.perPage) {
      const sc = t.scratch ?? { T: clone(t.T), cursor: t.cursor }
      sc.T = applyRecs(sc.T, re.recs)
      sc.cursor = re.cursor
      t.scratch = sc
      if (re.more) {
        t.ph = "feed"
        return
      }
      t.scratch = null
      if (cfg.recheck) {
        if (disk.wn !== t.wn) {
          reloadAll(s, t)
          t.ph = "send"
          return
        }
        if (disk.rows.some((r) => !r.parked && r.pos == null)) {
          t.ph = "load"
          return
        }
        t.q = clone(disk.rows)
      }
      if (sc.cursor === t.cursor && eq(sc.T, t.T)) {
        t.ph = "clean"
        return
      }
      if (disk.cursor === t.cursor && disk.wn === t.wn) {
        disk.T = clone(sc.T)
        disk.cursor = sc.cursor
        disk.wn++
        t.T = sc.T
        t.cursor = t.kept = sc.cursor
        t.wn = disk.wn
        t.ph = "clean"
      } else {
        reloadAll(s, t)
        t.ph = "send"
      }
      return
    }
    // today: each page shown and saved as it arrives
    const moved = re.cursor !== t.cursor
    t.T = applyRecs(t.T, re.recs)
    t.cursor = re.cursor
    if (re.recs.length || moved) {
      const ok = DRAFT ? disk.cursor === t.kept && disk.wn === t.wn : disk.cursor === t.kept
      if (ok) {
        disk.T = applyRecs(disk.T, re.recs)
        disk.cursor = re.cursor
        t.kept = re.cursor
        if (DRAFT) {
          disk.wn++
          t.wn = disk.wn
        }
      } else if (DRAFT) {
        reloadAll(s, t)
        t.ph = "send"
        return
      } else {
        t.behind = true
        t.ph = "loadCopy"
        return
      }
    }
    t.ph = re.more ? "feed" : DRAFT ? "clean" : "idle"
    return
  }
  throw new Error("perform " + kind + " " + t.ph)
}

const settle = (s) => {
  const c = clone(s)
  c.b = { ops: 0, rm: 0, edit: 0, loss: 0, close: 0, tb: 0 }
  c.tabs[1].dead = true
  c.tabs[0] = { ...freshTab(), ready: false, T: null, wn: -1, pulls: 0, ph: DRAFT ? "load" : "loadCopy" }
  for (let round = 0; round < 6; round++) {
    const before = JSON.stringify([c.disk, c.srv])
    for (let n = 0; n < 200 && c.tabs[0].ph !== "idle"; n++)
      perform(
        c,
        enabled(c).find(([i, k]) => i === 0 && (k === "step" || k === "deliver"))
      )
    if (round > 0 && before === JSON.stringify([c.disk, c.srv])) break
    c.tabs[0].pulls = 1
    perform(c, [0, "pull"])
  }
  return c
}
const dups = (val) => val.find((v, i) => val.indexOf(v) !== i)
const checks = (s) => {
  const bad = []
  if (s.order) bad.push("ORDER: the server applied this device's changes out of the order they were made")
  if (DRAFT && !eq(s.disk.T, s.srv.hist[s.disk.cursor]))
    bad.push("SAVED COPY is not the server's state at its position")
  s.tabs.forEach((t, i) => {
    const sh = shown(t)
    if (!sh) return
    const d = dups(sh.val)
    if (d) {
      const r = t.q.find((x) => x.id === d)
      bad.push(`SHOWN TWICE in a tab (${r?.pos != null ? "answered" : "unanswered"} change)`)
    }
    for (const m of s.made)
      if (m.tab === i && !m.tb && !sh.val.includes(m.id) && !t.q.some((r) => r.id === m.id && r.parked))
        bad.push("OWN CHANGE MISSING from the tab that made it")
  })
  const c = settle(s)
  if (!eq(c.disk.T, srvCur(c))) bad.push("LASTING: after everything settles, the saved copy differs from the server")
  if (c.disk.rows.some((r) => !r.parked)) bad.push("LASTING: a change stays in the queue for ever")
  if (s.made.some((m) => !m.tb && !c.srv.applied[m.id] && !c.disk.rows.some((r) => r.id === m.id && r.parked)))
    bad.push("LASTING: a change was lost (not applied, not set aside, not taken back)")
  if (!eq(shown(c.tabs[0]), srvCur(c)) && !c.disk.rows.some((r) => r.parked))
    bad.push("LASTING: a fresh tab shows something other than the server's state")
  return bad
}

const key = (s) => createHash("sha1").update(JSON.stringify(s)).digest("base64")
const seen = new Map([[key(init), null]])
let frontier = [init],
  transitions = 0,
  truncated = false
const found = new Map()
const trace = (k) => {
  const out = []
  for (let e = seen.get(k); e; e = seen.get(e[0])) out.unshift(e[1])
  return out
}
const name = ([i, kind, arg], s) =>
  i === "x"
    ? kind === "rm"
      ? "someone removes the task"
      : "someone edits the task"
    : `tab ${"AB"[i]}: ${kind}${kind === "step" || kind === "deliver" || kind === "lose" ? " " + s.tabs[i].ph : ""}${arg ? " " + arg : ""}`
for (const b of checks(init)) found.set(b, [])
while (frontier.length && !truncated) {
  const next = []
  for (const s of frontier) {
    const from = key(s)
    for (const a of enabled(s)) {
      const n = clone(s)
      perform(n, a)
      transitions++
      const k = key(n)
      if (seen.has(k)) continue
      seen.set(k, [from, name(a, s)])
      for (const b of checks(n)) if (!found.has(b)) found.set(b, trace(k))
      next.push(n)
      if (seen.size >= cfg.max) {
        truncated = true
        break
      }
    }
    if (truncated) break
  }
  frontier = next
}
console.log(`rules=${RULES} bounds=${JSON.stringify(cfg)}`)
console.log(
  `states=${seen.size} transitions=${transitions} ${truncated ? "TRUNCATED at max states: not exhaustive" : "exhaustive within bounds"}`
)
if (found.size === 0) console.log("no violations")
for (const [b, tr] of found) console.log(`\n* ${b}\n  shortest (${tr.length} steps): ${tr.join(" | ")}`)
