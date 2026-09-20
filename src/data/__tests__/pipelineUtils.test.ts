import {
  STATUS_TO_STATE,
  STATUS_BASELINE_FRACTION,
  isRunningStatus,
  BACKEND_STAGE_NAME_TO_KEY,
  failedStageIndexFromError,
  stageLabelForStatus,
} from '../pipelineUtils';
import { ENTRY_STAGES } from '../pipeline';

describe('STATUS_TO_STATE', () => {
  it('maps processing statuses to running', () => {
    expect(STATUS_TO_STATE.received).toBe('running');
    expect(STATUS_TO_STATE.cleaning).toBe('running');
    expect(STATUS_TO_STATE.analyzing).toBe('running');
    expect(STATUS_TO_STATE.detecting_persons).toBe('running');
    expect(STATUS_TO_STATE.mapping).toBe('running');
    expect(STATUS_TO_STATE.forecasting).toBe('running');
    expect(STATUS_TO_STATE.synthesizing).toBe('running');
  });

  it('maps enriched to done', () => {
    expect(STATUS_TO_STATE.enriched).toBe('done');
  });

  it('maps failed to failed', () => {
    expect(STATUS_TO_STATE.failed).toBe('failed');
  });
});

describe('STATUS_BASELINE_FRACTION', () => {
  it('provides fractions that increase monotonically through the pipeline', () => {
    // Walk the DRAWN journey, then enriched. Listing the statuses by hand asserted the
    // Firebase shape: under the Supabase one forecasting/synthesizing are not drawn, they
    // share the last stage's band, and 'increases at every step' is then false for a
    // reason that is correct (GOO-553).
    const values = [
      ...ENTRY_STAGES.map((stage) => STATUS_BASELINE_FRACTION[stage.key]!),
      STATUS_BASELINE_FRACTION.enriched,
    ];
    for (let i = 1; i < values.length; i++) {
      expect(values[i]).toBeGreaterThan(values[i - 1]);
    }
  });

  it('maps enriched to 1', () => {
    expect(STATUS_BASELINE_FRACTION.enriched).toBe(1);
  });

  it('carries a fraction for every ENTRY_STAGES key', () => {
    for (const stage of ENTRY_STAGES) {
      expect(typeof STATUS_BASELINE_FRACTION[stage.key]).toBe('number');
    }
  });

  it('places each fraction inside its own stage band of the ENTRY_STAGES sequence', () => {
    // usePipelineJobs treats these as OVERALL progress and converts back to
    // within-stage progress. A fraction outside its own band clamps away, which
    // is exactly how the values silently went stale when 'transcribing' was
    // prepended without respacing the rest.
    const total = ENTRY_STAGES.length;
    ENTRY_STAGES.forEach((stage, index) => {
      const fraction = STATUS_BASELINE_FRACTION[stage.key];
      expect(fraction).toBeGreaterThanOrEqual(index / total);
      expect(fraction).toBeLessThan((index + 1) / total);
    });
  });

  it('converts to a usable within-stage progress the way usePipelineJobs does', () => {
    const total = ENTRY_STAGES.length;
    ENTRY_STAGES.forEach((stage, index) => {
      const stageProgress = STATUS_BASELINE_FRACTION[stage.key] * total - index;
      expect(stageProgress).toBeGreaterThanOrEqual(0);
      expect(stageProgress).toBeLessThan(1);
    });
  });
});

describe('isRunningStatus', () => {
  it('returns true for all processing statuses', () => {
    expect(isRunningStatus('received')).toBe(true);
    expect(isRunningStatus('cleaning')).toBe(true);
    expect(isRunningStatus('analyzing')).toBe(true);
    expect(isRunningStatus('mapping')).toBe(true);
    expect(isRunningStatus('synthesizing')).toBe(true);
  });

  it('returns false for terminal statuses', () => {
    expect(isRunningStatus('enriched')).toBe(false);
    expect(isRunningStatus('failed')).toBe(false);
  });

  it('returns false for unknown statuses', () => {
    expect(isRunningStatus('unknown')).toBe(false);
    expect(isRunningStatus('')).toBe(false);
  });

  it('maps transcribing to a running state with a live listener', () => {
    expect(STATUS_TO_STATE.transcribing).toBe('running');
    expect(isRunningStatus('transcribing')).toBe(true);
    expect(STATUS_BASELINE_FRACTION.transcribing).toBeLessThan(STATUS_BASELINE_FRACTION.received);
  });
});

describe('BACKEND_STAGE_NAME_TO_KEY', () => {
  it('maps each backend stage to a known ENTRY_STAGES key', () => {
    expect(BACKEND_STAGE_NAME_TO_KEY.cleanup).toBe('cleaning');
    expect(BACKEND_STAGE_NAME_TO_KEY.analyze).toBe('analyzing');
    expect(BACKEND_STAGE_NAME_TO_KEY.detect_persons).toBe('detecting_persons');
    expect(BACKEND_STAGE_NAME_TO_KEY.summarize_persons).toBe('detecting_persons');
    expect(BACKEND_STAGE_NAME_TO_KEY.map_relationships).toBe('mapping');
    expect(BACKEND_STAGE_NAME_TO_KEY.forecast).toBe('forecasting');
    expect(BACKEND_STAGE_NAME_TO_KEY.synthesize_memory).toBe('synthesizing');
    expect(BACKEND_STAGE_NAME_TO_KEY.embed_entry).toBe('synthesizing');
    expect(BACKEND_STAGE_NAME_TO_KEY.find_connections).toBe('synthesizing');
  });
});

