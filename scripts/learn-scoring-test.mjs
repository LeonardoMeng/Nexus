import * as m from '../apps/desktop/src/renderer/src/plugins/learn/scoring.ts'

const now = Date.parse('2026-12-02T00:00:00Z')
const day = 86400000
const iso = (d) => new Date(now - d * day).toISOString()
const checks = []
const chk = (name, ok, detail = '') => checks.push([name, ok, detail])

const fresh = { mastery: 0, lastReviewedAt: null, reviews: 0 }
const settled = { mastery: 1, lastReviewedAt: iso(0), reviews: 5 }
chk('新题优先于刚复习过的已掌握点', m.priority(fresh, now) > m.priority(settled, now),
  `${m.priority(fresh, now).toFixed(2)} vs ${m.priority(settled, now).toFixed(2)}`)

const p3 = { mastery: 0.5, lastReviewedAt: iso(3), reviews: 2 }
const p10 = { mastery: 0.5, lastReviewedAt: iso(10), reviews: 2 }
chk('越久没复习优先级越高', m.priority(p10, now) > m.priority(p3, now))

chk('满分一次到 0.3', Math.abs(m.updateMastery(0, 5) - 0.3) < 1e-9)
chk('零分一次降到 0.21', Math.abs(m.updateMastery(0.3, 0) - 0.21) < 1e-9)
chk('掌握度越高间隔越长', m.nextIntervalDays(1) > m.nextIntervalDays(0))
chk('间隔有上限', m.nextIntervalDays(1) <= m.WEIGHTS.maxIntervalDays)

const points = [fresh, p3, settled]
chk('默认选优先级最高的', m.pickNext(points, now, () => 0.99) === points[0])
chk('epsilon 允许非最优选题', m.pickNext(points, now, () => 0.05) !== null)

for (const [name, ok, detail] of checks) console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
console.log(checks.every(([, ok]) => ok) ? '\nall good' : '\nFAILED')
process.exit(checks.every(([, ok]) => ok) ? 0 : 1)
