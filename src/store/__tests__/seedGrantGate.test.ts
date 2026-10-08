const mockLanded = jest.fn();
jest.mock('../../services/transcriptionPreference', () => ({
  onTranscriptionPreferenceLanded: (...a: unknown[]) => mockLanded(...a),
}));

type Gate = typeof import('../seedGrantGate');

function freshGate(): Gate {
  let gate!: Gate;
  jest.isolateModules(() => {
    gate = require('../seedGrantGate');
  });
  return gate;
}

beforeEach(() => {
  jest.clearAllMocks();
});

it('retries the seed once, on the next preference write that lands, then stops listening', () => {
  const unsubscribe = jest.fn();
  let landed!: () => void;
  mockLanded.mockImplementation((listener: () => void) => {
    landed = listener;
    return unsubscribe;
  });
  const retry = jest.fn().mockResolvedValue(undefined);
  const gate = freshGate();

  gate.deferSeedUntilGranted(retry);
  expect(retry).not.toHaveBeenCalled();
  landed();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  expect(retry).toHaveBeenCalledTimes(1);
});

it('holds one listener however often the seed is deferred, and listens again after it fired', () => {
  let landed!: () => void;
  mockLanded.mockImplementation((listener: () => void) => {
    landed = listener;
    return jest.fn();
  });
  const retry = jest.fn().mockResolvedValue(undefined);
  const gate = freshGate();

  gate.deferSeedUntilGranted(retry);
  gate.deferSeedUntilGranted(retry);
  expect(mockLanded).toHaveBeenCalledTimes(1);
  landed();
  gate.deferSeedUntilGranted(retry);
  expect(mockLanded).toHaveBeenCalledTimes(2);
});
