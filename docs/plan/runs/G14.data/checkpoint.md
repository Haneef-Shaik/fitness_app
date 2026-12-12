# G14.data checkpoint (attempt 1, branch plan/g14-data-food-sources)

State: all three Done-when boxes implemented and proved; reviews done and fixed; handoff written.

Done
- Pipeline scripts/food/ (extractors, rules, review, alias terms, search mirror, seed generator, check) with 126 node tests.
- content/foods/ (USDA 401, Open Food Facts 498, aliases, fixtures), content/catalogue.json foodSources, evidence in docs/evidence/G14.data/.
- Migration 20261217090000_g14_food_sources.sql, guard SQL and REST suites, replay-g14 (fitlog_g14_replay, ports 598xx): passes on a fresh replay.
- Licences screen credit (K-10 screen) data-driven from catalogue.json, with tests.
- Reviews: code-reviewer, security-reviewer, tdd-guide run; fixes committed; open items listed in the handoff.

If resumed: run pnpm check, node scripts/backend/replay-g14.mjs verify, then re-read handoff.md.
