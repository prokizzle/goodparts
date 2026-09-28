export interface PostHogIdentityClient {
  getDistinctId: () => string;
  alias: (alias: string) => void;
  identify: (distinctId?: string) => void;
  reset: () => void;
}

export type PostHogIdentityAction =
  | { kind: 'none' }
  | { kind: 'reset' }
  | {
      kind: 'identify';
      distinctId: string;
      previousDistinctId: string | null;
    };

function trimIdentity(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function planPostHogIdentityAction(
  currentDistinctId: string | null | undefined,
  nextAppUserId: string | null,
  aliasPrevious = false,
): PostHogIdentityAction {
  const normalizedCurrent = trimIdentity(currentDistinctId);
  const normalizedNext = trimIdentity(nextAppUserId);

  if (!normalizedNext) return { kind: 'reset' };
  if (normalizedCurrent === normalizedNext) return { kind: 'none' };
  return {
    kind: 'identify',
    distinctId: normalizedNext,
    previousDistinctId: aliasPrevious ? normalizedCurrent : null,
  };
}

export function syncPostHogIdentity(
  client: PostHogIdentityClient,
  nextAppUserId: string | null,
  aliasPrevious = false,
): PostHogIdentityAction {
  const action = planPostHogIdentityAction(client.getDistinctId(), nextAppUserId, aliasPrevious);

  if (action.kind === 'identify') {
    if (action.previousDistinctId !== null) {
      // alias() links the current anonymous id to its argument; identify then
      // switches future events to that same permanent id.
      client.alias(action.distinctId);
      client.identify(action.distinctId);
    } else {
      client.reset();
      client.identify(action.distinctId);
    }
    return action;
  }

  if (action.kind === 'reset') client.reset();
  return action;
}
