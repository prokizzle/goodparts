import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { SettingsRow } from './SettingsRow';
import { loadNoticeContact } from '../../supabase/journal';
import { LEGAL_NOTICES_ROW_LABEL, LEGAL_NOTICES_ROW_NOT_SET } from '../../services/legalNoticesCopy';

/**
 * The Privacy screen's row for where legal notices go (GOO-914): the address, or "Not set", read
 * again each time the screen comes back into view. Until the read answers, or if it fails, the row
 * shows no subtitle rather than one it does not know.
 */
export function LegalNoticesRow({ uid }: { uid: string }) {
  const router = useRouter();
  const [subtitle, setSubtitle] = useState<string | undefined>(undefined);

  useFocusEffect(useCallback(() => {
    let live = true;
    loadNoticeContact(uid)
      .then((contact) => {
        if (live) setSubtitle(contact?.email ?? LEGAL_NOTICES_ROW_NOT_SET);
      })
      .catch(() => {
        if (live) setSubtitle(undefined);
      });
    return () => {
      live = false;
    };
  }, [uid]));

  return (
    <SettingsRow
      title={LEGAL_NOTICES_ROW_LABEL}
      subtitle={subtitle}
      last
      onPress={() => router.push('/settings/legal-notices')}
    />
  );
}
