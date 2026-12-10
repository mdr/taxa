// The alternative: the feed answer says which of the device's outstanding changes it includes, and one
// transaction saves the copy and removes them. No positions on replies. Otherwise as model2.mjs.
// Extended model of the draft's rules: one device (two tabs, one database), one record, one server.
// Beyond model.mjs: a request is sent and arrives in separate steps and outlives its tab; the server can refuse
// for a while and then accept; a change set aside can be tried again; a change can change nothing; the check
// of a feed answer and its save are separate steps; and tabs already open are checked, not only a fresh one.
// Usage: node model2.mjs '<json bounds and switches>'
import { createHash } from "node:crypto"
const cfg = {
  ops: 1,
  sets: 0,
  rm: 0,
  edit: 0,
  extset: 0,
  blk: 0,
  loss: 1,
  close: 0,
  tb: 0,
  retry: 0,
  pulls: 2,
  page: 99,
  max: 2.5e6,
  successWins: true,
  retryHidden: true,
  noopPos: true,
  ...JSON.parse(process.argv[2] ?? "{}")
}
const clone = (o) => JSON.parse(JSON.stringify(o))
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const T0 = { ver: 1, val: [], reg: 0 }
const freshTab = () => ({
  ph: "idle",
  ready: true,
  T: clone(T0),
  cursor: 0,
  wn: 0,
  q: [],
  cur: null,
  wait: null,
  infl: null,
  scratch: null,
  pulls: cfg.pulls
})
const init = {
  srv: { T: clone(T0), gone: false, blocked: false, log: 0, applied: {}, hist: [clone(T0)] },
  disk: { T: clone(T0), cursor: 0, wn: 0, rows: [] },
  tabs: [freshTab(), freshTab()],
  net: [],
  reqN: 0,
  b: {
    ops: cfg.ops,
    sets: cfg.sets,
    rm: cfg.rm,
    edit: cfg.edit,
    extset: cfg.extset,
    blk: cfg.blk * 2,
    loss: cfg.loss,
    close: cfg.close,
    tb: cfg.tb,
    retry: cfg.retry
  },
  made: [],
  order: false
}
const srvCur = (s) => (s.srv.gone ? null : s.srv.T)
const bySeq = (rows) => [...rows].sort((a, b) => a.seq - b.seq)
const open = (r) => !r.parked && !r.ans
const shown = (t) => {
  if (!t.ready || t.T == null) return null
  const out = { ver: t.T.ver, val: [...t.T.val], reg: t.T.reg }
  for (const r of bySeq(t.q)) {
    if (r.parked) continue
    if (r.kind === "a") out.val.push(r.id)
    else out.reg = 1
  }
  return out
}
const feedResp = (s, since, asked) => ({ ...feedPage(s, since), asked, conf: asked.filter((id) => s.srv.applied[id]) })
const feedPage = (s, since) => {
  const rows = s.srv.log - since
  if (rows <= 0) return { recs: [], cursor: s.srv.log, more: false }
  const take = Math.min(rows, cfg.page),
    more = rows > take
  return { recs: [s.srv.gone ? { gone: true } : clone(s.srv.T)], cursor: more ? since + take : s.srv.log, more }
}
const bump = (s, T) => {
  s.srv.T = T
  s.srv.log++
  s.srv.hist.push(clone(T))
}
const applyOp = (s, id) => {
  const a = s.srv.applied[id]
  if (a) return { ok: true, pos: a.pos }
  if (s.srv.gone || s.srv.blocked) return { ok: false }
  const mine = s.made.findIndex((m) => m.id === id),
    m = s.made[mine]
  if (!m.parked && s.made.some((o, i) => i > mine && !o.parked && s.srv.applied[o.id])) s.order = true
  const T = s.srv.T
  if (m.kind === "s" && T.reg === 1) {
    s.srv.applied[id] = { pos: cfg.noopPos ? s.srv.log : null }
    return { ok: true, pos: s.srv.applied[id].pos }
  }
  bump(s, m.kind === "a" ? { ...T, ver: T.ver + 1, val: T.val.concat(id) } : { ...T, ver: T.ver + 1, reg: 1 })
  s.srv.applied[id] = { pos: s.srv.log }
  return { ok: true, pos: s.srv.log }
}
const applyRecs = (held, recs) => {
  let T = held
  for (const r of recs) T = r.gone ? null : held == null || held.ver <= r.ver ? r : T
  return T
}
const reloadAll = (s, t) => {
  t.T = clone(s.disk.T)
  t.cursor = s.disk.cursor
  t.wn = s.disk.wn
  t.q = clone(s.disk.rows)
  t.ready = true
  t.scratch = null
}

