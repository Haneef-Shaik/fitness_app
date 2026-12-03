# FitLog product flow demos

Three illustrated walkthroughs, each 24 seconds, portrait 720 × 1280 at 24 fps, with on-screen instructions and original instrumental backing. These demonstrate the specified product behavior using sample data; they are not recordings of a working application.

| Video | Demonstrates | Suggested use |
|---|---|---|
| `01-workout.mp4` | Choose a workout and planned occurrence, enter load/reps, log a set, rest, review and finish | Member introduction, training feature presentation |
| `02-food-ai.mp4` | Describe a meal, understand queued status, review candidates, correct portions, explicitly confirm and view diary | Explain how Pro food AI assists while the member controls saving |
| `03-gym-programme.mp4` | Review an offer, accept an owned copy, review prescriptions, explicitly select it as current | Gym/member onboarding, explain programme ownership and privacy |

`fitlog-flow-showcase.mp4` combines the three walkthroughs in that order (72 seconds).

All clips work without audio because instructions are visible. The AI queue stage is a passive status example; the displayed cancel action is not selected. Dates, estimates and performance values are illustrative. Deferred voice/review agents are not advertised.

Regenerate scenes with `../render_flow_demos.py`; it uses Pillow, a temporary imageio-ffmpeg installation and `../backing.wav`. Brand palette follows Momentum. `storyboard.jpg` shows representative scenes for review.
