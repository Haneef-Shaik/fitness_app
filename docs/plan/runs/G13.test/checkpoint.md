# G13.test checkpoint, attempt 2 (18 Dec 2026)

Done so far (attempt 2): merged main; per-state Jest tests in en and hi with literal text (`auth-code-states.test.tsx`); A-12 now says why it
opened for an unverified phone that logs in by password (`notice`); the journey tools take G13_SERIAL, G13_API_PORT, G13_MAIL_PORT, G13_PROJECT;
journeys J1/J3/J5 extended and J7/J8 (Hindi) added.
Next: rebuild the APK, run J1-J8 once on emulator 5690 below load 8 (a FAIL means rerun), run the backend chain on the replay including
`backend-ci lint`, the decision-log note, optional M6 and `--production` absolute path, handoff.
Never start two copies of journeys.sh. Replay dir /private/tmp/g13-r2/replay, outputs in /private/tmp/g13-r2.

## Attempt 3 (18 Dec 2026)
Fixes asked: (1) phone_provider_disabled journey en+hi on a disposable replay copy with `[auth.sms.twilio] enabled = false` (J9, journeys.sh switches replays itself);
(2) retake every capture: cap.sh refuses a screen whose UI dump shows a fixture number or code, typed numbers are blanked first, old PNGs deleted,
README says images are not scanned and how that is guaranteed; (3) one single journey pass below load 8; (4) M8 test.
Main merged (SC-2). Replay dir /private/tmp/g13-r3/replay, outputs /private/tmp/g13-r3.
