/* istanbul ignore file */
/**
 * A recording stand-in for the Supabase client, for driving src/supabase/journal.ts (GOO-743).
 *
 * Every entry point (`from`, `rpc`, `storage.from`, `functions.invoke`, `channel`) starts a
 * recorded call. Each chained method (`select`, `eq`, `order`, `abortSignal`, `setHeader`, …) is
 * appended to that call's `ops` and returns the same builder, and awaiting the builder resolves
 * the first scripted result whose matcher accepts the call, or `{ data: null, error: null }`.
 *
 * Usage, with jest's module-factory hoisting:
 *   const mockFake = createFakeSupabase();
 *   jest.mock('../config', () => ({ supabase: mockFake.client, requireSupabaseSession: () => mockFake.requireSession() }));
 */

export type Op = [method: string, args: unknown[]];

export interface FakeCall {
  /** `from` table, storage bucket, rpc name, edge function name or channel name. */
  readonly target: string;
  readonly kind: 'from' | 'rpc' | 'storage' | 'function' | 'channel';
  readonly args: unknown[];
  readonly ops: Op[];
}

export interface FakeResult {
  data?: unknown;
  error?: unknown;
  count?: number | null;
  status?: number;
}

type Matcher = (call: FakeCall) => boolean;
type Responder = FakeResult | ((call: FakeCall) => FakeResult | Promise<FakeResult>);

export interface FakeChannel {
  readonly name: string;
  /** The `postgres_changes` handlers registered with `.on(...)`, with their filters. */
  readonly listeners: { event: string; filter: unknown; handler: (payload: unknown) => void }[];
  /** The status callback given to `.subscribe(...)`. */
  status?: (status: string) => void;
}

export function createFakeSupabase() {
  const calls: FakeCall[] = [];
  const scripted: { match: Matcher; respond: Responder; once: boolean }[] = [];
  const channels: FakeChannel[] = [];
  const removedChannels: FakeChannel[] = [];
  let sessionFailure: unknown = null;

  async function resolveCall(call: FakeCall): Promise<FakeResult> {
    const index = scripted.findIndex((s) => s.match(call));
    if (index === -1) return { data: null, error: null };
    const entry = scripted[index];
    if (entry.once) scripted.splice(index, 1);
    return typeof entry.respond === 'function' ? entry.respond(call) : entry.respond;
  }

  function builder(call: FakeCall): unknown {
    const proxy: unknown = new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === 'then') {
            return (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
              resolveCall(call).then(resolve, reject);
          }
          return (...args: unknown[]) => {
            call.ops.push([String(prop), args]);
            return proxy;
          };
        },
      },
    );
    return proxy;
  }

  function start(kind: FakeCall['kind'], target: string, args: unknown[]): FakeCall {
    const call: FakeCall = { kind, target, args, ops: [] };
    calls.push(call);
    return call;
  }

  const client = {
    from: (table: string) => builder(start('from', table, [])),
    rpc: (name: string, params?: unknown) => builder(start('rpc', name, params === undefined ? [] : [params])),
    storage: { from: (bucket: string) => builder(start('storage', bucket, [])) },
    functions: {
      invoke: (name: string, options?: unknown) => resolveCall(start('function', name, [options])),
    },
    channel: (name: string) => {
      start('channel', name, []);
      const channel: FakeChannel = { name, listeners: [] };
      channels.push(channel);
      const api = {
        on: (_type: string, filter: { event: string }, handler: (payload: unknown) => void) => {
          channel.listeners.push({ event: filter.event, filter, handler });
          return api;
        },
        subscribe: (status: (s: string) => void) => {
          channel.status = status;
          return channel;
        },
      };
      return api;
    },
    removeChannel: async (channel: FakeChannel) => {
      removedChannels.push(channel);
      return 'ok';
    },
  };

  return {
    client,
    calls,
    channels,
    removedChannels,
    /** Script a result for every call the matcher accepts (first match wins). */
    on(match: Matcher, respond: Responder): void {
      scripted.push({ match, respond, once: false });
    },
    /** Script a result for the next matching call only. */
    once(match: Matcher, respond: Responder): void {
      scripted.push({ match, respond, once: true });
    },
    /** What requireSupabaseSession does: resolves, or throws the configured failure. */
    async requireSession(): Promise<void> {
      if (sessionFailure) throw sessionFailure;
    },
    failSession(error: unknown): void {
      sessionFailure = error;
    },
    reset(): void {
      calls.length = 0;
      scripted.length = 0;
      channels.length = 0;
      removedChannels.length = 0;
      sessionFailure = null;
    },
  };
}

/** Matchers for the common shapes. */
export const table = (name: string) => (call: FakeCall) => call.kind === 'from' && call.target === name;
export const rpc = (name: string) => (call: FakeCall) => call.kind === 'rpc' && call.target === name;
export const bucket = (name: string) => (call: FakeCall) => call.kind === 'storage' && call.target === name;
export const fn = (name: string) => (call: FakeCall) => call.kind === 'function' && call.target === name;

/** The arguments of the first op with this method name, e.g. opArgs(call, 'eq'). */
export function opArgs(call: FakeCall, method: string): unknown[] | undefined {
  return call.ops.find(([m]) => m === method)?.[1];
}
