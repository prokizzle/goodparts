import {
  collectionRowCaption,
  collectionSwitchDisabled,
  collectionToggleOn,
  type CollectionRowInputs,
} from '../collectionConsentRowState';

const inputs = (over: Partial<CollectionRowInputs> = {}): CollectionRowInputs => ({
  hasGrant: true,
  withdrawn: false,
  failed: false,
  ...over,
});

describe('collectionToggleOn', () => {
  it('is on only with this account’s device grant and no withdrawal in force', () => {
    expect(collectionToggleOn(inputs())).toBe(true);
    expect(collectionToggleOn(inputs({ hasGrant: false }))).toBe(false);
    expect(collectionToggleOn(inputs({ withdrawn: true }))).toBe(false);
  });

  it('follows the device grant while the withdrawals are unknown', () => {
    expect(collectionToggleOn(inputs({ withdrawn: null }))).toBe(true);
    expect(collectionToggleOn(inputs({ withdrawn: null, hasGrant: false }))).toBe(false);
  });
});

describe('collectionSwitchDisabled', () => {
  it('holds the switch while a change is saved', () => {
    expect(collectionSwitchDisabled(inputs(), true)).toBe(true);
    expect(collectionSwitchDisabled(inputs(), false)).toBe(false);
  });

  it('can be turned on under a withdrawal (it reinstates), and off while unknown, but not on while unknown', () => {
    expect(collectionSwitchDisabled(inputs({ withdrawn: true }), false)).toBe(false);
    expect(collectionSwitchDisabled(inputs({ withdrawn: null }), false)).toBe(false);
    expect(collectionSwitchDisabled(inputs({ withdrawn: null, hasGrant: false }), false)).toBe(true);
  });
});

describe('collectionRowCaption', () => {
  it.each([
    [inputs({ failed: true }), 'Couldn’t turn that on. Check your connection and try again.'],
    [inputs({ withdrawn: true }), 'Off while your withdrawal is in force. Turning it on restores collection.'],
    [inputs({ withdrawn: null, hasGrant: false }), 'Off. You can turn it on once your account controls load.'],
    [inputs({ hasGrant: false }), 'Off. Nothing new from this phone is stored or analysed in the cloud.'],
    [inputs(), 'On. Your entries are stored and analysed in the cloud.'],
  ])('says what the row means: %#', (state, caption) => {
    expect(collectionRowCaption(state)).toBe(caption);
  });
});
