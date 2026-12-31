# NBA Live Shots

**Live site: [ctravasos.github.io/NBA-Live-Shots](https://ctravasos.github.io/NBA-Live-Shots/)**

Live NBA shooting, updated every few seconds during games. It is a static site: each visitor's browser reads
ESPN's public feed directly, so there is no server or build step.

## Tabs

- **Live**: each team's shooting %, 2s vs 3s made and 2s vs 3s attempted, plus points, for **all shots**, the **first shot** of each possession and **second chances**.
  Below that: who is on the floor, latest shots, key players, and whether both teams scored in each minute.
- **Players**: every player's shooting by game, half or quarter.
- **Firsts**: opening tip, first attempt / basket / 3 / dunk, and each player's firsts. Also for the 2nd half, Q2, Q3 and Q4.

Star (☆) a player to make them a key player. Stars are saved in the browser.

## Rules

- **First shot of possession**: the first field goal attempt after a team gets the ball. Shots after an offensive rebound
  don't count, unless the rebound was of a missed free throw and the team hadn't shot yet. Technical free throws don't end a possession.
- **Second chance**: shots that weren't the first of the possession. **Second chance points** are all points, free throws included, after an
  offensive rebound in the same possession. ESPN doesn't publish this number, so it's worked out from the play-by-play. Its automatic
  "team rebounds" between free throws don't count. The first shot row gets the rest of the points, technical free throws included.
- **Heaves**: a missed shot ESPN labels a heave counts for the team, not the player, as in the official box score.
- **After** (latest shots): the away-home score after the previous made field goal. Free throws don't move it.
- **Minutes**: 11:00 belongs to 11:59-11:00. Free throws count. "Yes" shows as soon as both teams score, "No" once the minute is over.
- **Opening tip winner**: the team with the next shot or turnover.

## Running it

```bash
python -m http.server 8010     # then open http://localhost:8010
npm test                       # rules
npm run check                  # today's games against ESPN's box scores (or: npm run check -- 20261225)
```

ESPN's feed is unofficial and can lag or change without notice. If updates stop, the top right turns red.
