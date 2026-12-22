// Skeleton (PL-6, red).
export interface PushDeps {
  readonly enabled: boolean;
  readonly platform: string;
  readonly projectId: string | undefined;
  readonly api: {
    getPermissionsAsync(): Promise<{ status: string }>;
    getExpoPushTokenAsync(options: { projectId: string }): Promise<{ data: string }>;
  };
  readonly port: {
    register(token: string, platform: string): Promise<void>;
    unregister(): Promise<void>;
  };
}
export const pushDeps = (): PushDeps => ({
  enabled: true,
  platform: '',
  projectId: undefined,
  api: {
    getPermissionsAsync: async () => ({ status: '' }),
    getExpoPushTokenAsync: async () => ({ data: '' }),
  },
  port: { register: async () => {}, unregister: async () => {} },
});
export async function syncPushDevice(_deps: PushDeps = pushDeps()): Promise<string> {
  return '';
}
