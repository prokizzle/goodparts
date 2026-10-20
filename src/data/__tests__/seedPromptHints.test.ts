import hints from '../seed-prompt-hints.json';
import { FIRST_PART_OPTIONS } from '../../components/onboarding/onboardingStepCopy';
import { FOCUS_OPTIONS } from '../../components/journal/promptGenerator';
import { archetypeSlug } from '../../components/journal/seedQuestionPool';

/**
 * The app half of the onboarding hints contract (GOO-1137). `seed_prompts` stores keys, never the
 * text it is sent: it maps each answer onto a key from
 * `backend/supabase/manifests/seed-prompt-hints.json` and drops anything else. The file read here
 * is a generated copy of that manifest. An answer this screen offers that the manifest lacks would
 * reach the server and be dropped without a sound, so the options must be exactly the manifest's.
 */
describe('seed-prompt-hints.json', () => {
  it('lists every first-part answer onboarding offers, "Someone else" aside (sent as null)', () => {
    const offered = FIRST_PART_OPTIONS.map((o) => o.name).filter((name) => name !== 'Someone else');
    expect(hints.archetypes.map((a) => a.label)).toEqual(offered);
  });

  it("keys each archetype as the app's own seed set does", () => {
    for (const { key, label } of hints.archetypes) {
      expect(archetypeSlug(label)).toBe(key);
    }
  });

  it('lists every focus answer onboarding offers, by its key', () => {
    expect(hints.focuses).toEqual(FOCUS_OPTIONS.map((o) => o.key));
  });
});
