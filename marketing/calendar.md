# Sunday posting calendar

Weeks are planned ahead, so the Sunday job picks up a beat rather than
inventing one at 9am. A generator choosing its own subject each week is how a
novel unsourceable claim gets made.

**The week's row is the brief.** Edit it before Sunday if the beat should
change — that is cheaper than rewriting the package after it renders.

Rotation: `number` → `where-it-went` → `plain-english` → `product`.
See [pillars.md](pillars.md) for what each one may and may not say.

| # | Posts | Generated | Pillar | Beat | Assets | Status |
|---|---|---|---|---|---|---|
| 1 | 2026-09-20 | Thu 09-17 | number | Latest NZ food price index move, reported straight | images `feed` | **generated** → `marketing/reels/2026-09-20-food-index/` |
| 2 | 2026-09-27 | Thu 09-24 | where-it-went | The subscription you forgot you had | **+ reel** | posted |
| 3 | 2026-10-04 | Thu 10-01 | plain-english | What "fixed vs variable cost" actually means | images `square` | posted |
| 4 | 2026-10-11 | Thu 10-08 | product | Receipt scan → categories, in one shot | **+ reel** | planned |
| 5 | 2026-10-18 | Thu 10-15 | number | Which grocery category moved most this quarter | images `feed` | planned |
| 6 | 2026-10-25 | Thu 10-22 | where-it-went | The month that looked fine until it was grouped | **+ reel** | posted |
| 7 | 2026-11-01 | Thu 10-29 | plain-english | What a "projection" is, and what it is not | images `square` | planned |
| 8 | 2026-11-08 | Thu 11-05 | product | Knowing what's coming before it lands | **+ reel** | planned |
| 9 | 2026-11-15 | Thu 11-12 | number | Food price index, one year on | images `feed` | planned |
| 10 | 2026-11-22 | Thu 11-19 | where-it-went | Small spends, grouped — the ones that hide | **+ reel** | planned |
| 11 | 2026-11-29 | Thu 11-26 | plain-english | Why "average monthly spend" misleads | images `square` | planned |
| 12 | 2026-12-06 | Thu 12-03 | product | December, seen early | **+ reel** | planned |
| 13 | 2026-12-27 | Sun 12-27 | product | Receipt scan → categories, in one shot | **+ reel** | planned |
| 14 | 2027-01-03 | Sun 01-03 | plain-english | What a recurring charge is, and what it is not | **+ reel** | planned |
| 15 | 2027-01-10 | Sun 01-10 | where-it-went | Small spends, grouped: the ones that hide | **+ reel** | planned |
| 16 | 2027-01-17 | Sun 01-17 | product | Rent, power and phone: the bills that repeat | **+ reel** | planned |
| 17 | 2027-01-24 | Sun 01-24 | plain-english | Why "average monthly spend" misleads | **+ reel** | planned |
| 18 | 2027-01-31 | Sun 01-31 | where-it-went | The month that looked fine until it was grouped | **+ reel** | planned |
| 19 | 2027-02-07 | Sun 02-07 | product | Knowing what's coming before it lands | **+ reel** | planned |
| 20 | 2027-02-14 | Sun 02-14 | plain-english | Why a yearly bill catches people out | **+ reel** | planned |

## What happens each week

One reel a week, from 27 Dec 2026. The `marketing` job in agent-shop drafts the
Sunday row at about 09:00 NZ and posts a card with the rendered reel in Slack.
Approve publishes it straight away. Steps and failures:
`docs/marketing-runbook.md` in agent-shop.

Status values: `planned` → `generated` → `approved` → `scheduled` → `posted`.
The job only reads this file; statuses are moved by hand.

## UTM per week

```
?utm_source=instagram&utm_medium=social&utm_campaign=w<NN>-<slug>
?utm_source=facebook&utm_medium=social&utm_campaign=w<NN>-<slug>
```

Campaign is the row number and beat slug, so a spike in `mintraiq.com/go`
traffic is attributable to one post rather than to "social".
