import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { G22_API_URL, G22_PROJECT_ID } from './replay-g22.mjs';
import { mutate } from './mutate-gym.mjs';
import { checkTitles } from './mutate-g20.mjs';
import { invokedDirectly, localDatabase, psqlFailure, REPO_ROOT } from './local-stack.mjs';

// Guard mutation checks for G22.api. Each check breaks one guard on the disposable G22 replay (never the shared stack), runs the suite that must
// notice, and puts the guard back. Every mutation MUST name the check that has to fail through `expect`: it is MISSED unless a failing check
// name contains that text, so an unrelated `not ok` can never pass for the guard. A function is compared byte for byte before and after; after
// each mutation a fingerprint of every G22 function (text and grants), trigger, constraint, index, table grant and registry row must equal the
// one taken before the first mutation, so a restore that drifted fails the run.
//   node scripts/backend/mutate-g22.mjs <replay directory> [mutation name ...]

const fn = (name, suite, expect, signature, from, to, why) => ({
  name,
  why,
  suite,
  expect,
  kind: 'function',
  signature,
  from,
  to,
});
const ddl = (name, suite, expect, apply, restore, why) => ({
  name,
  why,
  suite,
  expect,
  kind: 'ddl',
  apply,
  restore,
});

const COUNTED = 'private.challenge_counted_days(private.gym_challenges,uuid,timestamptz)';
const BOARD = 'private.challenge_board(private.gym_challenges,text,timestamptz)';
const ADULT = 'private.challenge_adult(uuid,uuid)';
const RANKED = 'private.challenge_ranked(jsonb)';
const ALIAS = 'private.challenge_alias_valid(text)';
const NAME = 'private.challenge_display_name(text,text)';
const CLOSED_AT = 'private.challenge_closed_at(timestamptz,date,text,timestamptz)';
const STANDINGS = 'private.challenge_standings(uuid,uuid,uuid,boolean,timestamptz)';
const LENGTH = 'private.streak_length(integer[],boolean[])';
const MONTH = 'private.streak_token_month(date)';
const VIEW = 'private.streak_view(uuid,uuid,timestamptz)';
const FREEZE = 'private.streak_freeze(uuid,uuid,date,timestamptz)';
const ADJUSTMENTS = 'private.visit_adjustments(uuid,uuid,date,date)';
const CODE_STATE = 'private.referral_code_state(uuid,text,timestamptz)';
const TARGET = 'private.referral_target_refusal(uuid,text,public.gym_members)';
const STAGE = 'private.referral_stage(uuid,uuid)';
const OWN = 'private.gym_own_member(uuid)';
const LIST_READ = 'private.gym_challenges_read(uuid)';
const BOARD_READ = 'private.gym_challenge_standings(uuid,uuid)';
const REFERRALS_READ = 'private.gym_referrals_read(uuid)';
const COMMAND = 'private.gym_challenge_command(jsonb)';
const MEMBER = 'private.gym_challenge_member(jsonb)';
const REFERRAL = 'private.gym_referral_command(jsonb)';
const CHANGED = 'private.gym_challenge_member_changed()';

const SETUP = 'challenge setup';
const RULES = 'challenge rules';
const ENROL = 'no staff command enrols a member';
const LISTED = 'AC25: only opted-in members are listed';
const TIE = 'AC25 tie rule';
const BEFORE = 'a visit before the opt-in earns nothing';
const DATES = 'only visits from the start date';
const OPT_OUT = 'AC25: opting out removes the standing';
const PRD = 'AC39 and AC25 with the PRD dates';
const CLOSING = 'closing: an early close';
const ENDED = 'a challenge past its end date';
const CHALLENGE_LIST = 'the challenge list';
const OFFBOARDED = 'an offboarded gym takes no new challenge';
const NAMES = 'the SQL board name and alias rules';
const ORDINARY = 'AC39: three eligible visits';
const TWO_DAYS = 'two eligible days are not a week';
const RECALC = 'AC39: a later expiry and a renewal';
const FREEZING = 'the streak freeze preserves one missed week';
const TOKEN = 'one streak token each calendar month';
const HIDDEN = 'turning the streak display off';
const PRIVATE_STREAK = 'the streak is private';
const CODES = 'a linked adult with a current membership';
const STAGES = 'lead, joined and linked';
const SELF = 'self-referral is refused';
const EARLIEST = 'the earliest valid code wins';
const EXPIRY = 'a code expires and is revoked';
const CORRECTION = 'owner-reviewed correction';
const REF_LIST = 'only owner and manager read the referral list';
const REF_OFFBOARDED = 'an offboarded gym takes no new code';
const MINOR = 'a minor never ranks';
const UNKNOWN_AGE = 'an unknown age never ranks';
const FROZEN = 'a visit frozen at occurrence never ranks';
const NO_TERM = 'a visit without an active membership never ranks';
const PINNED = 'every answer is pinned';
const FLAGS = 'cannot carry a consent, sharing or assignment flag';
const CLOSED_TABLES = 'the tables are closed to every signed-in role';
const REGISTRY = 'every new table is registered';
const UNLINK = 'unlinking removes the standing';
const HISTORY = 'the opt-in keeps its notice version';
const ANY_VISIT = 'a date counts when any of its visits is eligible';
const TOTALS = 'an opt-out before the close leaves the totals too';
const FOREIGN = "another gym's challenge is not found";
const ROW_GUARD = 'a referral row only ends, once';
const REF_REPLAY = 'a referral command is answered again';
const TARGETS = 'an archived row or an old member is not attributed';
const MEMBER_REPLAY = 'a member command is answered again';
const WAITED = 'a request that waited behind the gym lock';
const BAD_ZONE = "one account's unreadable time zone";

