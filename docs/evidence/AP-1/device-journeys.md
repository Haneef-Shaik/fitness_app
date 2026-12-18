# AP-1 device journeys: what was run, and what was not

**Release builds.** `tools/build-journey-apk.sh` (Gradle release, cleartext traffic for the local replay only). Builds used: sha256
`b489d21a...` (commit 05c4bc0f-era, emulator, replay URL 10.0.2.2:61821), `90ddd525...` (emulator, HEAD 05c4bc0f) and `1ce5e8e7378cd9c6066133b8eec147a5d0b51dbfb5511c3316ffbe6d97035212`
(application id `com.fitlog.app.ap1journey`, replay through `adb reverse`, built for the owner's phone after the 18 Dec instruction).
**Backend.** The disposable replay `fitlog_ap1_replay` (ports 618xx), one synthetic `ap1-<8 hex>@example.invalid` member per run, seeded by `tools/server.mjs`.

## Run on an emulator (AVD fitlog-ap1, a copy of fitlog-sc6, port 5790), before the instruction to use the phone

Each line was a check against the replay's own rows, not only the screen. Observed on the emulator, release build:

- Programmes: rename (server version 3 to 4), copy ("... (copy)" appears as a second programme), archive with a confirmation dialog, the
  Archived section lists it, restore through the Restore dialog, delete asks first and nothing is deleted before the confirmation, delete of an
  unused programme removes it from the server and the list. **Delete of a programme a workout was started from was refused by the server and
  the programme stayed.**
- Plan days: archive (confirmation, then the day moves to "Archived days", is no longer offered to start; server `days[].archived` true),
  restore, copy ("Push day (copy)" after the original), delete with a confirmation naming the consequence; all matched on the server.
- Exercises: delete of an exercise used by a programme was refused; Archive instead archived it; "Show archived" lists it with "Archived";
  restore brought it back.
- Foods: the Archived chip lists the member's archived foods only.

**Finding from these runs, fixed.** On a long programme page the Manage button is below the fold, so the in-use refusal (a banner next to the
button) was off screen: a member who pressed Delete saw nothing change. The refusal is now a dialog (`InUseDialog`) with Archive instead.
The dialog change was built into APK `1ce5e8e7...`; its UI behaviour is covered by the manage jest tests, and it was **not** re-run on a device.

## Not completed: the phone

After the instruction to use the owner's OnePlus CPH2381 (Android 14, adb f24d6dbc) instead of an emulator, I stopped my emulator, built
`1ce5e8e7...` under its own application id, took the phone lock and started the same journeys. Another agent's journey ran on the same
phone at the same time (its app `com.fitlog.app.mb1o` took the foreground and its text was typed into my sign-in form), and `pm clear` is not
permitted on the phone, so my sign-in setup never reached Today. I made two mistakes on the lock (I removed a lock directory I believed was my
own) and stopped. The phone was restored (stay-awake off, night mode off, adb reverse removed, my app uninstalled).
Not done, so not claimed: the full journey set on the phone with this build, the both-theme captures on a device and the light-token check
(`tools/light-token-check.py` is adapted for the new screens but was never run). The two Done-when boxes of AP-1 are test boxes and do not depend on them.

**About the files here.** `journeys/*.png` and `captures/*/*.png` are screenshots from one of the emulator runs (the dark and light captures of the manage
sheets and dialogs); `journeys/run.log` is the log of that run, which was partly overlapped by a second run I had started by mistake, so its
FAIL lines (for example "the refusal offers Archive instead", the cause being the banner below the fold described above) are not clean results.
The clean results are the observations listed above and the jest and backend suites.
