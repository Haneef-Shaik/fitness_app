// Skeleton (PL-6, red).
export const expoTransport = (_options: any) => ({
  send: async (messages: any[]) => messages.map(() => ({ kind: 'delivered' })),
  receipts: async (_ids: string[]) => new Map(),
});
export const pushTransportFromEnv = (_env: any, fetchImpl: any): any => ({
  ok: true,
  missing: [],
  transport: expoTransport({ fetchImpl }),
});