const MY_REFERRALS = 'private.gym_my_referrals(uuid)';
const PREVIOUS_ACTOR = 'previous.actor_id<>uid or ';

const HEALTH = 'perform private.assert_no_health_scope(body);';
const HEALTH_OUTER = "perform private.assert_no_health_scope(p_command-'payload');";
const OWNER_LINE =
  "if scope not in ('owner','manager') then raise exception 'The owner or a manager is required'";
const OWNER_OFF = "if false then raise exception 'The owner or a manager is required'";
const STAFF = "staff:=scope in ('owner','manager');";
const STAFF_DESK = "staff:=scope in ('owner','manager','front_desk');";

export const MUTATIONS = [
  // ---- challenges: what counts ----
  fn(
    'visit-before-opt-in-counts',
    'challenges',
    BEFORE,
    COUNTED,
    'and v.occurred_at>p_since',
    "and v.occurred_at>p_since-interval '100 years'",
    'a visit before the opt-in earns nothing',
  ),
  fn(
    'visit-after-close-counts',
    'challenges',
    CLOSING,
    COUNTED,
    'and (c.closed_at is null or v.occurred_at<c.closed_at)',
    '',
    'a visit after an early close earns nothing',
  ),
  fn(
    'end-date-included',
    'challenges',
    DATES,
    COUNTED,
    'v.local_date<c.ends_on',
    'v.local_date<=c.ends_on',
    'the end date is excluded',
  ),
  fn(
    'start-date-ignored',
    'challenges',
    DATES,
    COUNTED,
    'and v.local_date>=c.starts_on',
    '',
    'a day before the start does not count',
  ),
  fn(
    'ineligible-visit-counts',
    'privacy',
    FROZEN,
    COUNTED,
    ') and e.eligible',
    ')',
    'only participation-eligible visits rank',
  ),
  fn(
    'membership-less-visit-counts',
    'privacy',
    NO_TERM,
    COUNTED,
    ') and e.eligible',
    ')',
    'a visit without an active membership does not rank',
  ),
  fn(
    'later-eligibility-ignored',
    'challenges',
    PRD,
    COUNTED,
    'select max(z.version)',
    'select min(z.version)',
    'the latest eligibility version decides, so a backdated freeze recalculates',
  ),
  // ---- challenges: who is listed ----
  fn(
    'opt-out-row-stays-after-close',
    'challenges',
    CLOSING,
    BOARD,
    "max(d.occurred_at),l.kind='joined'",
    'max(d.occurred_at),true',
    'an opt-out removes the row of a closed challenge',
  ),
  fn(
    'closed-totals-follow-opt-out',
    'challenges',
    CLOSING,
    BOARD,
    'least(p_now,c.closed_at,(c.ends_on::timestamp at time zone p_tz))',
    'p_now',
    'the totals of a closed challenge are those at the close',
  ),
  fn(
    'unknown-age-ranks',
    'privacy',
    UNKNOWN_AGE,
    ADULT,
    "and m.age_status='adult'",
    '',
    'only an adult by the register ranks',
  ),
  fn(
    'minor-account-ranks',
    'privacy',
    MINOR,
    ADULT,
    'and (p.date_of_birth is null or',
    'and (true or',
    "a minor by the account's own date of birth never ranks",
  ),
  fn(
    'board-skips-adult-rule',
    'privacy',
    MINOR,
    BOARD,
    'and private.challenge_adult(c.gym_id,a.member_id)',
    '',
    'standings drop someone found to be a minor after opting in',
  ),
  // ---- the tie rule ----
  fn(
    'tie-later-time-first',
    'challenges',
    TIE,
    RANKED,
    "(e->>'reachedAt')::timestamptz asc nulls last",
    "(e->>'reachedAt')::timestamptz desc nulls last",
    'equal counts rank by who reached it first',
  ),
  fn(
    'tie-id-reversed',
    'challenges',
    TIE,
    RANKED,
    "e->>'id') as n",
    "e->>'id' desc) as n",
    'equal counts and times rank by the stable id',
  ),
  // ---- names ----
  fn(
    'alias-allows-digits',
    'challenges',
    NAMES,
    ALIAS,
    "\\u0963 ''-]{1,23}$",
    "\\u0963 0-9@.''-]{1,23}$",
    'an alias cannot carry a number or an address',
  ),
  fn(
    'first-name-unchecked',
    'challenges',
    NAMES,
    NAME,
    "if coalesce(parts[1],'') !~",
    "if coalesce(parts[1],'') = 'never' and coalesce(parts[1],'') !~",
    'a number, an address or a control character in a first name is never shown',
  ),
  fn(
    'initial-unchecked',
    'challenges',
    NAMES,
    NAME,
    'if initial !~',
    'if false and initial !~',
    'a digit or a mark is never shown as an initial',
  ),
  // ---- reading challenges ----
  fn(
    'front-desk-reads-standings',
    'challenges',
    LISTED,
    BOARD_READ,
    STAFF,
    STAFF_DESK,
    'the front desk does not read standings',
  ),
  fn(
    'front-desk-reads-list',
    'challenges',
    CHALLENGE_LIST,
    LIST_READ,
    STAFF,
    STAFF_DESK,
    'the front desk does not read the challenge list',
  ),
  fn(
    'rows-without-opt-in',
    'challenges',
    LISTED,
    STANDINGS,
    'if p_staff or mine is not null then',
    'if true then',
    'a member who has not opted in sees no rows',
  ),
  fn(
    'member-gets-ids-and-times',
    'privacy',
    PINNED,
    STANDINGS,
    'case when p_staff then jsonb_build_object',
    'case when true then jsonb_build_object',
    'a member never gets another member id or visit time',
  ),
  // ---- staff commands ----
  fn(
    'front-desk-creates-challenge',
    'challenges',
    SETUP,
    COMMAND,
    OWNER_LINE,
    OWNER_OFF,
    'only the owner or a manager sets up a challenge',
  ),
  fn(
    'sixth-open-challenge',
    'challenges',
    RULES,
    COMMAND,
    '>=5 then raise',
    '>=500 then raise',
    'at most five open challenges',
  ),
  fn(
    'unknown-challenge-field',
    'challenges',
    RULES,
    COMMAND,
    "if body-'challengeId'-'title'-'startsOn'-'endsOn'-'target'<>'{}'::jsonb then",
    'if false then',
    'no points, members or free text can be sent',
  ),
  fn(
    'staff-typed-title',
    'challenges',
    RULES,
    COMMAND,
    "if ttl not in ('monthly','consistency','new_year','summer','monsoon','festive','winter','anniversary') then",
    'if false then',
    'a title is one of the fixed codes',
  ),
  fn(
    'challenge-too-long',
    'challenges',
    RULES,
    COMMAND,
    'length_days>92',
    'length_days>920',
    'a challenge runs at most 92 days',
  ),
  fn(
    'command-id-reuse-accepted',
    'challenges',
    SETUP,
    COMMAND,
    'or previous.input_hash<>fp',
    '',
    'a command id is bound to its payload',
  ),
  fn(
    'offboarded-takes-challenges',
    'challenges',
    OFFBOARDED,
    COMMAND,
    'if g.offboarded_at is not null then',
    'if false then',
    'an offboarded gym is read-only',
  ),
  fn(
    'close-twice',
    'challenges',
    CLOSING,
    COMMAND,
    "if c.closed_at is not null or private.challenge_closed_at(c.closed_at,c.ends_on,g.timezone,now()) is not null then raise exception 'This challenge is already closed'",
    "if false then raise exception 'This challenge is already closed'",
    'a closed challenge is not closed again',
  ),
  fn(
    'end-date-does-not-close',
    'challenges',
    ENDED,
    CLOSED_AT,
    'when least(p_closed,(p_ends::timestamp at time zone p_tz))<=p_now then least(p_closed,(p_ends::timestamp at time zone p_tz))',
    'when p_closed<=p_now then p_closed',
    'a challenge past its end date is closed',
  ),
  ddl(
    'challenge-dates-editable',
    'challenges',
    ENDED,
    'alter table private.gym_challenges disable trigger gym_challenges_guard',
    'alter table private.gym_challenges enable trigger gym_challenges_guard',
    'dates and target never change',
  ),
  fn(
    'health-flag-on-challenge',
    'privacy',
    FLAGS,
    COMMAND,
    HEALTH,
    'null;',
    'a consent or sharing flag in a challenge payload is refused',
  ),
  fn(
    'health-flag-beside-challenge',
    'privacy',
    FLAGS,
    COMMAND,
    HEALTH_OUTER,
    'null;',
    'a flag beside the payload is refused',
  ),
  fn(
    'health-flag-on-member',
    'privacy',
    FLAGS,
    MEMBER,
    HEALTH,
    'null;',
    'a flag in a member command is refused',
  ),
  fn(
    'health-flag-beside-member',
    'privacy',
    FLAGS,
    MEMBER,
    HEALTH_OUTER,
    'null;',
    'a flag beside a member command is refused',
  ),
  fn(
    'health-flag-on-referral',
    'privacy',
    FLAGS,
    REFERRAL,
    HEALTH,
    'null;',
    'a flag in a referral payload is refused',
  ),
  fn(
    'health-flag-beside-referral',
    'privacy',
    FLAGS,
    REFERRAL,
    HEALTH_OUTER,
    'null;',
    'a flag beside a referral command is refused',
  ),
  // ---- member commands: challenges ----
  fn(
    'minor-joins',
    'privacy',
    MINOR,
    MEMBER,
    "if not private.challenge_adult(gid,mid) then raise exception 'Challenges are for adults'",
    "if false then raise exception 'Challenges are for adults'",
    'a minor cannot opt in',
  ),
  fn(
    'archived-joins',
    'challenges',
    ENROL,
    MEMBER,
    "if m.archived then raise exception 'This register entry is archived'",
    "if false then raise exception 'This register entry is archived'",
    'an archived register entry cannot opt in',
  ),
  fn(
    'join-after-close',
    'challenges',
    CLOSING,
    MEMBER,
    "if c.closed_at is not null or private.challenge_closed_at(c.closed_at,c.ends_on,g.timezone,now()) is not null then raise exception 'This challenge is closed'",
    "if false then raise exception 'This challenge is closed'",
    'nobody joins a closed challenge',
  ),
  fn(
    'double-join',
    'challenges',
    ENROL,
    MEMBER,
    "if last_kind='joined' then raise",
    'if false then raise',
    'a second join does not restart the opt-in',
  ),
  fn(
    'leave-without-join',
    'challenges',
    OPT_OUT,
    MEMBER,
    "if last_kind is distinct from 'joined' then raise",
    'if false then raise',
    'only an opted-in member leaves',
  ),
  fn(
    'alias-not-checked',
    'challenges',
    CHALLENGE_LIST,
    MEMBER,
    'if not private.challenge_alias_valid(nickname) then',
    'if false then',
    'an unsafe alias is refused with its own reason',
  ),
  fn(
    'opt-out-keeps-alias',
    'privacy',
    HISTORY,
    MEMBER,
    'delete from private.gym_challenge_aliases where challenge_id=c.id and member_id=mid;',
    'null;',
    'opting out removes the chosen alias',
  ),
  fn(
    'offboarded-takes-opt-ins',
    'challenges',
    OFFBOARDED,
    MEMBER,
    "kind in ('challenge.join','streak.freeze','referral.code')",
    "kind in ('streak.freeze','referral.code')",
    'an offboarded gym takes no opt-in',
  ),
  fn(
    'offboarded-takes-freezes',
    'challenges',
    OFFBOARDED,
    MEMBER,
    "kind in ('challenge.join','streak.freeze','referral.code')",
    "kind in ('challenge.join','referral.code')",
    'an offboarded gym takes no streak freeze',
  ),
  fn(
    'offboarded-issues-codes',
    'referrals',
    REF_OFFBOARDED,
    MEMBER,
    "kind in ('challenge.join','streak.freeze','referral.code')",
    "kind in ('challenge.join','streak.freeze')",
    'an offboarded gym issues no referral code',
  ),
  ddl(
    'opt-in-history-editable',
    'privacy',
    HISTORY,
    'alter table private.gym_challenge_events disable trigger gym_challenge_events_append_only',
    'alter table private.gym_challenge_events enable trigger gym_challenge_events_append_only',
    'the opt-in history is append-only',
  ),
  // ---- streaks ----
  fn(
    'two-days-make-a-week',
    'streaks',
    TWO_DAYS,
    VIEW,
    "when days[n]>=3 then 'met'",
    "when days[n]>=2 then 'met'",
    'a week needs three eligible days',
  ),
  fn(
    'streak-counts-two-days',
    'streaks',
    TWO_DAYS,
    LENGTH,
    'p_days[i]>=3',
    'p_days[i]>=2',
    'the streak length needs three eligible days',
  ),
  fn(
    'frozen-week-ends-run',
    'streaks',
    FREEZING,
    LENGTH,
    'elsif not coalesce(p_frozen[i],false) then exit;',
    'else exit;',
    'a frozen week keeps the run',
  ),
  fn(
    'frozen-week-adds-credit',
    'streaks',
    FREEZING,
    LENGTH,
    'if p_days[i]>=3 then',
    'if p_days[i]>=3 or p_frozen[i] then',
    'a freeze adds no credit',
  ),
  fn(
    'token-month-from-monday',
    'streaks',
    TOKEN,
    MONTH,
    '(p_week+6)::timestamp',
    'p_week::timestamp',
    'the month is decided by the date the week closes',
  ),
  fn(
    'freeze-open-week',
    'streaks',
    FREEZING,
    FREEZE,
    'if p_week>=cur then',
    'if p_week>cur then',
    'the running week cannot be frozen',
  ),
  fn(
    'freeze-old-week',
    'streaks',
    FREEZING,
    FREEZE,
    'if p_week<cur-7 then',
    'if p_week<cur-700 then',
    'only the week that just closed can be frozen',
  ),
  fn(
    'freeze-met-week',
    'streaks',
    FREEZING,
    FREEZE,
    'p_week,p_week+6)>=3 then',
    'p_week,p_week+6)>=8 then',
    'a met week takes no token',
  ),
  fn(
    'token-used-not-checked',
    'streaks',
    TOKEN,
    FREEZE,
    'if exists(select 1 from private.gym_streak_tokens t where t.gym_id=p_gym and t.member_id=p_member and t.token_month=private.streak_token_month(p_week)) then',
    'if false then',
    'a used month is refused with its own reason',
  ),
  ddl(
    'two-tokens-a-month',
    'streaks',
    TOKEN,
    'alter table private.gym_streak_tokens drop constraint gym_streak_tokens_month',
    'alter table private.gym_streak_tokens add constraint gym_streak_tokens_month unique(gym_id,member_id,token_month)',
    'the database itself holds one token a month',
  ),
  fn(
    'hidden-streak-shown',
    'streaks',
    HIDDEN,
    VIEW,
    's.hidden) then',
    's.hidden and false) then',
    'a hidden streak shows no numbers',
  ),
  fn(
    'streak-adjustments-dropped',
    'streaks',
    RECALC,
    ADJUSTMENTS,
    'and exists(select 1 from private.gym_visit_eligibility f where f.visit_id=v.id and f.eligible)',
    'and false',
    'a recalculation is shown with its reason',
  ),
  fn(
    'streak-of-another-member',
    'streaks',
    PRIVATE_STREAK,
    OWN,
    'and m.linked_user_id=auth.uid()',
    '',
    'only the member reads their own streak',
  ),
  // ---- referral codes ----
  fn(
    'minor-gets-code',
    'referrals',
    CODES,
    MEMBER,
    "if not private.challenge_adult(gid,mid) then raise exception 'Referrals are for adults'",
    "if false then raise exception 'Referrals are for adults'",
    'only an adult gets a code',
  ),
  fn(
    'code-without-membership',
    'referrals',
    CODES,
    MEMBER,
    'if not private.gym_has_term(gid,mid,today) then',
    'if false then',
    'a code needs a current membership',
  ),
  fn(
    'revoked-code-works',
    'referrals',
    EXPIRY,
    CODE_STATE,
    "if c.revoked_at<=p_at then return 'revoked'; end if;",
    '',
    'a revoked code is refused',
  ),
  fn(
    'lapsed-code-works',
    'referrals',
    EXPIRY,
    CODE_STATE,
    'if not private.gym_has_term(p_gym,c.member_id,(p_at at time zone tz)::date) or',
    'if',
    'a code expires with the membership',
  ),
  fn(
    'minor-code-works',
    'referrals',
    EXPIRY,
    CODE_STATE,
    'or not private.challenge_adult(p_gym,c.member_id)',
    '',
    "a minor's code is refused",
  ),
  fn(
    'later-code-accepted',
    'referrals',
    CORRECTION,
    CODE_STATE,
    'or c.created_at>p_at',
    '',
    'a code that did not exist then cannot have been given',
  ),
  fn(
    'reassign-judged-now',
    'referrals',
    CORRECTION,
    REFERRAL,
    'state:=private.referral_code_state(gid,code_text,r.recorded_at);',
    'state:=private.referral_code_state(gid,code_text,now());',
    'a reassignment is judged at the time of the original attribution',
  ),
  // ---- attribution ----
  fn(
    'self-referral-by-row',
    'referrals',
    SELF,
    TARGET,
    'if p_target.id=me.id',
    'if false',
    'nobody refers their own register row',
  ),
  fn(
    'self-referral-by-phone',
    'referrals',
    SELF,
    TARGET,
    'or (p_target.phone is not null and',
    'or (false and',
    'nobody refers their own number',
  ),
  fn(
    'self-referral-by-email',
    'referrals',
    SELF,
    TARGET,
    'or (p_target.email is not null and',
    'or (false and',
    'nobody refers their own address',
  ),
  fn(
    'existing-member-attributed',
    'referrals',
    EARLIEST,
    TARGET,
    "then return 'already_member'; end if;",
    'then null; end if;',
    'somebody who was already a member is not a referral',
  ),
  fn(
    'second-attribution-accepted',
    'referrals',
    EARLIEST,
    REFERRAL,
    'if exists(select 1 from private.gym_referrals x where x.gym_id=gid and x.member_id=target.id and x.voided_at is null) then',
    'if false then',
    'the earliest valid code wins, with its own refusal',
  ),
  ddl(
    'two-live-attributions',
    'referrals',
    EARLIEST,
    'drop index private.gym_referrals_one_live',
    'create unique index gym_referrals_one_live on private.gym_referrals(gym_id,member_id) where voided_at is null',
    'the database itself holds one live attribution per person',
  ),
  fn(
    'front-desk-corrects',
    'referrals',
    CORRECTION,
    REFERRAL,
    "if kind='referral.correct' and scope not in",
    'if false and scope not in',
    'only the owner or a manager corrects a referral',
  ),
  fn(
    'free-text-correction-reason',
    'referrals',
    CORRECTION,
    REFERRAL,
    "or why not in ('wrong_code','duplicate','self_referral','not_authorised','entered_in_error')",
    '',
    'a correction reason is one of the fixed codes',
  ),
  fn(
    'offboarded-takes-referrals',
    'referrals',
    REF_OFFBOARDED,
    REFERRAL,
    'if g.offboarded_at is not null then',
    'if false then',
    'an offboarded gym records no referral',
  ),
  fn(
    'front-desk-reads-referrals',
    'referrals',
    REF_LIST,
    REFERRALS_READ,
    "if scope not in ('owner','manager') then",
    'if false then',
    'only the owner or a manager reads attributions',
  ),
  fn(
    'stage-never-linked',
    'referrals',
    STAGES,
    STAGE,
    "when m.linked_user_id is not null then 'linked'",
    "when false then 'linked'",
    'a linked person shows as linked',
  ),
  ddl(
    'corrections-editable',
    'referrals',
    CORRECTION,
    'alter table private.gym_referral_corrections disable trigger gym_referral_corrections_append_only',
    'alter table private.gym_referral_corrections enable trigger gym_referral_corrections_append_only',
    'corrections are append-only',
  ),
  fn(
    'streak-reads-counting-visit-only',
    'streaks',
    ANY_VISIT,
    VIEW,
    'private.participation_days(p_gym,p_member,cur-7*n,cur-7*n+6)',
    'private.gym_eligible_days(p_gym,p_member,cur-7*n,cur-7*n+6)',
    'a date is eligible when any of its visits is',
  ),
  ddl(
    'two-live-codes',
    'referrals',
    ROW_GUARD,
    'drop index private.gym_referral_codes_one_live',
    'create unique index gym_referral_codes_one_live on private.gym_referral_codes(gym_id,member_id) where revoked_at is null',
    'the database itself holds one live code per member',
  ),
  // ---- totals, another gym, replays and the races of an unlink ----
  fn(
    'left-member-stays-in-totals',
    'challenges',
    TOTALS,
    BOARD,
    "where a.kind='joined' and",
    'where',
    'somebody who opted out before the close is not in the totals',
  ),
  fn(
    'account-timezone-decides-age',
    'privacy',
    BAD_ZONE,
    ADULT,
    'at time zone g.timezone)::date-interval',
    "at time zone coalesce(p.timezone,'Asia/Kolkata'))::date-interval",
    "one account's time zone must not decide another person's read",
  ),
  fn(
    'close-another-gyms-challenge',
    'challenges',
    FOREIGN,
    COMMAND,
    'where x.id=cid and x.gym_id=gid for update',
    'where x.id=cid for update',
    'a challenge is closed only in its own gym',
  ),
  fn(
    'join-another-gyms-challenge',
    'challenges',
    FOREIGN,
    MEMBER,
    "x.id=(body->>'challengeId')::uuid and x.gym_id=gid;",
    "x.id=(body->>'challengeId')::uuid;",
    "a member joins only their own gym's challenge",
  ),
  fn(
    'foreign-challenge-id-conflicts',
    'challenges',
    FOREIGN,
    COMMAND,
    "if other is not null then raise exception 'Gym record not found'",
    "if false then raise exception 'Gym record not found'",
    "another gym's id answers not-found",
  ),
  fn(
    'attribute-another-gyms-row',
    'referrals',
    REF_REPLAY,
    REFERRAL,
    "x.id=(body->>'memberId')::uuid and x.gym_id=gid;",
    "x.id=(body->>'memberId')::uuid;",
    'only a register row of this gym is attributed',
  ),
  fn(
    'correct-another-gyms-referral',
    'referrals',
    REF_REPLAY,
    REFERRAL,
    'where x.id=rid and x.gym_id=gid for update',
    'where x.id=rid for update',
    'only a referral of this gym is corrected',
  ),
  fn(
    'foreign-referral-id-disclosed',
    'referrals',
    REF_REPLAY,
    REFERRAL,
    "if other<>gid then raise exception 'Gym record not found'",
    "if false then raise exception 'Gym record not found'",
    "another gym's referral id answers not-found",
  ),
  fn(
    'referral-replay-lost',
    'referrals',
    REF_REPLAY,
    REFERRAL,
    'from public.gym_commands where id=oid;',
    'from public.gym_commands where false;',
    'a retried referral is answered, not refused',
  ),
  fn(
    'referral-replay-any-actor',
    'referrals',
    REF_REPLAY,
    REFERRAL,
    PREVIOUS_ACTOR,
    '',
    "another actor does not read a command's answer",
  ),
  fn(
    'challenge-replay-any-actor',
    'challenges',
    CLOSING,
    COMMAND,
    PREVIOUS_ACTOR,
    '',
    "another actor does not read a command's answer",
  ),
  fn(
    'member-replay-lost',
    'privacy',
    MEMBER_REPLAY,
    MEMBER,
    'from private.gym_member_commands where id=oid;',
    'from private.gym_member_commands where false;',
    'a retried opt-in is answered, not refused',
  ),
  fn(
    'member-replay-any-actor',
    'privacy',
    MEMBER_REPLAY,
    MEMBER,
    PREVIOUS_ACTOR,
    '',
    "another member does not read a command's answer",
  ),
  fn(
    'member-replay-any-payload',
    'privacy',
    MEMBER_REPLAY,
    MEMBER,
    'or previous.input_hash<>fp',
    '',
    'a command id is bound to its payload',
  ),
  fn(
    'alias-kept-in-replay-store',
    'privacy',
    MEMBER_REPLAY,
    MEMBER,
    "result-'alias');",
    'result);',
    'the alias lives only where opting out removes it',
  ),
  fn(
    'unlinked-while-waiting-writes',
    'privacy',
    WAITED,
    MEMBER,
    'if m.linked_user_id is distinct from uid then',
    'if false then',
    'a request that waited is refused after an unlink',
  ),
  fn(
    'imported-old-member-attributed',
    'referrals',
    TARGETS,
    TARGET,
    'or x.starts_on<(c.created_at at time zone tz)::date',
    '',
    'an old member entered later is not a referral',
  ),
  fn(
    'archived-row-attributed',
    'referrals',
    TARGETS,
    TARGET,
    "if p_target.archived then return 'archived'; end if;",
    '',
    'an archived row is not attributed',
  ),
  fn(
    'reassign-skips-target-rules',
    'referrals',
    TARGETS,
    REFERRAL,
    'x.id=r.member_id and x.gym_id=gid;\n   refusal:=private.referral_target_refusal(gid,code_text,target);',
    'x.id=r.member_id and x.gym_id=gid;\n   refusal:=null;',
    'a reassignment is refused for the same reasons as a new attribution',
  ),
  fn(
    'lapsed-code-offered',
    'referrals',
    TARGETS,
    MY_REFERRALS,
    "if live is not null and private.referral_code_state(p_gym,live,now())<>'ok' then live:=null; end if;",
    '',
    'a lapsed code is not offered to share',
  ),
  ...['gym_referral_codes', 'gym_referrals'].map((table) =>
    ddl(
      `${table}-rows-editable`,
      'referrals',
      ROW_GUARD,
      `alter table private.${table} disable trigger ${table}_guard`,
      `alter table private.${table} enable trigger ${table}_guard`,
      'a referral row only ends, once',
    ),
  ),
  // ---- the gym relationship ending ----
  fn(
    'unlink-keeps-opt-in',
    'privacy',
    UNLINK,
    CHANGED,
    ") last where last.kind='joined';",
    ') last where false;',
    'unlinking ends every opt-in',
  ),
  fn(
    'unlink-keeps-alias',
    'privacy',
    UNLINK,
    CHANGED,
    'delete from private.gym_challenge_aliases where gym_id=new.gym_id and member_id=new.id;',
    'null;',
    'unlinking removes the alias',
  ),
  fn(
    'unlink-keeps-code',
    'privacy',
    UNLINK,
    CHANGED,
    "revoked_reason='unlinked' where",
    "revoked_reason='unlinked' where false and",
    'unlinking revokes the code',
  ),
  fn(
    'archive-keeps-code',
    'referrals',
    EXPIRY,
    CHANGED,
    "revoked_reason='archived' where",
    "revoked_reason='archived' where false and",
    'archiving revokes the code',
  ),
  // ---- closed to everyone else ----
  ...[
    'gym_challenges',
    'gym_challenge_events',
    'gym_challenge_aliases',
    'gym_streak_tokens',
    'gym_streak_prefs',
    'gym_referral_codes',
    'gym_referrals',
    'gym_referral_corrections',
    'gym_member_commands',
  ].map((table) =>
    ddl(
      `${table}-table-granted`,
      'privacy',
      CLOSED_TABLES,
      `grant select on private.${table} to authenticated`,
      `revoke all on private.${table} from authenticated`,
      `a signed-in role must not read ${table}`,
    ),
  ),
  ddl(
    'referrals-row-security-off',
    'privacy',
    CLOSED_TABLES,
    'alter table private.gym_referrals disable row level security',
    'alter table private.gym_referrals enable row level security',
    'row security stays on',
  ),
  ...[
    'gym_challenge_command_v1(jsonb)',
    'gym_challenge_member_v1(jsonb)',
    'gym_referral_command_v1(jsonb)',
    'gym_challenges_v1(uuid)',
    'gym_challenge_standings_v1(uuid,uuid)',
    'gym_my_streak_v1(uuid)',
    'gym_my_referrals_v1(uuid)',
    'gym_referrals_v1(uuid)',
  ].map((route) =>
    ddl(
      `route-${route.slice(0, route.indexOf('('))}-granted-to-anon`,
      'privacy',
      CLOSED_TABLES,
      `grant execute on function public.${route} to anon`,
      `revoke all on function public.${route} from anon`,
      'no route is callable without signing in',
    ),
  ),
  ...[
    'private.challenge_standings(uuid,uuid,uuid,boolean,timestamptz)',
    'private.streak_view(uuid,uuid,timestamptz)',
    'private.streak_freeze(uuid,uuid,date,timestamptz)',
  ].map((clocked) =>
    ddl(
      `${clocked.slice('private.'.length, clocked.indexOf('('))}-granted-to-authenticated`,
      'privacy',
      CLOSED_TABLES,
      `grant execute on function ${clocked} to authenticated`,
      `revoke all on function ${clocked} from authenticated`,
      'no signed-in role chooses the clock or the member',
    ),
  ),
  ddl(
    'referrals-unregistered',
    'privacy',
    REGISTRY,
    "update private.personal_entities set relation='private.gym_referrals_moved' where entity='gym_referrals'",
    "update private.personal_entities set relation='private.gym_referrals' where entity='gym_referrals'",
    'every table holding member keys is registered for export and erasure',
  ),
  fn(
    'streak-counts-ordinary-only-if-enrolled',
    'streaks',
    ORDINARY,
    VIEW,
    'private.participation_days(p_gym,p_member,cur-7*n,cur-7*n+6)',
    'case when exists(select 1 from private.gym_challenge_events e where e.member_id=p_member) then private.participation_days(p_gym,p_member,cur-7*n,cur-7*n+6) else 0 end',
    'the ordinary streak does not depend on challenge enrolment',
  ),
];

