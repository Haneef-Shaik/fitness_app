# G19.cold attempt 1 verdict: PASS

Verifier: goal-verifier, 23 Dec 2026, branch plan/g19-cold at 789f42358d9fc061101c5abe7f83562d14918680. This file was written by the integrator from the verdict summary in its task.

Both Done-when boxes met, recomputed from the raw logs. Reference profile: p95 2415 ms (30 starts, peak host load 2.81). With a run-out access token: p95 3406 ms on the phone clock, only 94 ms inside the 3500 ms budget (the harness's screenshot clock read 4374 ms and is not the box's clock).

Changed after the verified commit, and covered by the integrator's gates rather than by the verifier: one rebase onto main 9fd6ef49 with no conflicts (789f4235 became be47b6f0), and one docs commit (49d7cd19: the disclosure the verifier asked for and the G23 card notes).
