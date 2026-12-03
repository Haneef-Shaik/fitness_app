# Figma archive — FitLog Momentum

Exported 1 December 2026, the day before the Figma subscription ended, so the repo no longer needs Figma to read the design.

Source: Figma file `wukPwvkAsdpqByti0HNdDs` ("FitLog — Momentum (expressive UI)"). The design spec is [docs/22](../22-UI-MOMENTUM.md).

## What is here

| Item | Where |
|---|---|
| 278 frame PNGs (native size, 412×915 Android, 402×874 iOS, wider for system sheets) | `png/<page>/<nodeId>__<slug>.png` |
| Index per page group (page, node id, name, file) | `index-A.tsv` (pages 00–05), `index-B.tsv` (06–08), `index-C.tsv` (09–10), `index-D.tsv` (11, 12, 15), `index-E.tsv` (13) |
| Colour (Dark, Light and the rejected Amber and Ember modes), shape, spacing and text-style tokens | `tokens.json` |

Frames per page: 00 Cover 3 · 01 System 22 · 02 Android member 16 · 03 Motion 5 · 04 iOS 4 · 05 Accent decision 12 · 06 Auth 21 · 07 Today & Train 18 · 08 Logger & history 21 · 09 Analytics, body & goals 20 · 10 Food 36 · 11 Settings & Pro 23 · 12 Gym member 15 · 13 Owner 46 · 15 System states 16.

To cite a frame (for example in `docs/evidence/<goal>/`), use the node id in the file name. The old links `figma.com/design/wukPwvkAsdpqByti0HNdDs?node-id=73-690` match `73-690__…png`.

## Not archived on purpose

- Frames named `RETIRED v2.0 …`, the retired trainer page 90 (T-01–T-05) and the "prototype copy" frames. They are not build requirements (PRD §19.2).
- The prototype wiring itself (388 links). Only the flow names are kept below; the screens each flow visits are the frames in order.
- The *Logbook* file and the Kinetic Performance work (docs/21, docs/15) are superseded, so they were not exported.
- Motion keyframes. Page 03 is archived as stills. The motion values the app uses are in `apps/mobile` (reduced-motion primitives) and in the "Motion tokens" frame `13-799`.
- Vector sources. Icons and shapes are already in `apps/mobile/assets/momentum/`.

## Prototype flows (names, by page)

- 02: Member · a training day; Gym · check in and the challenge; Food · snap a plate; Light mode · the four tabs
- 06: Sign up with email; Phone sign-in · join a gym; Log in · reset a password
- 07: Today · inbox and search; Train · programs and exercises; Quick actions (FAB menu); Customise Today
- 08: History; Recover an unfinished workout; v2.1 · Planned occurrence
- 09: Analytics; Body · weight; Body · measurements; Goals; Progress photos; v2.1 · Strength goal
- 10: Food · log a meal; Free plan · AI is locked; v2.1 · Food AI; Quota and consent; Correct and confirm
- 11: Profile and settings; Go Pro · start a trial; v2.1 · AI permission; Storage limit
- 12: Gym · card, dues and a freeze; Refer a friend; Gym operational permissions; v2.1 · Owned programme offer; Private streak / challenge
- 13: Owner · the front desk; Set up a gym; v2.1 · Programmes; Payment adjustments; Freeze and sold renewal
- 15: Offline and sync; v2.1 · Revoked staff handoff

## Gaps that stay open without Figma

The designs for these were never drawn in Figma. The OW-1 register ([docs/evidence/OW-1/figma-gaps.md](../evidence/OW-1/figma-gaps.md)) lists them: the O-23/O-24 states, the Hindi frames and the iOS frames, apart from page 04. Nothing can be drawn in Figma now. Build them from the PRD, `docs/22` and the Android ↔ iOS mapping frame (`04/12-316`).

Goals whose Done-when says "beside its Figma frame" can use the PNGs here.
