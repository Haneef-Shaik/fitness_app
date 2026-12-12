# G14.data checkpoint (attempt 1, branch plan/g14-data-food-sources)

Done so far
- Fast-forwarded the worktree to main (edd7d5e9) for SC-6's licences screen.
- Data pipeline modules under scripts/food/ with node tests: csv, values (null/0 and ml/g rules), usda rules and extract, off extract and
  records, scripted review rules, alias term list and generator.
- Real sources downloaded to the scratchpad (not committed): USDA FDC Survey 2024-10-31, SR Legacy 2018-04, Foundation 2026-10-29; Open Food Facts
  export (Last-Modified 2026-12-12, 1566842284 bytes).

Next
1. Run the OFF India extraction, review, count, write content/foods/*.json and evidence.
2. Migration 20261217090000: two source tables, alias table, search_catalogue_v1; lint clean; replay fitlog_g14_replay on 598xx.
3. Licences screen credit (catalogue.json food sources, seed-sources, test).
4. Review agents, gates, handoff.
