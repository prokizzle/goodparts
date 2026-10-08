import { useCallback, useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { Spacing } from '../../design-tokens/spacing';
import { ConsentToggleRow } from '../consent/ConsentToggleRow';
import { grantCollectionConsent } from '../../services/collectionConsentActions';
import {
  loadTranscriptionPreference,
  onTranscriptionPreferenceLanded,
} from '../../services/transcriptionPreference';
import { cloudConsentFor } from '../../services/transcriptionPreferenceState';
import {
  collectionRowCaption,
  collectionSwitchDisabled,
  collectionToggleOn,
} from './collectionConsentRowState';

interface CollectionConsentRowProps {
  /** The account the screen shows; the grant is recorded for it. */
  uid: string;
  /** A 'collection' withdrawal is in force for it; null while unknown (loading, or offline). */
  withdrawn: boolean | null;
  /** The screen is changing a withdrawal: hold the switch. */
  busy?: boolean;
  /** Turning off: the screen confirms and withdraws collection (it owns the withdrawal flow). */
  onTurnOff: () => void;
  /** Turning on landed: the screen re-reads the withdrawals and syncs the ledger. */
  onTurnedOn: () => void;
}

/**
 * Privacy & data's collection toggle (GOO-918), beside analytics. On: grantCollectionConsent with
 * channel app_settings, reinstating a withdrawal first. Off: the screen's withdrawal of
 * 'collection', which also forgets this device's grant. "Learn more" shows the full signed text.
 */
export function CollectionConsentRow({ uid, withdrawn, busy = false, onTurnOff, onTurnedOn }: CollectionConsentRowProps) {
  const [hasGrant, setHasGrant] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const refreshGrant = useCallback(async () => {
    setHasGrant(cloudConsentFor(await loadTranscriptionPreference(), uid) !== null);
  }, [uid]);

  useEffect(() => {
    void refreshGrant();
    return onTranscriptionPreferenceLanded(() => void refreshGrant());
  }, [refreshGrant]);

  const turnOn = async () => {
    setSaving(true);
    setFailed(false);
    const ok = await grantCollectionConsent(uid, 'app_settings', { withdrawn: withdrawn === true });
    setFailed(!ok);
    await refreshGrant();
    setSaving(false);
    if (ok) onTurnedOn();
  };

  const inputs = { hasGrant, withdrawn, failed };
  const on = collectionToggleOn(inputs);

  return (
    <ConsentToggleRow
      kind="collection"
      value={on}
      onValueChange={(next) => (next ? void turnOn() : onTurnOff())}
      disabled={collectionSwitchDisabled(inputs, saving || busy)}
      caption={collectionRowCaption(inputs)}
      captionTone={failed ? 'error' : 'secondary'}
      accessibilityHint={on ? 'Asks to withdraw collection for this account.' : 'Allows GoodParts to store and analyse your journal in the cloud.'}
      style={styles.row}
    />
  );
}

const styles = StyleSheet.create({
  row: { paddingTop: Spacing.lg },
});
