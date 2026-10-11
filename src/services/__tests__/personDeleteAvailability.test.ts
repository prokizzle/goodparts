import {
  PersonDeleteUnavailableError,
  isPersonDeleteUnavailable,
  markPersonDeleteUnavailable,
} from '../personDeleteAvailability';

describe('personDeleteAvailability', () => {
  it('offers the person delete until a call finds the function missing, then hides it for the run', () => {
    expect(isPersonDeleteUnavailable()).toBe(false);
    markPersonDeleteUnavailable();
    expect(isPersonDeleteUnavailable()).toBe(true);
  });

  it('names its error, so a caller can tell it from a failed delete', () => {
    const error = new PersonDeleteUnavailableError();
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('PersonDeleteUnavailableError');
    expect(error.message).toBe('delete_person is not deployed');
  });
});
