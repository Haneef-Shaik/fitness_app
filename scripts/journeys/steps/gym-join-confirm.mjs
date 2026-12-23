// G18.join: the gym side of an email member journey, done through the staff RPC while the member waits on the code screen (the staff screen
// itself has its own journey, G18O). Reads the open request the member just made and confirms it as the seeded owner.
import { randomUUID } from 'node:crypto';

export async function run({ state }) {
  const { h, sql, owner, gymId, userId } = state.prepared;
  const found = sql(
    `select id||\x27 \x27||match_code from private.gym_join_requests where user_id=\x27${userId}\x27 and status=\x27pending\x27`,
  );
  if (!found) return { problems: ['the member has no open join request on the server'] };
  const [requestId, matchCode] = found.split(' ');
  const out = await h.rpc(
    'gym_join_command_v1',
    {
      p_command: {
        id: randomUUID(),
        gymId,
        kind: 'join.confirm',
        payload: { requestId, matchCode },
      },
    },
    owner.token,
  );
  if (out.data?.status !== 'linked')
    return { problems: [`the gym could not confirm the request (${out.status})`] };
  return { confirmed: true };
}