describe('failedStageIndexFromError', () => {
  it('returns -1 when analysisError is undefined', () => {
    expect(failedStageIndexFromError(undefined)).toBe(-1);
  });

  it('returns -1 when analysisError is empty string', () => {
    expect(failedStageIndexFromError('')).toBe(-1);
  });

  it('returns -1 when analysisError does not match the prefix pattern', () => {
    expect(failedStageIndexFromError('something went wrong')).toBe(-1);
    expect(failedStageIndexFromError('no prefix here')).toBe(-1);
  });

  it('returns -1 for an unknown backend stage name', () => {
    expect(failedStageIndexFromError('unknown_stage: something failed')).toBe(-1);
  });

  it('returns the correct stage index for a known backend stage', () => {
    const idx = failedStageIndexFromError('cleanup: transcript was empty');
    expect(idx).toBeGreaterThanOrEqual(0);
    // cleanup → cleaning → index 2 in ENTRY_STAGES (transcribing, received, cleaning, ...)
    expect(idx).toBe(2);
  });

  it('returns the correct index for later pipeline stages', () => {
    expect(failedStageIndexFromError('analyze: model error')).toBe(3);
    // forecast/synthesize_memory map to stage keys the Supabase journey does not draw, so
    // their index is -1 there and a fixed number asserted one build's shape. Resolve it
    // through the same table the renderer uses.
    // A stage the build does not draw resolves to the LAST drawn stage rather than -1,
    // which usePipelineJobs would floor to 0 -- drawing a failure at the end of the
    // pipeline as a failure at 'Transcribing'.
    const expected = (key: string) => {
      const drawn = ENTRY_STAGES.findIndex((stage) => stage.key === key);
      return drawn >= 0 ? drawn : ENTRY_STAGES.length - 1;
    };
    expect(failedStageIndexFromError('forecast: timeout')).toBe(expected('forecasting'));
    expect(failedStageIndexFromError('synthesize_memory: embedding failed'))
      .toBe(expected('synthesizing'));
    // An unknown backend stage name is still -1: nothing to draw.
    expect(failedStageIndexFromError('teleport: nope')).toBe(-1);
  });

  it('handles stage names with underscores', () => {
    const idx = failedStageIndexFromError('detect_persons: no persons found');
    expect(idx).toBe(4);
  });
});

describe('stageLabelForStatus', () => {
  // GOO-428: the entry screen and the feed used to name the same stage
  // differently, because `journalStore.watchPipeline` carried its own
  // `displayName` table alongside the `gentle` copy in ENTRY_STAGES. These
  // tests exist so a stage added later cannot reintroduce that split: there is
  // one table, and every status the store treats as running must resolve
  // through it.
  it('resolves a running status to the same copy the feed renders', () => {
    expect(stageLabelForStatus('received')).toBe('Received');
    expect(stageLabelForStatus('cleaning')).toBe('Tidying the words');
    expect(stageLabelForStatus('analyzing')).toBe('Listening for parts');
    expect(stageLabelForStatus('detecting_persons')).toBe('Noticing who came up');
    expect(stageLabelForStatus('mapping')).toBe('Mapping relationships');
    expect(stageLabelForStatus('forecasting')).toBe('Sensing the shape');
    expect(stageLabelForStatus('synthesizing')).toBe('Weaving connections');
    expect(stageLabelForStatus('transcribing')).toBe('Transcribing');
  });

  it('returns exactly the ENTRY_STAGES copy for every stage, with no second table', () => {
    for (const stage of ENTRY_STAGES) {
      expect(stageLabelForStatus(stage.key)).toBe(stage.gentle);
    }
  });

  it('resolves every status the store treats as running', () => {
    const running = Object.keys(STATUS_TO_STATE).filter(isRunningStatus);
    expect(running.length).toBeGreaterThan(0);
    for (const status of running) {
      expect(stageLabelForStatus(status)).toBeDefined();
    }
  });

  it('returns undefined for terminal and unknown statuses', () => {
    // Terminal states are not stages — the entry screen renders its own copy
    // for them, so there is deliberately nothing to look up here.
    expect(stageLabelForStatus('enriched')).toBeUndefined();
    expect(stageLabelForStatus('failed')).toBeUndefined();
    expect(stageLabelForStatus('nonsense')).toBeUndefined();
  });
});

describe('legacy in-flight statuses (GOO-553 review)', () => {
  // App and worker deploy independently. A build whose Supabase journey no longer draws
  // forecasting/synthesizing still meets entries an older in-flight worker parked there.
  // Reporting those as failed is the worst available answer: the entry is fine, and the
  // user is told to act on it.
  it.each(['forecasting', 'synthesizing'])('treats %s as running, never failed', (status) => {
    expect(STATUS_TO_STATE[status]).toBe('running');
    expect(isRunningStatus(status)).toBe(true);
  });

  it('gives an undrawn status a late baseline rather than none', () => {
    for (const status of ['forecasting', 'synthesizing']) {
      const fraction = STATUS_BASELINE_FRACTION[status];
      expect(fraction).toBeGreaterThan(0);
      expect(fraction).toBeLessThanOrEqual(1);
    }
  });

  it('still names an undrawn status instead of rendering it blank', () => {
    expect(stageLabelForStatus('forecasting')).toBe('Sensing the shape');
    expect(stageLabelForStatus('synthesizing')).toBe('Weaving connections');
  });

  it('leaves genuinely unknown statuses unrecognized', () => {
    expect(STATUS_TO_STATE.teleporting).toBeUndefined();
    expect(stageLabelForStatus('teleporting')).toBeUndefined();
  });
});
