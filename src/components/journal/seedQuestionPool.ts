// The onboarding seed questions and the general pool (GOO-1115), approved by Nick word for word on
// 2026-10-15. Do not reword, reorder or renumber any of them: a question's id is its set and its
// index (`seed:arch:<slug>:<i>`, `seed:focus:<key>:<i>`, `general:<i>`), ids are saved on the device
// as the chosen first question and as the shown history, and a new question is only ever appended.
//
// None of them names the archetype or a part. The archetype is what the user picked in onboarding,
// never a part the app has found, so a question about "your Inner Critic" would name one before
// extraction. Each set's first 4 are the gentle openers onboarding's cards draw from.

import type { FocusKey } from './promptGenerator';

/** Every archetype set, by the slug in its ids. `someone-else` also serves a null or unknown pick. */
export type ArchetypeSlug = 'inner-critic' | 'perfectionist' | 'people-pleaser' | 'withdrawer' | 'someone-else';

export const ARCHETYPE_QUESTIONS: Record<ArchetypeSlug, readonly string[]> = {
  'inner-critic': [
    'After your last small mistake, what were the first words in your head?',
    'When you finish something, what does the voice in your head say about it?',
    "What's usually going on right before you get hard on yourself?",
    'What are you hoping being hard on yourself will push you to do?',
    'When does being hard on yourself actually feel useful to you?',
    'Which of your own rules feels hardest to live up to this week?',
    'Which of your wins do you skip right past?',
    'After a rough day, what would you love to hear someone say to you?',
  ],
  perfectionist: [
    'What small task today took longer because you wanted it just right?',
    'When something is nearly finished, what keeps you from calling it done?',
    'How do you decide when something is good enough to let go?',
    'What does getting something just right give you?',
    'When you polish something one more time, whose opinion is on your mind?',
    "What told you the last thing you redid wasn't good enough yet?",
    'Which small mistake from this week are you still turning over?',
    'What would you start this week if it only had to be rough?',
  ],
  'people-pleaser': [
    'Whose mood do you check first when you walk into a room?',
    'When did you last say yes when you meant no?',
    'In a recent conversation, what did you hold back from saying?',
    "When someone seems a little off with you, what's the first thing you do?",
    'What does keeping everyone happy do for you?',
    "When you put someone else first, what do you quietly hope they'll notice?",
    'What would you ask for this week if no one could be disappointed?',
    "What's a small thing you want that you haven't asked anyone for?",
  ],
  withdrawer: [
    'What does a quiet hour on your own give you?',
    "What helps you come back after you've taken some space?",
    'What kind of company feels easy to stay in?',
    "What tells you it's time to step away from a conversation?",
    'When a room gets too full, what do you notice yourself doing?',
    'When you go quiet around others, what are you paying attention to?',
    'Which message or call have you been letting sit this week?',
    "What does stepping back from people give you that being around them doesn't?",
  ],
  'someone-else': [
    'What reaction of yours surprised you this week?',
    'What did you keep to yourself today?',
    'When did you last feel two ways about the same thing?',
    "What's a rule you live by that you've never said out loud?",
    'Which side of you do people rarely get to see?',
    "When did you last act in a way that didn't feel like you?",
    'Which habit of yours helps you more than people would guess?',
    "What's a small way you look after yourself that nobody sees?",
  ],
};

/** Onboarding's archetype labels (FIRST_PART_OPTIONS), mapped to their set. */
const ARCHETYPE_SLUG_BY_LABEL: Readonly<Record<string, ArchetypeSlug>> = {
  'Inner Critic': 'inner-critic',
  'The Perfectionist': 'perfectionist',
  'The People-Pleaser': 'people-pleaser',
  'The Withdrawer': 'withdrawer',
};

/**
 * The set an onboarding first-part answer draws from. "Someone else" is saved as null, and a label
 * this build does not know (a stale or corrupt value) gets the same set rather than none.
 */
export function archetypeSlug(firstPart: string | null): ArchetypeSlug {
  return ARCHETYPE_SLUG_BY_LABEL[(firstPart ?? '').trim()] ?? 'someone-else';
}

export const FOCUS_QUESTIONS: Record<FocusKey, readonly string[]> = {
  stress: [
    'When your list gets long, what do you tell yourself?',
    'When things pile up, what do you start doing without deciding to?',
    "Which thing on your plate do you feel you can't put down?",
    'What does staying on top of everything give you?',
    'Which responsibility do you keep picking up even when nobody asks?',
    "When you're stretched thin, what's the first thing you let go of?",
    'Where in your body does a busy day show up first?',
    'When you finally get a quiet minute, where does your mind go?',
  ],
  relationships: [
    "When someone close to you is upset, what's your first move?",
    'Who brings out a different version of you?',
    'What do you find hard to say to someone close to you?',
    'When you feel close to someone, what do you notice yourself doing?',
    'Who do you find yourself trying hardest to impress?',
    'Which conversation from this week is still on your mind?',
    'What role do you tend to play when your friends get together?',
    'What do you wish the people closest to you understood about you?',
  ],
  self: [
    'Which of your reactions has puzzled you lately?',
    'Where do you notice two sides of you wanting different things?',
    'What do you want that you rarely let yourself say?',
    'What do you find yourself defending most often?',
    'When during a normal week do you feel least like yourself?',
    "When you're alone with your thoughts, which ones arrive first?",
    'What do people often get wrong about you?',
    "What's something you care about more than you usually let on?",
  ],
  habits: [
    'What usually happens just before you slip into an old routine?',
    'What does your most stubborn habit do for you on a hard day?',
    'What do you tell yourself right after you break a promise to yourself?',
    'What was happening the last time you picked up your phone without deciding to?',
    'Which habit do you keep returning to after meaning to stop?',
    'What do you do on autopilot when your day starts slipping?',
    'Which habit do you lean on hardest when a week gets heavy?',
    'What small thing helps you reset when your mind gets busy?',
  ],
};

/** The general pool, for every user. Index 0 is also Home's last-resort daily question. */
export const GENERAL_QUESTIONS: readonly string[] = [
  "What's been taking up the most room in your head lately?",
  'What small thing today stuck with you longer than you expected?',
  "What did you want today that you didn't ask for?",
  'What do you wish someone would ask you about?',
  "What's been asking for your attention that you keep putting aside?",
  'When did you last talk yourself out of something you wanted?',
  'What do you keep meaning to say to someone?',
  "What did you need today that you didn't get?",
  'What do you find yourself doing when no one is asking anything of you?',
  'Which of your reactions this week felt bigger than the moment?',
];

/** How many of each set's first questions are gentle enough for onboarding's cards. */
export const OPENER_COUNT = 4;