const enabled = (s) => {
  const out = []
  s.tabs.forEach((t, i) => {
    if (t.dead) return
    if (t.ph === "idle") {
      if (t.pulls > 0) out.push([i, "pull"])
    } else if (t.ph === "reply" || t.ph === "feedR") {
      if (t.infl) out.push([i, "deliver"])
      if (s.b.loss > 0) out.push([i, "lose"])
    } else out.push([i, "step"])
    if (t.ready && shown(t) != null) {
      if (s.b.ops > 0) out.push([i, "make", "a"])
      if (s.b.sets > 0) out.push([i, "make", "s"])
    }
    if (s.b.tb > 0)
      for (const r of t.q) {
        const m = s.made.find((x) => x.id === r.id),
          d = s.disk.rows.find((x) => x.id === r.id)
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
    if (s.b.retry > 0 && t.ready) for (const d of s.disk.rows) if (d.parked) out.push([i, "retry", d.id])
    if (s.b.close > 0) out.push([i, "close"])
  })
  s.net.forEach((r) => out.push(["n", "arrive", r.n]))
  if (!s.srv.gone && s.b.rm > 0) out.push(["x", "rm"])
  if (!s.srv.gone && s.b.edit > 0) out.push(["x", "edit"])
  if (!s.srv.gone && s.b.extset > 0 && s.srv.T.reg === 0) out.push(["x", "extset"])
  if (s.b.blk > 0) out.push(["x", "blk"])
  return out
}
const perform = (s, [i, kind, arg]) => {
  const disk = s.disk
  if (i === "x") {
    if (kind === "rm") {
      s.srv.gone = true
      s.b.rm--
      s.srv.log++
      s.srv.hist.push(null)
    } else if (kind === "edit") {
      s.b.edit--
      bump(s, { ...s.srv.T, ver: s.srv.T.ver + 1, val: s.srv.T.val.concat("e") })
    } else if (kind === "extset") {
      s.b.extset--
      bump(s, { ...s.srv.T, ver: s.srv.T.ver + 1, reg: 1 })
    } else {
      s.b.blk--
      s.srv.blocked = !s.srv.blocked
    }
    return
  }
  if (i === "n") {
    const r = s.net.find((x) => x.n === arg)
    s.net = s.net.filter((x) => x.n !== arg)
    const reply = applyOp(s, r.id),
      t = s.tabs[r.tab]
    if (!t.dead && t.wait === r.n) t.infl = reply
    return
  }
  const t = s.tabs[i]
  if (kind === "pull") {
    t.pulls--
    t.ph = "load"
    return
  }
  if (kind === "make") {
    const id = arg + s.made.length,
      row = {
        id,
        kind: arg,
        seq: Math.max(0, ...disk.rows.map((r) => r.seq)) + 1,
        marked: false,
        ans: false,
        parked: false
      }
    t.q.push(clone(row))
    disk.rows.push(row)
    s.made.push({ id, kind: arg, tab: i, tb: false, parked: false })
    arg === "a" ? s.b.ops-- : s.b.sets--
    return
  }
  if (kind === "tb") {
    disk.rows = disk.rows.filter((r) => r.id !== arg)
    t.q = t.q.filter((r) => r.id !== arg)
    s.made.find((m) => m.id === arg).tb = true
    s.b.tb--
    return
  }
  if (kind === "retry") {
    const d = disk.rows.find((r) => r.id === arg)
    d.parked = false
    s.b.retry--
    const r = t.q.find((x) => x.id === arg)
    if (r) {
      r.parked = false
      r.retry = d.retry
    }
    return
  }
  if (kind === "close") {
    s.tabs[i] = { ...freshTab(), ready: false, T: null, wn: -1, pulls: t.pulls, ph: "load" }
    s.b.close--
    return
  }
  if (kind === "lose") {
    t.infl = null
    t.wait = null
    t.cur = null
    t.scratch = null
    t.ph = "idle"
    s.b.loss--
    return
  }
  if (kind === "step") {
    if (t.ph === "load") {
      if (disk.wn !== t.wn) reloadAll(s, t)
      else t.q = clone(disk.rows)
      t.ph = "send"
      return
    }
    if (t.ph === "send") {
      const r = bySeq(t.q).find(open)
      if (!r) {
        t.ph = "feed"
        return
      }
      const d = disk.rows.find((x) => x.id === r.id)
      if (!d || d.ans || d.parked || disk.rows.some((x) => x.seq < d.seq && open(x))) {
        t.ph = "load"
        return
      }
      d.marked = true
      r.marked = true
      t.cur = r.id
      t.ph = "post"
      return
    }
    if (t.ph === "post") {
      s.reqN++
      s.net.push({ id: t.cur, tab: i, n: s.reqN })
      t.wait = s.reqN
      t.ph = "reply"
      return
    }
    if (t.ph === "feed") {
      t.infl = feedResp(
        s,
        t.scratch ? t.scratch.cursor : t.cursor,
        t.q.map((r) => r.id)
      )
      t.ph = "feedR"
      return
    }
    if (t.ph === "save") {
      const sc = t.scratch
      t.scratch = null
      if (disk.cursor !== t.cursor || disk.wn !== t.wn) {
        reloadAll(s, t)
        t.ph = "send"
        return
      }
      if (cfg.guard !== false && disk.rows.some((r) => r.marked && !sc.asked.includes(r.id))) {
        t.ph = "load"
        return
      }
      const stale = disk.rows.some((r) => r.ans && sc.asked.includes(r.id) && !sc.conf.includes(r.id))
      if (
        sc.cursor === t.cursor &&
        eq(sc.T, t.T) &&
        !sc.conf.some((id) => disk.rows.some((r) => r.id === id)) &&
        !stale
      ) {
        t.q = clone(disk.rows)
        t.ph = "idle"
        return
      }
      disk.T = clone(sc.T)
      disk.cursor = sc.cursor
      disk.wn++
      disk.rows = disk.rows.filter((r) => !sc.conf.includes(r.id))
      for (const r of disk.rows) if (r.ans && sc.asked.includes(r.id)) r.ans = false
      reloadAll(s, t)
      t.ph = "idle"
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
    t.wait = null
    t.ph = "send"
    const d = disk.rows.find((x) => x.id === id),
      r = t.q.find((x) => x.id === id)
    if (!re.ok) {
      if (d?.ans) {
        if (r) r.ans = true
        return
      }
      if (d) {
        d.parked = true
        d.retry = false
        s.made.find((m) => m.id === id).parked = true
      }
      if (r) {
        r.parked = true
        r.retry = false
      }
      return
    }
    if (d) {
      d.ans = true
      d.parked = false
    }
    if (r) {
      r.ans = true
      r.parked = false
    }
    return
  }
  if (kind === "deliver" && t.ph === "feedR") {
    const re = t.infl
    t.infl = null
    const sc = t.scratch ?? { T: clone(t.T), cursor: t.cursor }
    sc.T = applyRecs(sc.T, re.recs)
    sc.cursor = re.cursor
    sc.asked = re.asked
    sc.conf = re.conf
    t.scratch = sc
    t.ph = re.more ? "feed" : "save"
    return
  }
  throw new Error("perform " + kind + " " + t.ph)
}
const runTab = (c, i) => {
  c.tabs[i].pulls = 1
  if (c.tabs[i].ph === "idle") perform(c, [i, "pull"])
  for (let n = 0; n < 300 && c.tabs[i].ph !== "idle"; n++) {
    while (c.net.length) perform(c, ["n", "arrive", c.net[0].n])
    const a = enabled(c).find(([j, k]) => j === i && (k === "step" || k === "deliver"))
    if (!a) break
    perform(c, a)
  }
  c.tabs[i].pulls = 0
}
const quiet = (s, fresh) => {
  const c = clone(s)
  for (const k of Object.keys(c.b)) c.b[k] = 0
  if (fresh) {
    c.tabs[1].dead = true
    c.tabs[0] = { ...freshTab(), ready: false, T: null, wn: -1, pulls: 0, ph: "load" }
  }
  while (c.net.length) perform(c, ["n", "arrive", c.net[0].n])
  for (let round = 0; round < 4; round++) for (let i = 0; i < 2; i++) if (!c.tabs[i].dead) runTab(c, i)
  return c
}
const checks = (s) => {
  const bad = []
  if (s.order) bad.push("ORDER: two changes neither of which was ever set aside reached the server out of order")
  if (!eq(s.disk.T, s.srv.hist[s.disk.cursor])) bad.push("SAVED COPY is not the server's state at its position")
  s.tabs.forEach((t, i) => {
    const sh = shown(t)
    if (!sh) return
    if (sh.val.some((v, k) => sh.val.indexOf(v) !== k)) bad.push("SHOWN TWICE in a tab")
    for (const m of s.made) {
      const r = t.q.find((x) => x.id === m.id)
      if (
        m.tab !== i ||
        m.tb ||
        (r && (r.parked || r.retry)) ||
        s.disk.rows.some((x) => x.id === m.id && (x.parked || x.retry))
      )
        continue
      if (m.kind === "a" ? !sh.val.includes(m.id) : sh.reg !== 1)
        bad.push(
          `OWN CHANGE MISSING from the tab that made it (${m.kind === "a" ? "an addition" : "a change that changed nothing"})`
        )
    }
  })
  const f = quiet(s, true)
  if (!eq(f.disk.T, srvCur(f))) bad.push("LASTING: after everything settles, the saved copy differs from the server")
  if (f.disk.rows.some((r) => !r.parked)) bad.push("LASTING: a change stays in the queue for ever")
  if (s.made.some((m) => !m.tb && !f.srv.applied[m.id] && !f.disk.rows.some((r) => r.id === m.id && r.parked)))
    bad.push("LASTING: a change was lost")
  const sf = shown(f.tabs[0])
  if (!eq(sf, srvCur(f))) bad.push("LASTING: a fresh tab shows something other than the server's state")
  const l = quiet(s, false)
  l.tabs.forEach((t) => {
    if (!t.dead && t.ready && !eq(shown(t), srvCur(l)))
      bad.push("OPEN TAB: a tab already open doesn't come to show the server's state when everything is sent and read")
  })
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
    ? {
        rm: "someone removes the task",
        edit: "someone edits the task",
        extset: "someone sets the same value",
        blk: s.srv.blocked ? "server accepts again" : "server starts refusing"
      }[kind]
    : i === "n"
      ? `request ${arg} arrives`
      : `tab ${"AB"[i]}: ${kind}${["step", "deliver", "lose"].includes(kind) ? " " + s.tabs[i].ph : ""}${arg ? " " + arg : ""}`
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
console.log(`bounds=${JSON.stringify(cfg)}`)
console.log(
  `states=${seen.size} transitions=${transitions} ${truncated ? "CUT OFF at max states: not exhaustive" : "exhaustive within bounds"}`
)
if (found.size === 0) console.log("no violations")
for (const [b, tr] of found) console.log(`\n* ${b}\n  shortest (${tr.length} steps): ${tr.join(" | ")}`)
