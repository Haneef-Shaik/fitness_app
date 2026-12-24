# Demo data and videos

Everything here runs on this machine against a disposable local database. Nothing is uploaded, and
the videos land in `artifacts/videos/`, which git ignores.

## Demo accounts

`seed.mjs` fills a disposable replay with fictional people: a member with ten weeks of training,
food and body weight, and a gym owner with 24 members, plans, payments and visits. It refuses a
`JOURNEY_PROJECT_ID` without `demo` in it. The passwords in it are for these throwaway accounts only.

1. Start a replay (see `scripts/journeys/stack.mjs`) with its own port block and project id:

   export JOURNEY_PORT_BLOCK=640 JOURNEY_PROJECT_ID=fitlog_demo_replay

2. `node scripts/demo/seed.mjs <replay dir> <result.json>`
3. Build the release app against it with `scripts/journeys/build-apk.mjs --gym-pilot`, install it on
   the emulator, `adb reverse tcp:64031 tcp:64021`, and sign in as one of the accounts in `seed.mjs`.

## Videos

    python3 scripts/demo/video/record.py member artifacts/videos/raw
    DEMO_GYM_ID=<gymId from result.json> python3 scripts/demo/video/record.py owner artifacts/videos/raw
    python3 scripts/demo/video/build.py

- `record.py` drives the emulator (1080 x 2400) and saves the raw takes. Sign in as the member or the
  owner first, to match the argument.
- `storyboards.py` holds the scenes and every caption. Claims must be true of the build on screen.
- `render.swift` draws the phone frame, captions and transitions; `music.py` synthesizes the backing
  track, so no video carries anyone else's music. The type is Google Sans Flex (OFL), as in the app.
- `build.py` writes a frame sheet for each video to `artifacts/videos/check/`. Look at it.
