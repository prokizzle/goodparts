import { IONICON_NAMES } from '../../iconGlyphs';
import {
  TYPE_ICONS,
  clampSubIndex,
  statusTone,
  headlineStatus,
  headlineSubtext,
  glyphStatusFor,
  currentStage,
} from '../activityDetailUtils';
import { Colors, ColorsDark } from '../../../design-tokens/colors';
import { PipelineStage } from '../../../data/pipeline';

// ---------------------------------------------------------------------------
// TYPE_ICONS
// ---------------------------------------------------------------------------

describe('TYPE_ICONS', () => {
  it('names a GoodPartsIcon for every job type (GOO-447: no raw glyphs)', () => {
    const types = ['entry', 'digest', 'insights', 'refinement', 'longitudinal', 'reanalysis'] as const;
    for (const t of types) {
      expect(Object.hasOwn(IONICON_NAMES, TYPE_ICONS[t])).toBe(true);
    }
  });

  it('has distinct glyphs for each job type', () => {
    const glyphs = Object.values(TYPE_ICONS);
    const unique = new Set(glyphs);
    expect(unique.size).toBe(glyphs.length);
  });
});

// ---------------------------------------------------------------------------
// clampSubIndex
// ---------------------------------------------------------------------------

describe('clampSubIndex', () => {
  it('returns the index unchanged when within range', () => {
    expect(clampSubIndex(1, 3)).toBe(1);
  });

  it('clamps negative indices to 0', () => {
    expect(clampSubIndex(-5, 3)).toBe(0);
  });

  it('clamps indices beyond the last element', () => {
    expect(clampSubIndex(10, 3)).toBe(2);
  });

  it('returns 0 when the sub array is empty', () => {
    expect(clampSubIndex(0, 0)).toBe(0);
    expect(clampSubIndex(3, 0)).toBe(0);
  });

  it('returns 0 for a single-element array regardless of input', () => {
    expect(clampSubIndex(0, 1)).toBe(0);
    expect(clampSubIndex(5, 1)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// statusTone
// ---------------------------------------------------------------------------

describe('statusTone', () => {
  // A legacy pipeline hex (secondary) — running maps it onto the active palette.
  const legacyStageTone = '#5c6b5a';

  it('returns the palette error color for failed state', () => {
    expect(statusTone(Colors, 'failed', legacyStageTone)).toBe(Colors.error);
    expect(statusTone(ColorsDark, 'failed', legacyStageTone)).toBe(ColorsDark.error);
  });

  it('returns the palette success color for done state', () => {
    expect(statusTone(Colors, 'done', legacyStageTone)).toBe(Colors.success);
    expect(statusTone(ColorsDark, 'done', legacyStageTone)).toBe(ColorsDark.success);
  });

  it('maps the stage tone onto the theme for running state', () => {
    expect(statusTone(Colors, 'running', legacyStageTone)).toBe(Colors.secondary);
    expect(statusTone(ColorsDark, 'running', legacyStageTone)).toBe(ColorsDark.secondary);
  });

  it('falls back to textMuted for an unknown stage tone while running', () => {
    expect(statusTone(ColorsDark, 'running', '#abc123')).toBe(ColorsDark.textMuted);
  });

  it('returns textMuted for queued and paused, never a light-palette literal', () => {
    expect(statusTone(Colors, 'queued', legacyStageTone)).toBe(Colors.textMuted);
    expect(statusTone(ColorsDark, 'paused', legacyStageTone)).toBe(ColorsDark.textMuted);
  });
});

// ---------------------------------------------------------------------------
// headlineStatus
// ---------------------------------------------------------------------------

describe('headlineStatus', () => {
  it('returns failure copy for failed state', () => {
    expect(headlineStatus('failed', 'Listening for parts')).toBe("Couldn't finish");
  });

  it('returns Tended for done state', () => {
    expect(headlineStatus('done', 'Weaving connections')).toBe('Tended');
  });

  it('returns Paused for paused state', () => {
    expect(headlineStatus('paused', 'Tidying the words')).toBe('Paused');
  });

  it('returns Waiting for queued state', () => {
    expect(headlineStatus('queued', 'Tidying the words')).toBe('Waiting');
  });

  it('returns the stage gentle name for running state', () => {
    expect(headlineStatus('running', 'Listening for parts')).toBe('Listening for parts');
  });
});

// ---------------------------------------------------------------------------
// headlineSubtext
// ---------------------------------------------------------------------------

describe('headlineSubtext', () => {
  const baseSub = ['Step A', 'Step B', 'Step C'];

  it('returns stopped-at copy for failed state using failedStage', () => {
    const result = headlineSubtext({
      state: 'failed',
      failedStage: 'Listening for parts',
      stageGentle: 'Tidying the words',
      finishedAt: undefined,
      stageSub: baseSub,
      subIndex: 0,
    });
    expect(result).toBe('Stopped at "Listening for parts"');
  });

  it('falls back to stageGentle when failedStage is undefined', () => {
    const result = headlineSubtext({
      state: 'failed',
      failedStage: undefined,
      stageGentle: 'Tidying the words',
      finishedAt: undefined,
      stageSub: baseSub,
      subIndex: 0,
    });
    expect(result).toBe('Stopped at "Tidying the words"');
  });

  it('returns Finished ago text for done state with finishedAt', () => {
    const now = Date.now();
    const result = headlineSubtext({
      state: 'done',
      failedStage: undefined,
      stageGentle: 'Weaving connections',
      finishedAt: now - 5000,
      stageSub: baseSub,
      subIndex: 0,
    });
    expect(result).toMatch(/^Finished /);
  });

  it('returns Complete for done state without finishedAt', () => {
    const result = headlineSubtext({
      state: 'done',
      failedStage: undefined,
      stageGentle: 'Weaving connections',
      finishedAt: undefined,
      stageSub: baseSub,
      subIndex: 0,
    });
    expect(result).toBe('Complete');
  });

  it('returns In line for queued state', () => {
    const result = headlineSubtext({
      state: 'queued',
      failedStage: undefined,
      stageGentle: 'Received',
      finishedAt: undefined,
      stageSub: baseSub,
      subIndex: 0,
    });
    expect(result).toBe('In line');
  });

  it('returns the current sub-step label for running state', () => {
    const result = headlineSubtext({
      state: 'running',
      failedStage: undefined,
      stageGentle: 'Listening for parts',
      finishedAt: undefined,
      stageSub: baseSub,
      subIndex: 1,
    });
    expect(result).toBe('Step B');
  });

  it('returns empty string for running state when stageSub is empty', () => {
    const result = headlineSubtext({
      state: 'running',
      failedStage: undefined,
      stageGentle: 'Listening for parts',
      finishedAt: undefined,
      stageSub: [],
      subIndex: 0,
    });
    expect(result).toBe('');
  });

  it('clamps out-of-range subIndex for running state', () => {
    const result = headlineSubtext({
      state: 'running',
      failedStage: undefined,
      stageGentle: 'Listening for parts',
      finishedAt: undefined,
      stageSub: baseSub,
      subIndex: 99,
    });
    expect(result).toBe('Step C');
  });

  it('returns empty string for paused state with empty sub array', () => {
    const result = headlineSubtext({
      state: 'paused',
      failedStage: undefined,
      stageGentle: 'Received',
      finishedAt: undefined,
      stageSub: [],
      subIndex: 0,
    });
    expect(result).toBe('');
  });
});

// ---------------------------------------------------------------------------
// glyphStatusFor
// ---------------------------------------------------------------------------

describe('glyphStatusFor', () => {
  it('converts active→upcoming when not running', () => {
    expect(glyphStatusFor('active', false)).toBe('upcoming');
  });

  it('keeps active when running', () => {
    expect(glyphStatusFor('active', true)).toBe('active');
  });

  it('passes through done regardless of isRunning', () => {
    expect(glyphStatusFor('done', false)).toBe('done');
    expect(glyphStatusFor('done', true)).toBe('done');
  });

  it('passes through failed regardless of isRunning', () => {
    expect(glyphStatusFor('failed', false)).toBe('failed');
    expect(glyphStatusFor('failed', true)).toBe('failed');
  });

  it('passes through upcoming regardless of isRunning', () => {
    expect(glyphStatusFor('upcoming', false)).toBe('upcoming');
    expect(glyphStatusFor('upcoming', true)).toBe('upcoming');
  });

  it('passes through queued regardless of isRunning', () => {
    expect(glyphStatusFor('queued', false)).toBe('queued');
    expect(glyphStatusFor('queued', true)).toBe('queued');
  });

  it('passes through paused regardless of isRunning', () => {
    expect(glyphStatusFor('paused', false)).toBe('paused');
    expect(glyphStatusFor('paused', true)).toBe('paused');
  });
});

// ---------------------------------------------------------------------------
// currentStage
// ---------------------------------------------------------------------------

const makeStage = (key: string): PipelineStage => ({
  key,
  gentle: key,
  icon: key,
  tone: '#000',
  sub: [],
});

describe('currentStage', () => {
  const stages: PipelineStage[] = [
    makeStage('received'),
    makeStage('cleaning'),
    makeStage('analyzing'),
  ];

  it('returns the stage at the given index', () => {
    expect(currentStage({ stageIndex: 1 }, stages).key).toBe('cleaning');
  });

  it('clamps negative stageIndex to first stage', () => {
    expect(currentStage({ stageIndex: -1 }, stages).key).toBe('received');
  });

  it('clamps stageIndex beyond last stage to last stage', () => {
    expect(currentStage({ stageIndex: 99 }, stages).key).toBe('analyzing');
  });

  it('clamps stageIndex equal to stages.length (terminal/done) to last stage', () => {
    // stageIndex === length is used for 'done' state in usePipelineJobs
    expect(currentStage({ stageIndex: 3 }, stages).key).toBe('analyzing');
  });

  it('returns the only stage for a single-element array regardless of stageIndex', () => {
    const single = [makeStage('only')];
    expect(currentStage({ stageIndex: 0 }, single).key).toBe('only');
    expect(currentStage({ stageIndex: 5 }, single).key).toBe('only');
  });

  it('throws when stages array is empty', () => {
    expect(() => currentStage({ stageIndex: 0 }, [])).toThrow('stages array must not be empty');
  });
});
