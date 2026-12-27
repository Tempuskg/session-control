# Weekly metrics log

Running log for the success metrics in [marketing-plan.md §10](marketing-plan.md#10-success-metrics).
Every number comes from a public registry API or the Polar.sh dashboard. The extension has no
telemetry and never will just to fill this table.

## Weekly pull (about 10 minutes)

1. Read the paying-customer count off the Polar.sh dashboard.
2. Run the pull. It fetches Open VSX, VS Marketplace, and GitHub, works out the change since the
   last row, and appends the new row to the table below:

   ```sh
   node scripts/pull-metrics.cjs --pro <polar-customers> --append
   ```

   Leave out `--append` to print the row without writing it. Leave out `--pro` and that cell stays
   `?` for you to fill in. Add `--note "text"` for anything that explains a jump, such as a release
   or a post.
3. Commit `docs/metrics-log.md`.

## How to read the numbers

- Each cell is `cumulative (Δ since previous row)`. **Read the Δ.** The cumulative figure is only
  there so the next delta can be worked out.
- **Open VSX downloads include updates.** Every release pushes the count up for users who already
  have the extension, so this number overstates users. Do not quote it as an install count. A big
  delta in the week of a release is mostly existing users updating.
- **Marketplace installs** are the only unique-install figure either registry publishes.
  Marketplace downloads, like Open VSX downloads, include updates.
- **Pro customers** come from Polar.sh by hand. No API call, no telemetry.

## Log

| Date | Open VSX downloads | Marketplace installs | Marketplace downloads | GitHub stars | Open VSX reviews | Pro customers | Notes |
| :-- | --: | --: | --: | --: | --: | --: | :-- |
| 2026-09-08 | 5,334 (baseline) | 73 (baseline) | 567 (baseline) | 0 (baseline) | 0 (baseline) | 0 (baseline) | Baseline from marketing plan §1; v1.3.11 live |
| 2026-11-11 | 11,009 (+5,675) | 116 (+43) | 1,025 (+458) | 1 (+1) | 0 (+0) | 0 (+0) | Phase 4 review pull; Pro count 0 from Polar.sh (user-reported) |
| 2026-11-22 | 11,715 (+706) | 128 (+12) | 1,089 (+64) | 1 (+0) | 0 (+0) | 0 (+0) | Weekly pull; first row after landing-page Pro section update (output demo + Pro demo GIF, live 2026-11-14, session-control-pro a955206); Pro count 0 from Polar.sh (user-reported) |
| 2026-12-11 | 12,442 (+727) | 143 (+15) | 1,249 (+160) | 1 (+0) | 0 (+0) | 0 (+0) | Weekly pull; restarts consecutive weekly streak after gap since 2026-11-22; Pro count 0 from Polar.sh (user-reported) |
| 2026-12-20 | 12,561 (+119) | 153 (+10) | 1,389 (+140) | 1 (+0) | 0 (+0) | 0 (+0) | Weekly pull; 2nd row of streak restarted 2026-12-11 (due 2026-12-18, pulled 2026-12-20); Pro count 0 from Polar.sh (user-reported) |
| 2026-12-27 | 12,691 (+130) | 160 (+7) | 1,394 (+5) | 1 (+0) | 0 (+0) | 0 (+0) | Pre-launch, 1.18.0 live; Pro count 0 from Polar.sh (user-reported) |
