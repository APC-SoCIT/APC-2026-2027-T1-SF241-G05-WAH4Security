# Design tokens used by WAHrden

Source: WAH Batch 2 UI Guidelines (Figma), Foundations draft v0, Nov 16 2026, lead Gelo (WAHgyu).
Implemented in `src/styles/tokens.css`. The guidelines say: copy tokens exactly, and ask Gelo before adding one.

## How these values were obtained (read this first)

The Figma file could not be opened through the connected Figma account (it was password-protected and the account had no
access), and `tokens.css` / `tokens.json` were not available. The values below were **sampled from screenshots of the
Figma file** and cross-checked against the contrast ratios the guidelines publish.

- **verified**: reproduces a published contrast ratio exactly.
- **sampled**: read from the screenshots only.
- **derived**: not visible in the screenshots; chosen by us to meet the stated rule.

**Action: replace `tokens.css` with the official file when it is shared, then re-check anything marked derived.**

## Colour (Standard)

| Token | Value | Status |
|---|---|---|
| text/primary | `#1a1523` | verified (17.87:1 on surface) |
| text/secondary | `#4b4458` | sampled (8.50:1 vs the published 8.41:1 on page) |
| action/primary | `#6d28d9` | verified (white on it 7.10:1) |
| border/default | `#6b6477` | verified (5.65:1 on surface) |
| status/success fg / bg | `#166534` / `#dcfce7` | verified (6.49:1) |
| status/warning fg / bg | `#92400e` / `#fef3c7` | verified (6.37:1) |
| status/danger fg / bg | `#b91c1c` / `#fee2e2` | verified (5.30:1) |
| status/info bg, border | `#dbeafe`, `#1d4ed8` | sampled |
| status/info fg | `#1e3a8a` | derived |
| bg/page, surface, subtle, tint | `#f5f5f5`, `#ffffff`, `#eeeaf5`, `#f5f3ff` | sampled |
| focus ring | `#1d4ed8`, 3px | sampled |
| action hover | `#5b21b6` | derived |
| sign-in "cream" brand panel | `#fbf3e4` | derived |

High contrast: action `#4c1d95` (verified, 10.95:1), borders `#1a1523`, text secondary = primary, tinted backgrounds become
white, status fills become white with darker text (the darker status text colours are derived).

## Type
Inter (Standard), Lexend (Easier to read), OpenDyslexic (Dyslexia-friendly). Text size modes scale the root: 100 / 125 / 150%.
Body 16/20/24px, caption 14/18/21px, control height 48/56/64px, icon 24/30/36px (all in rem). Heading, title and display
sizes (28 / 20 / 36px) are derived. Line height is fixed; only letter spacing changes per typeface.

**Fonts are not bundled.** Inter, Lexend and OpenDyslexic are referenced by name and fall back to system fonts. The guidelines
say the app loads them from its own files, so add them under `public/fonts/` and point the `@font-face` rules in
`src/styles/base.css` at them.

## Spacing, shape, density
4px-based scale (`--space-1` to `--space-7`) multiplied by density (Roomy 1, Compact 0.75). Radii 6 / 10 / 14px, borders 1.5 / 2px
and shadows are estimated from the screenshots (derived). Rows never go below 48px; Compact buttons are 40px.

## Icons
Lucide-style outline icons through `react-icons/lu`, named by meaning in `src/lib/icons.tsx` (one icon, one meaning).
**Proposed additions, not in the guideline icon page yet, need Gelo's OK:** modules (grid), approvals (clipboard check),
security (shield), hide password (eye off), refresh.

## Components built
Core: Button (5 styles, 2 sizes), IconButton, Chip (6 tones), Field, Input, Textarea, Select, Checkbox, Radio, Switch, FilterPill,
TabItem/Tabs, Subnav, Alert, Toast, Tooltip, Dialog (phone sheet, laptop modal, drawer), MenuItem/DropdownMenu, Avatar,
SectionCard, EmptyState, PageHeader, StatTile, ListRow, PortalCard, StepHeader, ReadOnlyField, ChartCard, SaveBar, NavItem,
SideNavItem, Sidebar, TopBar, BottomNav, SegmentedOption, FontChoiceCard, Display and comfort panel.
WAH4Security kit: AccessStatusBadge, ChangeRequestCard, SessionRow, AuditEventRow. WAH4PCE kit: TxnStatusBadge, TransactionCard.
Patterns: 1 module not enabled, 2 system and facility switching, 4 approval before sharing, 5 session timeout, 6 reason-required
actions, 7 sync status, 8 server error, 9 missing information (unverified emails), 10 out-of-date data.

## Open items from the guidelines (WAH4Security kit, provisional)
- Admin console dark theme: not built (the guidelines propose a Core dark mode; WAHrden to confirm).
- Forgotten password and email verification: a reset dialog exists (prototype only, nothing is sent).
- Whether Reject needs a written reason and who is told: built as "reason needed to reject", nobody is notified.
- Session timeout and End session steps: the screen exists; there is no idle timer yet.
- The official WAHrden brand mark: a placeholder shield is used in `BrandMark.tsx`.
