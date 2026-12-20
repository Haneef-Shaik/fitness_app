import { useRouter } from 'expo-router';
import { t } from '@/lib/i18n';
import { useShell } from '@/shell/ShellProvider';
import { ErrorState } from '@/states/ErrorState';
import { AppButton, Header, ListRow, Screen, StatePanel } from '@/ui';
import { roleLabelKey } from './roles';
import { useWorkspaces, type Workspace } from './workspaces';

export { GymCardScreen } from './GymCardScreen';
export { GymNewScreen } from './GymNewScreen';

/** "Front desk", or "Owner · Member" for an account that is both: the role words, never the database value. */
function roleSummary(workspace: Workspace): string {
  const names = [
    ...(workspace.role ? [t(roleLabelKey(workspace.role))] : []),
    ...(workspace.linkedMemberId ? [t(roleLabelKey('member'))] : []),
  ];
  return names.join(' · ');
}

/**
 * O-01b: the workspace switcher. It lists Personal and only the gyms the server says the account holds a role
 * or a link in (PRD 19.1); a gym it may not open is simply not here. Staff open the gym's Today; a member who
 * is not staff opens their gym card. The route gate still decides on arrival, so a list that is a moment out
 * of date can never open a gym the account has lost.
 */
export function WorkspaceScreen() {
  const router = useRouter();
  const { getCurrentGymId, gymPilotEnabled } = useShell();
  const { workspaces, failure, reload } = useWorkspaces();
  const currentGymId = getCurrentGymId();

  const open = (workspace: Workspace) =>
    router.push({
      pathname: workspace.role ? '/gym/[gymId]/today' : '/gym/[gymId]/card',
      params: { gymId: workspace.gymId },
    });

  return (
    <Screen>
      <Header title={t('workspaces')} back />
      <ListRow
        title={t('personalWorkspace')}
        supporting={t('workspacePersonalBody')}
        {...(currentGymId === null ? { trailingText: t('selected') } : {})}
        onPress={() => router.replace('/today')}
      />
      {failure ? (
        <ErrorState referenceId={failure.referenceId} error={failure.error} onRetry={reload} />
      ) : workspaces === null ? (
        <StatePanel kind="loading" title={t('loadingData')} />
      ) : workspaces.length === 0 ? (
        <StatePanel kind="empty" title={t('noGym')} body={t('workspacesEmptyBody')} />
      ) : (
        workspaces.map((workspace) => (
          <ListRow
            key={workspace.gymId}
            title={workspace.name}
            supporting={roleSummary(workspace)}
            {...(currentGymId === workspace.gymId ? { trailingText: t('selected') } : {})}
            onPress={() => open(workspace)}
          />
        ))
      )}
      {gymPilotEnabled && (
        <AppButton
          label={t('joinFromSwitcher')}
          variant="secondary"
          onPress={() => router.push('/gym-join')}
        />
      )}
      <AppButton
        label={t('createGym')}
        variant="secondary"
        onPress={() => router.push('/gym-new')}
      />
    </Screen>
  );
}