export const SUITES = {
  challenges: 'scripts/backend/verify-gym-challenges.mjs',
  streaks: 'scripts/backend/verify-gym-streaks.mjs',
  referrals: 'scripts/backend/verify-gym-referrals.mjs',
  privacy: 'scripts/backend/verify-gym-challenge-privacy.mjs',
};

/** Every mutation names the check that must fail. Throws on the first one that does not. */
export function assertEveryMutationExpects(list = MUTATIONS) {
  const names = new Set();
  for (const m of list) {
    if (typeof m.expect !== 'string' || m.expect.trim().length < 8)
      throw new Error(`${m.name}: a mutation must name the check that has to fail (expect)`);
    if (names.has(m.name)) throw new Error(`${m.name}: duplicate mutation name`);
    names.add(m.name);
    if (!SUITES[m.suite]) throw new Error(`${m.name}: unknown suite ${m.suite}`);
  }
}

/** Every expected check name is part of the TITLE of a check that exists in its suite. */
export function assertExpectsExistInSuites(
  list = MUTATIONS,
  read = (f) => readFileSync(resolve(REPO_ROOT, f), 'utf8'),
) {
  const titles = Object.fromEntries(
    Object.entries(SUITES).map(([k, f]) => [k, checkTitles(read(f))]),
  );
  for (const m of list)
    if (!titles[m.suite].some((title) => title.includes(m.expect)))
      throw new Error(`${m.name}: no check title in ${SUITES[m.suite]} contains "${m.expect}"`);
}

