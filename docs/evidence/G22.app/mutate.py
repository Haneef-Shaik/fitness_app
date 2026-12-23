import subprocess, re, sys
import os
root=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../../apps/mobile')
C='src/features/gym/challenges/'; R='src/features/gym/referrals/'
T='src/features/gym/challenges/__tests__/'
M=[
 ('gym-name switch ignored',C+'ShareCardSheet.tsx','gymName: showGym ? gymName : null','gymName',T+'share-card'),
 ('member-name switch ignored',C+'ShareCardSheet.tsx','memberName: showName ? memberName : null','memberName',T+'share-card'),
 ('member name on by default',C+'ShareCardSheet.tsx','const [showName, setShowName] = useState(false);','const [showName, setShowName] = useState(true);',T+'share-card'),
 ('gym name kept in the drawing when omitted',C+'ShareCardArt.tsx',"{t('chlBrandFooter')}","{t('chlBrandFooter')} {'Iron Works'}",T+'share-card'),
 ('picture left on the phone',C+'share-card.ts','  } finally {\n    file.delete();\n  }','  } finally {\n  }',T+'share-card'),
 ('leaving keeps the last answer on screen',C+'MemberChallengeScreen.tsx','onChanged={() => setVersion((n) => n + 1)}','onChanged={reload}',T+'member-challenge'),
 ('board shown without opting in',C+'ChallengePanel.tsx','{enrolled ? (','{enrolled || true ? (',T+'member-challenge'),
 ('leave without confirming',C+'ChallengePanel.tsx','onPress={() => setLeaving(true)}','onPress={() => void leave()}',T+'member-challenge'),
 ('command id not reused after no answer',C+'use-command.ts','if (!isConnectionProblem(failure)) ids.current.delete(key);','ids.current.delete(key);',T+'member-challenge'),
 ('nickname not validated',C+'JoinSheet.tsx',"const valid = nickname === '' || challengeAliasValid(nickname);",'const valid = challengeAliasValid(nickname) || true;',T+'member-challenge'),
 ('every step in the accent',C+'Podium.tsx','backgroundColor: row.isYou ? colors.primaryContainer : colors.surfaceHigh,','backgroundColor: colors.primaryContainer,',T+'member-challenge'),
 ('end date shown inclusive',C+'challenge-view.ts','export const lastDay = (challenge: { readonly endsOn: string }) => addDays(challenge.endsOn, -1);','export const lastDay = (challenge: { readonly endsOn: string }) => challenge.endsOn;',T+'member-challenge'),
 ('end date sent inclusive',C+'NewChallengeForm.tsx','endsOn: addDays(draft.last, 1)','endsOn: draft.last',T+'staff-challenges'),
 ('target not bounded by the days',C+'NewChallengeForm.tsx','if (target < 1 || target > days)','if (target < 1)',T+'staff-challenges'),
 ('front desk asks for the referral list',R+'StaffReferralsScreen.tsx',"{can('challenge.setup') && (","{(can('challenge.setup') || true) && (",T+'referrals'),
 ('any text accepted as a code',R+'referral-code.ts','return /^[A-Z0-9]{10}$/.test(code) ? code : null;','return code;',T+'referrals'),
 ('set-up route open to front desk','src/shell/routes.ts',"staff('/gym/[gymId]/challenges', 'challenge.setup'),","staff('/gym/[gymId]/challenges', 'challenge.attendance'),",'src/shell/__tests__/route-permissions'),
 ('referrals route closed to front desk','src/shell/routes.ts',"staff('/gym/[gymId]/referrals', 'member.edit'),","staff('/gym/[gymId]/referrals', 'challenge.setup'),",'src/shell/__tests__/route-permissions'),
 ('member screen open to any account','src/shell/routes.ts',"{ pattern: '/gym/[gymId]/refer', scope: 'gym-linked' },","{ pattern: '/gym/[gymId]/refer', scope: 'gym-either' },",'src/shell/__tests__/route-permissions'),
 ('card rows drawn without gym access','src/features/gym/GymCardScreen.tsx','{!offline && <CommunityRows','{<CommunityRows','src/features/gym/__tests__/card-checkin'),
 ('a stale screen is not read again',C+'use-command.ts','if (isBehind(failure)) onBehind?.();','',T+'member-challenge'),
 ('a new referral id on every try',R+'RecordReferral.tsx','referralIds.current.get(asked) ?? Crypto.randomUUID()','Crypto.randomUUID()',T+'referrals'),
 ('one referral id for every ask',R+'RecordReferral.tsx','const asked = `${clean}:${picked.id}`;',"const asked = 'one';",T+'referrals'),
 ('void without the second press',R+'CorrectReferralSheet.tsx','onPress={() => setVoiding(true)}',"onPress={() => void send({ referralId, action: 'void', reason })}",T+'referrals'),
 ('stepped podium kept at large text',C+'Podium.tsx','const stepped = fontScale < LARGE_TEXT;','const stepped = fontScale > 0;',T+'member-challenge'),
 ('upcoming challenge opened first',C+'challenge-view.ts',"const running = (c: Challenge) => phaseOf(c, today) === 'running';","const running = (c: Challenge) => c.status === 'active';",T+'member-challenge'),
 ('UTC date instead of the gym date',C+'MemberChallengeScreen.tsx','const today = localDateAt(new Date(), gym.timezone);',"const today = new Date().toISOString().slice(0, 10);",T+'member-challenge'),
 ('gym colour kept after opting out',C+'ShareCardArt.tsx','const fill = gymName === null ? colors.primaryContainer : colors.gymBrand;','const fill = colors.gymBrand;',T+'share-card'),
 ('cut between a letter and its sign',C+'share-card.ts','while (end > 0 && (MARK.test(letters[end]!) || letters[end - 1] === VIRAMA)) end -= 1;','',T+'share-card'),
 ('picture removed before the sheet returns',C+'share-card.ts','    await Sharing.shareAsync(file.uri,','    file.delete();\n    await Sharing.shareAsync(file.uri,',T+'share-card'),
 ('plural words used for one',C+'challenge-view.ts',"t(pluralCategory(count, getCurrentLocale()) === 'one' ? one : other)",'t(other)',T+'share-card'),
 ('closed challenge left joinable',C+'challenge-view.ts',"  'challenge_closed',\n]);","]);",T+'member-challenge'),
]
out=[]
ok=True
for name,f,old,new,test in M:
    p=f'{root}/{f}'
    s=open(p).read()
    if s.count(old)!=1:
        out.append(f'SKIPPED (pattern count {s.count(old)}): {name}'); ok=False; continue
    open(p,'w').write(s.replace(old,new))
    try:
        r=subprocess.run(['npx','jest',test],cwd=root,capture_output=True,text=True)
    finally:
        open(p,'w').write(s)
    fails=sorted(set(l.strip() for l in (r.stdout+r.stderr).splitlines() if l.strip().startswith('● ') and ' › ' in l))
    total=next((l for l in (r.stdout+r.stderr).splitlines() if l.startswith('Tests:')),'')
    caught = r.returncode!=0 and fails
    ok = ok and bool(caught)
    out.append(f"{'CAUGHT' if caught else 'MISSED'}: {name} ({f})\n  {total}\n  "+(fails[0] if fails else 'no failing test'))
print('\n'.join(out))
print('ALL CAUGHT' if ok else 'SOME NOT CAUGHT')
