import type { Operation } from '@fitlog/domain';
import type { MemberTransport } from './member-store';
import type { MemberData } from './types';

export interface OwnerBoundDeps {
  userId(): Promise<string | null>;
  load(): Promise<MemberData>;
  send(operation: Operation): Promise<unknown>;
}
export class AccountChangedError extends Error {
  readonly code = 'ACCOUNT_CHANGED';
  constructor() {
    super('The signed-in account changed');
  }
}

export function ownerBoundTransport(_ownerId: string, deps: OwnerBoundDeps): MemberTransport {
  return { load: deps.load, send: deps.send };
}