function runSuite(mutation, dir) {
  const run = spawnSync(process.execPath, [SUITES[mutation.suite], dir, G22_API_URL], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const lines = `${run.stdout}\n${run.stderr}`.split('\n');
  return {
    status: run.status,
    failed: lines
      .filter((line) => /^not ok - /.test(line))
      .map((line) => line.replace(/^not ok - /, '')),
  };
}

const TABLES =
  'gym_challenges|gym_challenge_events|gym_challenge_aliases|gym_streak_tokens|gym_streak_prefs|gym_referral_codes|gym_referrals|gym_referral_corrections|gym_member_commands';
const RELATIONS = `'^private\\.(${TABLES})$'`;

/** One text for every guard this run may break: function text and grants, triggers, constraints, indexes, table grants and registry rows. */
export const FINGERPRINT = `select md5(coalesce(string_agg(x,E'\\n' order by x),'')) from (
 select pg_get_functiondef(p.oid)||coalesce(p.proacl::text,'') as x from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','private') and p.prokind='f' and p.proname ~ '^(challenge_|streak_|referral_|visit_adjustments|gym_has_term|gym_own_member|gym_challenge|gym_my_|gym_referral|guard_gym_challenges|guard_gym_referral)'
 union all select 'trigger '||pg_get_triggerdef(t.oid)||t.tgenabled::text from pg_trigger t join pg_class c on c.oid=t.tgrelid where not t.tgisinternal and (c.oid::regclass::text ~ ${RELATIONS} or t.tgname='gym_members_challenge_changes')
 union all select 'constraint '||conrelid::regclass::text||conname||pg_get_constraintdef(oid) from pg_constraint where conrelid::regclass::text ~ ${RELATIONS}
 union all select 'column '||attrelid::regclass::text||attname from pg_attribute where attnum>0 and not attisdropped and attrelid::regclass::text ~ ${RELATIONS}
 union all select 'index '||indexrelid::regclass::text||pg_get_indexdef(indexrelid) from pg_index where indrelid::regclass::text ~ ${RELATIONS}
 union all select 'relation '||c.oid::regclass::text||c.relrowsecurity::text||coalesce(c.relacl::text,'') from pg_class c where c.relkind='r' and c.oid::regclass::text ~ ${RELATIONS}
 union all select 'registry '||entity||relation from private.personal_entities where entity ~ '^(${TABLES})$'
) s`;

function fingerprint(db) {
  const out = db.psql(['-q', '-t', '-A', '-c', FINGERPRINT]);
  if (out.status !== 0) throw new Error(psqlFailure(out));
  return out.stdout.trim();
}

if (invokedDirectly(import.meta.url)) {
  assertEveryMutationExpects();
  assertExpectsExistInSuites();
  const [dir, ...names] = process.argv.slice(2);
  if (!dir) {
    process.stderr.write(
      'usage: node scripts/backend/mutate-g22.mjs <replay directory> [mutation name ...]\n',
    );
    process.exit(1);
  }
  const db = localDatabase({ projectDir: resolve(dir), expectedApiUrl: G22_API_URL });
  if (db.container !== `supabase_db_${G22_PROJECT_ID}`)
    throw new Error('Not the G22.api replay; refusing to mutate');
  const chosen = names.length ? MUTATIONS.filter((m) => names.includes(m.name)) : MUTATIONS;
  if (names.length && chosen.length !== names.length)
    throw new Error('Unknown mutation name in the arguments');
  const baseline = fingerprint(db);
  let missed = 0;
  for (const mutation of chosen) {
    const out = mutate(db, resolve(dir), mutation, {
      suite: (_script, d) => runSuite(mutation, d),
    });
    const restored = fingerprint(db) === baseline;
    const intended = out.failed.some((name) => name.includes(mutation.expect));
    const caught = out.status !== 0 && intended;
    if (!caught) missed += 1;
    process.stdout.write(
      `${caught ? 'CAUGHT' : 'MISSED'} ${out.name} (${mutation.suite}): ${out.why}\n`,
    );
    if (!intended)
      process.stdout.write(`    expected a failing check named "${mutation.expect}"\n`);
    for (const name of out.failed.slice(0, 3)) process.stdout.write(`    not ok - ${name}\n`);
    if (out.failed.length > 3)
      process.stdout.write(`    ... and ${out.failed.length - 3} more failing checks\n`);
    if (!restored) {
      process.stdout.write(
        `RESTORE DRIFT after ${out.name}: the replay no longer matches its starting state; stopping\n`,
      );
      process.exitCode = 2;
      break;
    }
  }
  if (process.exitCode !== 2) {
    process.stdout.write(
      `\n${chosen.length - missed} of ${chosen.length} mutations caught; every guard was restored (fingerprint equal)\n`,
    );
    process.exitCode = missed ? 1 : 0;
  }
}
