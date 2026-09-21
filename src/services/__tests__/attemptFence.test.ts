import { createAttemptFence, SupersededAttemptError } from '../attemptFence';

it('treats the newest attempt as current and every earlier one as superseded', () => {
  const fence = createAttemptFence();
  const first = fence.begin();
  expect(fence.isCurrent(first)).toBe(true);

  const second = fence.begin();
  expect(fence.isCurrent(second)).toBe(true);
  expect(fence.isCurrent(first)).toBe(false);
});

it('supersedes the attempt in flight when abandoned, without starting one', () => {
  const fence = createAttemptFence();
  const attempt = fence.begin();
  fence.abandon();
  expect(fence.isCurrent(attempt)).toBe(false);

  // The next begin() is current, so abandoning does not poison later attempts.
  expect(fence.isCurrent(fence.begin())).toBe(true);
});

// Abandon is called from a timeout path that cannot know whether anything is in flight, so it
// has to be safe to call repeatedly and when idle.
it('is idempotent and safe to abandon when nothing is in flight', () => {
  const fence = createAttemptFence();
  fence.abandon();
  fence.abandon();
  const attempt = fence.begin();
  expect(fence.isCurrent(attempt)).toBe(true);
  fence.abandon();
  fence.abandon();
  expect(fence.isCurrent(attempt)).toBe(false);
});

// Each fence is its own counter: the Supabase and Firebase paths must not supersede each other.
it('keeps separate fences independent', () => {
  const a = createAttemptFence();
  const b = createAttemptFence();
  const attemptA = a.begin();
  b.begin();
  b.abandon();
  expect(a.isCurrent(attemptA)).toBe(true);
});

// Named so an abandoned attempt is distinguishable from a real auth failure in logs; the
// message carries which path raised it, since both auth boundaries throw the same type.
it('names the superseded attempt in its message', () => {
  const error = new SupersededAttemptError('Supabase bootstrap');
  expect(error).toBeInstanceOf(Error);
  expect(error.name).toBe('SupersededAttemptError');
  expect(error.message).toBe('Supabase bootstrap superseded');
});
