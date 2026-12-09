# PROHorse E v3.2 research — source-only development branch

Status: BLOCKED for production model replacement. This directory is not the entire legacy app or an installable release. It contains the four actual v3.2 source modules; the original app, raw CSV, crawl state, uploaded pickle, learned model weights and full local package are not published.

- `history_v32.py`: independent training on date-separated records, prior-day-only statistics, separate ordinal research heads. Run with `python history_v32.py horse_racing_past_data.csv horse_racing_crawl_state.json data/history_v32` on a PC with Python >=3.11, pandas, numpy, scikit-learn.
- `repair_kra_navigation.py`: replace the known JS-dependent KRA button with a native same-tab link; standalone `python repair_kra_navigation.py ~/infoapp` writes a backup.
- `history_v32_web.py`: read-only report/status routes, model/report hash verification.
- `update_v32.py`: additive installer intended for the complete local package containing V32_README.md and the generated model/report/verification JSON files; do not run this script directly from the incomplete source-only directory.

## Observed local research results (2026-12-09)

Raw records 150713, races 14109; eligible 12044, excluded 2065. Chronological train/validation/test: 8380/1868/1796. Test dates 2026-01-25–2026-12-06.

| Test metric | market baseline | market research ML |
|---|---:|---:|
| winner | 668/1796 | 663/1796 |
| top-five all three | 756/1796 | 757/1796 |
| exact order among six | 181/1796 | 256/1796 |

Odds observation time unknown; place odds and final trifecta payouts absent. These are retrospective results, not prospective performance. The legacy prediction engine is unchanged. No return/profit claim.

Local verification: previous-day cumulative shift passes exact same-day outcome perturbation on 1059 rows; local KRA HTTP 200 for three meet codes using fixture; 20 existing test scripts passed, 2 partial, 1 blocked by hard-coded path, 11 not run. Original and v3.1 additive installer tests preserved all original data files. Flask unavailable and device/live KRA integration not tested. No paid OpenAI API calls and no uploaded pickle deserialization.

Source-only branch; no deployment or release approval.
