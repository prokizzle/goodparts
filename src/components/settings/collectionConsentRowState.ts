/**
 * What the Privacy & data collection toggle shows (GOO-918), pure.
 *
 * On means this account holds a device grant for the current cloud disclosure and no 'collection'
 * withdrawal is in force: the same two facts the send gate reads. Turning it off is a withdrawal,
 * which needs the network and is offered even while the withdrawals are unknown. Turning it on
 * under a withdrawal reinstates first, so it waits until the withdrawals are known.
 */
export interface CollectionRowInputs {
  /** This account holds a device grant for the current disclosure. */
  readonly hasGrant: boolean;
  /** A 'collection' withdrawal is in force; null while it is loading or could not be read. */
  readonly withdrawn: boolean | null;
  /** The last attempt to turn it on failed. */
  readonly failed: boolean;
}

export function collectionToggleOn({ hasGrant, withdrawn }: CollectionRowInputs): boolean {
  return hasGrant && withdrawn !== true;
}

export function collectionSwitchDisabled(inputs: CollectionRowInputs, busy: boolean): boolean {
  if (busy) return true;
  return inputs.withdrawn === null && !collectionToggleOn(inputs);
}

export function collectionRowCaption(inputs: CollectionRowInputs): string {
  if (inputs.failed) return 'Couldn’t turn that on. Check your connection and try again.';
  if (inputs.withdrawn === true) return 'Off while your withdrawal is in force. Turning it on restores collection.';
  if (collectionToggleOn(inputs)) return 'On. Your entries are stored and analysed in the cloud.';
  return inputs.withdrawn === null
    ? 'Off. You can turn it on once your account controls load.'
    : 'Off. Nothing new from this phone is stored or analysed in the cloud.';
}
