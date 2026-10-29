import { useEffect, useRef } from 'react';
import {
  AccessibilityInfo,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type TextInstance,
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { addAppBreadcrumb } from '../../services/sentry';
import { SECURITY_NOTICE_COPY, safeNoticeUrl } from '../../services/securityNoticeCopy';
import {
  SECURITY_NOTICE_ACTION_MAX_FONT_SCALE,
  securityNoticeTextMaxHeight,
} from '../../services/securityNoticeLayout';
import type { SecurityNoticeAckStatus } from '../../services/securityNoticeState';
import type { SecurityNotice } from '../../supabase/securityNoticeRpc';

interface Props {
  notice: SecurityNotice;
  ack: SecurityNoticeAckStatus;
  onAcknowledge: () => void;
  /** The safe-area top the banner takes over from the screens below it. */
  topInset: number;
  /**
   * A take is live or a recording-owned modal is up: hold the focus move until it is not, so a
   * screen reader is not pulled to a banner hidden under the modal or interrupted mid-take.
   */
  quiet: boolean;
}

/**
 * The in-app security notice (GOO-913). Plain text, at the top of every screen, until the account
 * acknowledges it. There is no close control and no gesture, and it is not a Modal, so Android's
 * back button navigates as usual and never dismisses it. Severity does not change it: every
 * notice is shown the same, conspicuous way: a fixed "Security notice" label and a leading edge in
 * the error tone.
 *
 * Layout (securityNoticeLayout): the label, title, body and failure line scroll together inside
 * half the window; the action row sits below the scroll, its text growth capped, so "I’ve read
 * this" is always on screen at any Dynamic Type size.
 */
export function SecurityNoticeBanner({ notice, ack, onAcknowledge, topInset, quiet }: Props) {
  const { colors, type } = useTheme();
  const { height } = useWindowDimensions();
  const titleRef = useRef<TextInstance>(null);
  const focusedId = useRef<number | null>(null);
  const link = safeNoticeUrl(notice.url);
  const sending = ack === 'sending';

  // Focus moves to the title once per notice (VoiceOver and TalkBack read it there; a separate
  // announcement would read it twice, or be cut off by the move), and not while a take or a
  // recording modal holds the screen.
  useEffect(() => {
    if (quiet || focusedId.current === notice.id || !titleRef.current) return;
    focusedId.current = notice.id;
    AccessibilityInfo.sendAccessibilityEvent(titleRef.current, 'focus');
  }, [notice.id, quiet]);

  const openLink = () => {
    if (!link) return;
    Linking.openURL(link).catch((e: unknown) => {
      addAppBreadcrumb('security-notice', 'could not open notice link', {
        error: e instanceof Error ? e.message : String(e),
      }, 'warning');
    });
  };

  return (
    <View
      testID="security-notice-banner"
      style={[
        styles.banner,
        { paddingTop: topInset + Spacing.md, backgroundColor: colors.surfaceFloating, borderColor: colors.hairlineStrong },
      ]}
    >
      <View style={[styles.edge, { borderLeftColor: colors.errorText }]}>
        <ScrollView
          testID="security-notice-text"
          style={[styles.text, { maxHeight: securityNoticeTextMaxHeight({ windowHeight: height, topInset }) }]}
        >
          <Text
            maxFontSizeMultiplier={SECURITY_NOTICE_ACTION_MAX_FONT_SCALE}
            style={[type.footnote, styles.label, { color: colors.errorText }]}
          >
            {SECURITY_NOTICE_COPY.label}
          </Text>
          <Text ref={titleRef} accessibilityRole="header" style={[type.headline, { color: colors.textPrimary }]}>
            {notice.title}
          </Text>
          <Text selectable style={[type.body, styles.body, { color: colors.textPrimary }]}>
            {notice.body}
          </Text>
          {ack === 'failed' ? (
            <Text
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={[type.footnote, styles.error, { color: colors.errorText }]}
            >
              {SECURITY_NOTICE_COPY.ackFailed}
            </Text>
          ) : null}
        </ScrollView>
      </View>
      <View testID="security-notice-actions" style={styles.actions}>
        {link ? (
          <Pressable accessibilityRole="link" onPress={openLink} style={styles.link} hitSlop={Spacing.sm}>
            <Text
              maxFontSizeMultiplier={SECURITY_NOTICE_ACTION_MAX_FONT_SCALE}
              style={[type.subheadline, styles.linkLabel, { color: colors.accentText }]}
            >
              {SECURITY_NOTICE_COPY.readFullNotice}
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityHint={SECURITY_NOTICE_COPY.ackHint}
          accessibilityState={{ busy: sending, disabled: sending }}
          disabled={sending}
          onPress={onAcknowledge}
          style={({ pressed }) => [
            styles.ack,
            { backgroundColor: colors.primary, opacity: pressed || sending ? 0.8 : 1 },
          ]}
        >
          <Text
            maxFontSizeMultiplier={SECURITY_NOTICE_ACTION_MAX_FONT_SCALE}
            style={[type.headline, { color: colors.textOnPrimary }]}
          >
            {SECURITY_NOTICE_COPY.ackLabel}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    paddingHorizontal: Spacing.screenHorizontal,
    paddingBottom: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  edge: { borderLeftWidth: 4, paddingLeft: Spacing.md },
  text: { flexGrow: 0 },
  label: { fontFamily: FontFamilies.sansBold, marginBottom: Spacing.xs },
  body: { marginTop: Spacing.sm },
  error: { marginTop: Spacing.sm },
  actions: {
    marginTop: Spacing.md,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: Spacing.md,
  },
  link: { minHeight: HitTarget, justifyContent: 'center' },
  linkLabel: { fontFamily: FontFamilies.sansBold },
  ack: {
    minHeight: HitTarget,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
