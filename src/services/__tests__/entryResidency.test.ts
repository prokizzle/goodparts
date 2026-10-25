/** The lines of "Where this entry lives" (GOO-596): which approved line each re-read fact earns. */
import { ENTRY_RESIDENCY_COPY as COPY } from '../../components/journal/entryResidencyCopy';
import {
  ROUTE_REPORTED_SINCE,
  entryResidencyView,
  formatResidencyTime,
  formatResidencyWhen,
  parseEntryResidency,
  reportedRouteFor,
  type EntryResidencyFacts,
} from '../entryResidency';

const raw = (overrides: Record<string, unknown> = {}, audio: Record<string, unknown> = {}) => ({
  entry_id: 'e1',
  found: true,
  checked_at: '2026-10-25T09:41:00Z',
  source: 'take',
  deleting: false,
  transcript: { stored: true, sealed: true },
  audio: {
    route: null,
    spoken: true,
    uploaded: false,
    in_flight: false,
    in_bucket: false,
    handed_off_at: null,
    deleted_at: null,
    ...audio,
  },
  analysis: [{ provider: 'bedrock', region: 'us-east-1' }],
  ...overrides,
});

const AFTER = new Date(ROUTE_REPORTED_SINCE.getTime() + 60_000);
const BEFORE = new Date(ROUTE_REPORTED_SINCE.getTime() - 60_000);

function lines(facts: EntryResidencyFacts | null, opts: { createdAt?: Date; localCopy?: boolean } = {}) {
  return entryResidencyView({
    facts,
    createdAt: 'createdAt' in opts ? opts.createdAt : AFTER,
    localCopy: opts.localCopy ?? false,
    formatWhen: (at) => `W(${at.toISOString()})`,
    formatTime: (at) => `T(${at.toISOString()})`,
  });
}

const parsed = (o?: Record<string, unknown>, a?: Record<string, unknown>) => {
  const facts = parseEntryResidency(raw(o, a));
  if (!facts) throw new Error('fixture did not parse');
  return facts;
};

describe('parseEntryResidency', () => {
  it('reads every fact of a found entry', () => {
    expect(parsed({}, { handed_off_at: '2026-10-25T09:00:00Z' })).toEqual({
      checkedAt: new Date('2026-10-25T09:41:00Z'),
      source: 'take',
      transcript: { stored: true, sealed: true },
      audio: {
        route: null,
        spoken: true,
        uploaded: false,
        inFlight: false,
        inBucket: false,
        handedOffAt: new Date('2026-10-25T09:00:00Z'),
        deletedAt: null,
      },
      analysis: [{ provider: 'bedrock', region: 'us-east-1' }],
    });
  });

  it('reads a database before the spoken field as unknown, never as false', () => {
    const { spoken: _dropped, ...audio } = raw().audio;
    expect(parseEntryResidency({ ...raw(), audio })?.audio.spoken).toBeUndefined();
  });

  it('reads a missing source as none', () => {
    const { source: _dropped, ...rest } = raw();
    expect(parseEntryResidency(rest)?.source).toBeNull();
  });

  it.each([
    ['nothing', null],
    ['an array', [raw()]],
    ['a not-found answer', { entry_id: 'e1', found: false, checked_at: '2026-10-25T09:41:00Z' }],
    ['no check time', raw({ checked_at: null })],
    ['an unreadable check time', raw({ checked_at: 'soon' })],
    ['no transcript', raw({ transcript: null })],
    ['a transcript without sealed', raw({ transcript: { stored: true } })],
    ['a transcript with an unreadable stored', raw({ transcript: { stored: 'yes', sealed: true } })],
    ['no audio', raw({ audio: null })],
    ['an unknown route', raw({}, { route: 'somewhere' })],
    ['an unreadable hand-off time', raw({}, { handed_off_at: 42 })],
    ['an unreadable delete time', raw({}, { deleted_at: 'never' })],
    ['an unreadable upload flag', raw({}, { uploaded: 'no' })],
    ['an unreadable in-flight flag', raw({}, { in_flight: null })],
    ['an unreadable bucket flag', raw({}, { in_bucket: 1 })],
    ['a missing bucket flag', raw({}, { in_bucket: undefined })],
    ['no analysis list', raw({ analysis: {} })],
    ['an unreadable analysis row', raw({ analysis: [{ provider: 7, region: null }] })],
    ['an analysis row that is not an object', raw({ analysis: ['bedrock'] })],
    ['an unreadable region', raw({ analysis: [{ provider: 'bedrock', region: 1 }] })],
    ['an unreadable source', raw({ source: 3 })],
  ])('reads %s as no answer', (_label, value) => {
    expect(parseEntryResidency(value)).toBeNull();
  });
});

