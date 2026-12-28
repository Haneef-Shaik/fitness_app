import { useState } from 'react';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import type { z } from 'zod';
import type { gymStaffListSchema } from '@fitlog/domain';
import { adminCommand, staffList } from '@/data/gym-register-api';
import { formatDate, t, tf } from '@/lib/i18n';
import type { CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import {
  AppButton,
  AppText,
  Banner,
  Card,
  Choice,
  Dialog,
  Field,
  Header,
  Screen,
  StatePanel,
} from '@/ui';
import { useGym } from '../GymProvider';
import { roleLabelKey } from '../roles';
import { commandErrorKey } from './command-error';
import { LoadGate, useLoad } from './use-load';

type Roster = z.infer<typeof gymStaffListSchema>;
type Member = Roster['staff'][number];
type Assignable = 'manager' | 'front_desk';
const ASSIGNABLE: readonly Assignable[] = ['manager', 'front_desk'];

/** O-15: staff of the gym. Owner only (`staff.manage`). Every change names the revision the owner saw. */
export function StaffScreen() {
  const { gym } = useGym();
  const { theme } = useTheme();
  const { state, reload } = useLoad(() => staffList(gym.id), [gym.id]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Assignable>('front_desk');
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; key: CopyKey } | null>(null);
  const [revoking, setRevoking] = useState<Member | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(kind: string, payload: Record<string, unknown>, success: CopyKey) {
    setBusy(true);
    setMessage(null);
    try {
      await adminCommand(gym.id, kind, payload, Crypto.randomUUID());
      setMessage({ kind: 'success', key: success });
      reload();
      return true;
    } catch (error) {
      setMessage({ kind: 'error', key: commandErrorKey(error) });
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title={t('ownStaffTitle')} back />
      <LoadGate state={state} onRetry={reload}>
        {(roster) => (
          <>
            {roster.staff.length === 0 && <StatePanel kind="empty" title={t('ownStaffEmpty')} />}
            {roster.staff
              .filter((s) => s.status === 'active')
              .map((member) => (
                <Card key={member.userId}>
                  <AppText variant="title">{member.displayName ?? t('ownStaffUnnamed')}</AppText>
                  <AppText tone="muted">{`${t(roleLabelKey(member.role))} · ${tf('ownStaffSince', { date: formatDate(member.since.slice(0, 10)) })}`}</AppText>
                  {member.role === 'owner' ? (
                    <AppText variant="caption" tone="muted">
                      {t('ownStaffOwnerNote')}
                    </AppText>
                  ) : (
                    <View style={{ gap: theme.spacing.sm }}>
                      <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
                        {ASSIGNABLE.map((next) => (
                          <Choice
                            key={next}
                            label={t(roleLabelKey(next))}
                            selected={member.role === next}
                            onPress={() => {
                              if (member.role !== next) {
                                void run(
                                  'staff.change_role',
                                  {
                                    userId: member.userId,
                                    role: next,
                                    expectedRevision: member.revision,
                                  },
                                  'ownStaffRoleChanged',
                                );
                              }
                            }}
                          />
                        ))}
                      </View>
                      <AppButton
                        label={t('ownStaffRevoke')}
                        variant="outline"
                        onPress={() => setRevoking(member)}
                      />
                    </View>
                  )}
                </Card>
              ))}
            {roster.invites.length > 0 && <AppText variant="title">{t('ownStaffPending')}</AppText>}
            {roster.invites.map((invite) => (
              <Card key={invite.id}>
                <AppText>{`${invite.email} · ${t(roleLabelKey(invite.role))}`}</AppText>
                <AppButton
                  label={t('ownStaffRevokeInvite')}
                  variant="outline"
                  onPress={() => {
                    void run('staff.invite_revoke', { inviteId: invite.id }, 'ownStaffRevoked');
                  }}
                />
              </Card>
            ))}
          </>
        )}
      </LoadGate>
      <Field
        label={t('ownStaffInviteEmail')}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
      />
      <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
        {ASSIGNABLE.map((next) => (
          <Choice
            key={next}
            label={t(roleLabelKey(next))}
            selected={role === next}
            onPress={() => setRole(next)}
          />
        ))}
      </View>
      {message && <Banner kind={message.kind} message={t(message.key)} />}
      <AppButton
        label={t('ownStaffInvite')}
        loading={busy}
        disabled={email.trim() === ''}
        onPress={() => {
          void run(
            'staff.invite',
            { inviteId: Crypto.randomUUID(), email: email.trim(), role },
            'ownStaffInvited',
          ).then((ok) => {
            if (ok) setEmail('');
          });
        }}
      />
      <Dialog
        visible={revoking !== null}
        title={t('ownStaffRevoke')}
        message={tf('ownStaffRevokeConfirm', {
          name: revoking?.displayName ?? t('ownStaffUnnamed'),
        })}
        confirmLabel={t('ownStaffRevoke')}
        cancelLabel={t('cancel')}
        onCancel={() => setRevoking(null)}
        onConfirm={() => {
          const target = revoking;
          setRevoking(null);
          if (target) {
            void run(
              'staff.revoke',
              { userId: target.userId, expectedRevision: target.revision },
              'ownStaffRevoked',
            );
          }
        }}
      />
    </Screen>
  );
}
