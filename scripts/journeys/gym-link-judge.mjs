// G18.app (AC07): the judgement of a gym-link journey from what the server holds afterwards. Pure, so its tests can feed it any server state.

/**
 * `want`: `expectLinked`, and `setupMayAdvance` (after a declined invite the member may carry on with setup, which saves the next step).
 * `read`: `userId` (the invitee), `memberLinkedTo` (the register row's linked user, or null), `claimedBy` (the invite's claimer, '' when
 * none), `profile` (`setup_step`, `onboarding_complete`). Returns the problems; none means the journey's end state is right.
 */
export function judgeLink({ expectLinked, setupMayAdvance = false }, read) {
  const problems = [];
  const { userId, memberLinkedTo, claimedBy, profile } = read;
  if (expectLinked) {
    if (memberLinkedTo !== userId) problems.push('the register row is not linked to the invitee');
    if (claimedBy !== userId) problems.push('the invite was not claimed by the invitee');
  } else {
    if (memberLinkedTo) problems.push('the register row was linked');
    if (claimedBy) problems.push('the invite was claimed');
  }
  if (!profile?.onboarding_complete) problems.push('the invitee lost the completed onboarding');
  // Joining a gym is not personal setup: the account keeps the setup step it had (a linked member skips it in the app, the server is not told).
  const allowed = setupMayAdvance ? ['units', 'experience'] : ['units'];
  if (profile && !allowed.includes(profile.setup_step))
    problems.push(`the personal setup step changed to ${profile.setup_step}`);
  return problems;
}