describe('entryResidencyView', () => {
  it('shows every line unchecked, with no check time, when there is no answer', () => {
    expect(lines(null)).toEqual({
      lines: [COPY.transcriptUnchecked, COPY.recordingUnchecked, COPY.analysisUnchecked],
      footer: null,
    });
  });

  it('still names a local copy when there is no answer', () => {
    expect(lines(null, { localCopy: true }).lines).toContain(COPY.localCopy);
  });

  it('ends with when it was checked and the backups line', () => {
    expect(lines(parsed()).footer).toBe(COPY.footer('T(2026-10-25T09:41:00.000Z)'));
  });

  describe('transcript', () => {
    it.each([
      [{ stored: true, sealed: true }, [COPY.transcriptEncrypted]],
      [{ stored: true, sealed: false }, [COPY.transcriptStored]],
      [{ stored: false, sealed: false }, []],
    ])('%j reads as %j', (transcript, expected) => {
      const shown = lines(parsed({ transcript })).lines;
      expect(shown.filter((l) => l.startsWith('Transcript'))).toEqual(expected);
    });
  });

  describe('recording', () => {
    const recording = (o: Record<string, unknown>, a: Record<string, unknown>, opts?: { createdAt?: Date }) =>
      lines(parsed(o, a), opts).lines.filter((l) => !l.startsWith('Transcript') && !l.startsWith('Analysis'));

    it('a take the phone transcribed itself says so, as the phone reported it', () => {
      expect(recording({}, { route: 'device_whisper' })).toEqual([COPY.recordingOnPhone]);
    });

    it('a take sent to AssemblyAI from the phone says so, then the provider sentence', () => {
      expect(recording({}, { route: 'assemblyai_eu_direct' })).toEqual([COPY.recordingDirect, COPY.providerDisclosure]);
    });

    it('an upload still in flight is waiting to be transcribed', () => {
      expect(recording({}, { route: 'assemblyai_eu_upload', uploaded: true, in_flight: true, in_bucket: true })).toEqual([
        COPY.recordingWaiting,
      ]);
    });

    it('an upload still in the bucket says so, whatever the stored times say', () => {
      expect(
        recording({}, {
          route: 'assemblyai_eu_upload',
          uploaded: true,
          in_bucket: true,
          handed_off_at: '2026-10-25T09:00:00Z',
          deleted_at: '2026-10-25T09:01:00Z',
        }),
      ).toEqual([COPY.recordingStillStored]);
    });

    it('an upload is deleted only when the stored time and the re-read agree', () => {
      expect(
        recording({}, {
          route: 'assemblyai_eu_upload',
          uploaded: true,
          handed_off_at: '2026-10-25T09:00:00Z',
          deleted_at: '2026-10-25T09:01:00Z',
        }),
      ).toEqual([
        COPY.recordingDeleted('W(2026-10-25T09:00:00.000Z)', 'W(2026-10-25T09:01:00.000Z)'),
        COPY.providerDisclosure,
      ]);
    });

    it('an upload gone with no delete time says only what the re-read saw', () => {
      expect(recording({}, { route: 'assemblyai_eu_upload', uploaded: true, handed_off_at: '2026-10-25T09:00:00Z' })).toEqual([
        COPY.recordingGoneUntimed('W(2026-10-25T09:00:00.000Z)'),
        COPY.providerDisclosure,
      ]);
    });

    it('an upload that could not be looked up is unknown, never deleted and never gone', () => {
      const facts = {
        route: 'assemblyai_eu_upload',
        uploaded: true,
        in_bucket: null,
        handed_off_at: '2026-10-25T09:00:00Z',
        deleted_at: '2026-10-25T09:01:00Z',
      };
      expect(recording({}, facts, { createdAt: BEFORE })).toEqual([COPY.recordingOlder]);
      expect(recording({}, { uploaded: true, in_bucket: null, handed_off_at: '2026-10-25T09:00:00Z' })).toEqual([
        COPY.recordingUnknown,
      ]);
    });

    it('an upload with no recorded route still reads from its upload facts', () => {
      expect(recording({}, { uploaded: true, in_flight: true })).toEqual([COPY.recordingWaiting]);
    });

    it('an upload with no hand-off time is unknown, never deleted', () => {
      expect(recording({}, { route: 'assemblyai_eu_upload', uploaded: true }, { createdAt: BEFORE })).toEqual([
        COPY.recordingOlder,
      ]);
    });

    it('a spoken take with no route from before routes were reported is older than these records', () => {
      expect(recording({}, {}, { createdAt: BEFORE })).toEqual([COPY.recordingOlder]);
    });

    it('a spoken take with no route from after that is only unknown: its report was lost', () => {
      expect(recording({}, {}, { createdAt: AFTER })).toEqual([COPY.recordingUnknown]);
    });

    it('a take with no creation time is only unknown', () => {
      expect(recording({}, {}, { createdAt: undefined })).toEqual([COPY.recordingUnknown]);
    });

    it('a database before the spoken field reads a route-less take as unknown', () => {
      const facts = { ...parsed(), audio: { ...parsed().audio, spoken: undefined } };
      expect(lines(facts).lines).toContain(COPY.recordingUnknown);
    });

    it('a typed entry has no recording', () => {
      expect(recording({}, { spoken: false })).toEqual([COPY.noRecording]);
    });

    it('an imported entry has no recording', () => {
      expect(recording({ source: 'import' }, {})).toEqual([COPY.noRecording]);
    });

    it('a local copy follows the recording line', () => {
      expect(lines(parsed({}, { route: 'device_whisper' }), { localCopy: true }).lines).toEqual([
        COPY.transcriptEncrypted,
        COPY.recordingOnPhone,
        COPY.localCopy,
        COPY.analysisBy('Amazon Bedrock', 'US East'),
      ]);
    });
  });

  describe('analysis', () => {
    const analysis = (rows: unknown[]) => lines(parsed({ analysis: rows })).lines.filter((l) => l.startsWith('Analysis'));

    it('names Bedrock and its region', () => {
      expect(analysis([{ provider: 'bedrock', region: 'us-east-1' }])).toEqual(['Analysis: by Amazon Bedrock (US East).']);
    });

    it('a provider with no recorded region is region unknown', () => {
      expect(analysis([{ provider: 'bedrock', region: null }])).toEqual(['Analysis: by Amazon Bedrock, region unknown.']);
    });

    it('an unmapped provider or region is an earlier provider, region unknown', () => {
      expect(analysis([{ provider: 'openrouter', region: 'eu-west-1' }, { provider: null, region: null }])).toEqual([
        'Analysis: by an earlier provider, region unknown.',
      ]);
    });

    it('no record says so, and never "not analysed"', () => {
      expect(analysis([])).toEqual([COPY.analysisNone]);
    });
  });
});

describe('formatters', () => {
  it('formats a time and a date-time as non-empty text', () => {
    const at = new Date('2026-10-25T09:41:00Z');
    expect(formatResidencyWhen(at)).toEqual(expect.any(String));
    expect(formatResidencyTime(at).length).toBeGreaterThan(0);
  });
});

describe('reportedRouteFor', () => {
  it.each([
    ['whisperOnDevice', 'device_whisper'],
    ['cloudAssemblyAI', 'assemblyai_eu_direct'],
    ['speechAnalyzerOnDevice', null],
  ])('%s reports %s', (id, route) => {
    expect(reportedRouteFor(id)).toBe(route);
  });
});
