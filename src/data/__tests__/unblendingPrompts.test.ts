import manifest from '../unblending-prompts.json';
import {
  UNBLENDING_FALLBACK_ROLE,
  UNBLENDING_PROMPTS,
  isUnblendingPromptId,
  unblendingPromptsFor,
} from '../unblendingPrompts';

// GOO-608: the static, role-keyed unblending prompts for a part Visit. The backend manifest is the
// single source (backend/supabase/manifests/unblending-prompts.json); this is its generated copy.

const ROLES = ['PROTECTOR', 'EXILE', 'FIREFIGHTER', 'MANAGER', 'UNKNOWN'] as const;

describe('the unblending prompt library', () => {
  it('covers every role_category value with at least one prompt', () => {
    for (const role of ROLES) {
      expect(UNBLENDING_PROMPTS.some((p) => p.role === role)).toBe(true);
    }
  });

  it('holds no Self prompt: Self is not a part (decision 017)', () => {
    expect(UNBLENDING_PROMPTS.map((p) => p.role)).not.toContain('SELF');
    expect(UNBLENDING_PROMPTS.every((p) => (ROLES as readonly string[]).includes(p.role))).toBe(true);
  });

  it('gives every prompt a unique, stable id, a title and text', () => {
    const ids = UNBLENDING_PROMPTS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of UNBLENDING_PROMPTS) {
      expect(p.id).toMatch(/^unblend-[a-z]+-[a-z]+$/);
      expect(p.title.trim()).not.toBe('');
      expect(p.text.trim()).not.toBe('');
    }
  });

  it('marks the exile prompt exile-forward, so the Visit asks permission first (GOO-694)', () => {
    const exile = UNBLENDING_PROMPTS.filter((p) => p.role === 'EXILE');
    expect(exile.every((p) => p.exileForward)).toBe(true);
    expect(UNBLENDING_PROMPTS.filter((p) => p.role !== 'EXILE').every((p) => !p.exileForward)).toBe(true);
  });

  it('is the generated copy of the backend manifest, version and all', () => {
    expect(UNBLENDING_PROMPTS).toEqual(manifest.prompts);
    expect(manifest.fallbackRole).toBe(UNBLENDING_FALLBACK_ROLE);
    expect(Number.isInteger(manifest.version)).toBe(true);
  });
});

describe('unblendingPromptsFor', () => {
  it('returns the prompts for a known role', () => {
    const manager = unblendingPromptsFor('MANAGER');
    expect(manager.length).toBeGreaterThan(0);
    expect(manager.every((p) => p.role === 'MANAGER')).toBe(true);
  });

  it.each([null, undefined, '', 'SELF', 'manager-ish'])('falls back to UNKNOWN for %p', (role) => {
    const fallback = unblendingPromptsFor(role);
    expect(fallback.length).toBeGreaterThan(0);
    expect(fallback.every((p) => p.role === 'UNKNOWN')).toBe(true);
  });
});

describe('isUnblendingPromptId', () => {
  it('accepts a library id and refuses anything else', () => {
    expect(isUnblendingPromptId(UNBLENDING_PROMPTS[0].id)).toBe(true);
    expect(isUnblendingPromptId('unblend-self-notice')).toBe(false);
    expect(isUnblendingPromptId('')).toBe(false);
    expect(isUnblendingPromptId(undefined)).toBe(false);
  });
});
