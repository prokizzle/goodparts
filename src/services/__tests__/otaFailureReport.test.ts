import { buildOtaFailureCapture, classifyOtaError, createOtaFailureTracker } from '../otaFailureReport';
import type { OtaBuildInfo } from '../otaFailureReport';

const BUILD: OtaBuildInfo = { channel: 'production', runtimeVersion: '349e1630', updateId: 'update-1' };
const OFFLINE = 'The Internet connection appears to be offline.';

describe('createOtaFailureTracker', () => {
  it('reports a phase that goes from no error to an error', () => {
    const track = createOtaFailureTracker();
    expect(track({ checkError: { message: OFFLINE } })).toEqual({
      appeared: [{ phase: 'check', message: OFFLINE }],
      reworded: [],
    });
  });

  it('stays quiet while the same failure keeps coming back', () => {
    const track = createOtaFailureTracker();
    track({ checkError: { message: OFFLINE } });
    for (let i = 0; i < 4; i += 1) {
      expect(track({ checkError: { message: OFFLINE } })).toEqual({ appeared: [], reworded: [] });
    }
  });

  it('treats new wording of a failure that never cleared as the same outage', () => {
    // Android words one outage differently from the launch check and from a JS check.
    const track = createOtaFailureTracker();
    track({ checkError: { message: 'Failed to download new update: Unable to resolve host' } });
    expect(track({ checkError: { message: 'Unable to resolve host' } })).toEqual({
      appeared: [],
      reworded: [{ phase: 'check', message: 'Unable to resolve host' }],
    });
  });

  it('re-arms once a success clears the failure', () => {
    const track = createOtaFailureTracker();
    track({ checkError: { message: OFFLINE } });
    track({});
    expect(track({ checkError: { message: OFFLINE } }).appeared).toHaveLength(1);
  });

  it('tracks the two phases independently', () => {
    const track = createOtaFailureTracker();
    track({ checkError: { message: OFFLINE } });
    expect(track({ checkError: { message: OFFLINE }, downloadError: { message: OFFLINE } }).appeared).toEqual([
      { phase: 'download', message: OFFLINE },
    ]);
  });

  it('counts an error without a usable message, and ignores null like absent', () => {
    const track = createOtaFailureTracker();
    expect(track({ checkError: null, downloadError: null }).appeared).toEqual([]);
    expect(track({ checkError: { message: '' }, downloadError: {} as { message?: string } }).appeared).toEqual([
      { phase: 'check', message: 'unknown' },
      { phase: 'download', message: 'unknown' },
    ]);
  });
});

describe('classifyOtaError', () => {
  it.each([
    [OFFLINE],
    ['The request timed out.'],
    ['The network connection was lost.'],
    ['A server with the specified hostname could not be found.'],
    ['Could not connect to the server.'],
    ['Unable to resolve host "u.expo.dev": No address associated with hostname'],
    ['java.net.UnknownHostException: u.expo.dev'],
    ['java.net.SocketTimeoutException: timeout'],
    ['java.net.ConnectException: Failed to connect to u.expo.dev/104.18.0.1:443'],
    ['Error Domain=NSURLErrorDomain Code=-1001'],
  ])('reads %p as a network failure', (message) => {
    expect(classifyOtaError(message)).toBe('network');
  });

  it.each([['HTTP 503'], ['status code: 404'], ['Manifest request failed with status 500 Internal Server Error']])(
    'reads %p as an HTTP error status',
    (message) => {
      expect(classifyOtaError(message)).toBe('http');
    },
  );

  it('reads a status code ahead of a word that sounds like a timeout', () => {
    expect(classifyOtaError('HTTP 504 gateway timeout')).toBe('http');
  });

  it('reads anything else as other', () => {
    expect(classifyOtaError('Code signing verification failed')).toBe('other');
    expect(classifyOtaError('unknown')).toBe('other');
  });
});

describe('buildOtaFailureCapture', () => {
  it('builds a warning fingerprinted by phase and error kind', () => {
    expect(buildOtaFailureCapture({ phase: 'check', message: 'HTTP 503' }, BUILD)).toEqual({
      message: 'OTA update check failed',
      context: {
        level: 'warning',
        tags: { module: 'ota', phase: 'check', error_kind: 'http', channel: 'production', runtime_version: '349e1630' },
        extra: { error_message: 'HTTP 503', update_id: 'update-1' },
        fingerprint: ['ota-update-failed', 'check', 'http'],
      },
    });
  });

  it('names the download phase and tags a build with no channel, runtime version or update id', () => {
    const capture = buildOtaFailureCapture(
      { phase: 'download', message: OFFLINE },
      { channel: null, runtimeVersion: null, updateId: null },
    );
    expect(capture.message).toBe('OTA update download failed');
    expect(capture.context.tags).toMatchObject({ channel: 'none', runtime_version: 'none', error_kind: 'network' });
    expect(capture.context.extra.update_id).toBeNull();
    expect(capture.context.fingerprint).toEqual(['ota-update-failed', 'download', 'network']);
  });
});
