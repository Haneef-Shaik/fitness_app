// QA-3.rest: turn TalkBack off on f24d6dbc the way a TalkBack user does (the phone wrapper's restore uses this). Exit 0 when it is off.
import { driver, turnTalkBackOff } from '../../../../scripts/journeys/steps/talkback-restore.mjs';

process.exit(turnTalkBackOff(driver('f24d6dbc')) ? 0 : 1);
