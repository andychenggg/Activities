# ScoreHub Future Scenarios

## Product Direction

ScoreHub is the new English-first brand for this project. The old Chinese name, "算账工具 Pro", should be retired from primary product surfaces because it is too narrow for future game scoring and multi-person settlement scenarios.

Recommended Chinese subtitle:

> 活动算账、牌局记分、多人结算

This keeps the product promise short and broad:

- Activity accounting: shared expenses, advances, and AA settlement.
- Game scoring: card games, mahjong, board games, and sports sessions.
- Multi-person settlement: final balance, ranking, and who owes whom.

## Positioning

ScoreHub should be treated as a multi-scenario scoring and settlement platform, not a single accounting page.

Core concept:

> One session, multiple participants, structured records, automatic final settlement.

The current activity accounting feature should become the first template rather than the whole product.

## Navigation Model

Future UI should move from a single post-login page to a workspace with feature entries:

- Home dashboard: show available templates and recent sessions.
- Template entry: create a new activity, game, or scoring session.
- Session detail: record rounds, expenses, scores, adjustments, and notes.
- Settlement result: show totals, ranking, and payment suggestions.
- History: review past sessions and continue unfinished ones.

## Template Model

Each sub-feature can be represented as a template. A template defines:

- Required participants.
- Input fields per round or record.
- Scoring rules.
- Settlement rules.
- Ranking logic.
- Share/export behavior.

Suggested shared data abstractions:

- `templates`: activity accounting, mahjong, poker, sports, board game, custom score sheet.
- `sessions`: one activity, one game night, one trip, one tournament, one bill cycle.
- `participants`: users or temporary guests.
- `entries`: expenses, scores, payments, penalties, round records.
- `rounds`: optional grouping for game and sport scenarios.
- `settlements`: computed final result and payment suggestions.

## Priority Scenarios

### 1. Activity Accounting

Existing core feature. Keep it as the first production-grade template.

Use cases:

- Group meals.
- Party expenses.
- Travel expenses.
- Shared purchases.
- Event reimbursements.

Required capabilities:

- Multiple participants.
- Expense items.
- Payer and involved participants.
- Equal split and partial participation.
- Final who-pays-whom settlement.
- Public share page.

### 2. Dou Dizhu Scoring

Use cases:

- Three-player Dou Dizhu sessions.
- Multiple rounds in one session.
- Final ranking and balance.

Potential rules:

- Landlord vs farmers.
- Base score.
- Multipliers.
- Bombs.
- Spring / anti-spring.
- Optional manual adjustment.

### 3. Mahjong Scoring

Use cases:

- Friend-group mahjong sessions.
- Local rule variants.
- Round-by-round score recording.

Potential rules:

- Self-draw.
- Discard win.
- Dealer.
- Fan / tai / base point.
- Pao / responsibility payment.
- Horse / bonus rules.
- Manual correction.

### 4. Big Two / Cho Dai Di Scoring

Use cases:

- Four-player card sessions.
- Per-round remaining-card scoring.

Potential rules:

- Remaining card count.
- Double / triple thresholds.
- Special hand bonuses.
- Winner bonus.
- Manual adjustment.

### 5. Guan Dan Scoring

Use cases:

- Partner-based card sessions.
- Level progression and match records.

Potential rules:

- Team score.
- Level advancement.
- Tribute rules.
- Match ranking.

### 6. Texas Hold'em Cash Ledger

Use cases:

- Casual home games.
- Buy-in and cash-out tracking.

Potential rules:

- Initial buy-in.
- Rebuy / add-on.
- Cash-out.
- Net profit/loss.
- Host fee or shared cost.

### 7. Board Game Score Sheet

Use cases:

- Any board game with final scoring.
- Games with category-based scoring.

Potential rules:

- Custom score columns.
- Positive and negative scoring.
- Total and ranking.
- Reusable templates per game.

### 8. Sports Match Scoring

Use cases:

- Badminton.
- Ping pong.
- Billiards.
- Basketball 3v3.

Potential rules:

- Singles or teams.
- Sets and rounds.
- Win/loss records.
- Ranking by points, wins, or score difference.

### 9. Long-Term Shared Bills

Use cases:

- Rent.
- Utilities.
- Dormitory expenses.
- Family shared expenses.

Potential rules:

- Monthly cycle.
- Fixed members.
- Equal split or weighted split.
- Payment status tracking.

### 10. Custom Counter

Use cases:

- Penalty counts.
- Drinking game counts.
- Task completion counts.
- Any lightweight group counter.

Potential rules:

- Increment/decrement.
- Per-person totals.
- Optional value per count.
- Final ranking or settlement.

## Brand Notes

Primary name:

> ScoreHub

Chinese subtitle:

> 活动算账、牌局记分、多人结算

Tone:

- Practical.
- Fast.
- Trustworthy.
- Social but not childish.
- Suitable for both serious accounting and casual games.

Avoid:

- Over-emphasizing only money.
- Looking like a generic calculator.
- Looking like a gambling product.
- Using a visual identity that only represents one card game.

## Visual Identity Direction

The brand mark should communicate:

- A hub or center.
- Multiple participants.
- Scores or settlement.
- Cards and activity records without becoming casino-like.

Recommended visual ingredients:

- Circular hub symbol.
- Connected dots or score nodes.
- Subtle card/table/grid references.
- Strong wordmark: ScoreHub.
- Compact Chinese subtitle below the wordmark.

Recommended palette:

- Deep charcoal or near-black for trust.
- Electric cyan or bright blue for clarity and digital feel.
- Warm accent such as coral or amber for activity and settlement energy.

The logo should work as:

- App login brand.
- Header wordmark.
- Browser favicon source.
- Social preview image.
- Future app icon.

## Implementation Strategy

Short term:

- Rename product surfaces from "算账工具 Pro" to "ScoreHub".
- Add subtitle on login and home views.
- Introduce a post-login dashboard with "活动算账" as the first template.

Medium term:

- Add generic session/template tables before adding many game-specific tables.
- Implement one game scoring template first, preferably Dou Dizhu or Mahjong.
- Keep manual adjustment available for local rule differences.

Long term:

- Add template configuration so custom score sheets can be built without code changes.
- Support session sharing, export, and historical comparison.
- Consider guest participants independent from registered users.
