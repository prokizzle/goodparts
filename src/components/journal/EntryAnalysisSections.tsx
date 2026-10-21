import { StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import { type RoleKey } from '../../design-tokens/colors';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { HitTarget, Spacing, hitSlopToReach } from '../../design-tokens/spacing';
import { Typography } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { InlineError, PartChip, SectionHead, SkeletonRows, SurfaceCard } from '../primitives';
import type { EntryReflectionCard } from './entryReflectionCard';

export type EntryPart = {
  partId: string;
  name: string;
  roleCategory: string;
  quote: string | null;
  sentiment: number | null;
};

export type EntryPerson = { personId: string | null; name: string; context: string | null };

interface EntryAnalysisSectionsProps {
  isEnriched: boolean;
  mood: string | undefined;
  themes: string[];
  reflectionCard: EntryReflectionCard | null;
  parts: EntryPart[];
  persons: EntryPerson[];
  partsStatus: 'loading' | 'error' | 'ready';
  retryParts: () => void;
  onSeeParts: () => void;
  onOpenPart: (partId: string) => void;
  sectionStyle: StyleProp<ViewStyle>;
}

export function EntryAnalysisSections({
  isEnriched,
  mood,
  themes,
  reflectionCard,
  parts,
  persons,
  partsStatus,
  retryParts,
  onSeeParts,
  onOpenPart,
  sectionStyle,
}: EntryAnalysisSectionsProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);

  return (
    <>
      {isEnriched && (mood || themes.length > 0) && (
        <>
          <SectionHead title="The feel" style={sectionStyle} />
          <View style={styles.chipWrap}>
            {/* GOO-438: chip tone paints the chip's label text — accentDeep
                measured 2.82:1 on the light surface, so the mood chip moves
                to accentText. Themes stay neutral so the view carries one
                accent hue; the label carries the meaning. */}
            {mood && <PartChip label={mood} tone={colors.accentText} />}
            {themes.map((theme) => (
              <PartChip key={theme} label={theme} tone={colors.textSecondary} />
            ))}
          </View>
        </>
      )}

      {isEnriched && reflectionCard && (
        <>
          <SectionHead title={reflectionCard.title} style={sectionStyle} />
          <SurfaceCard style={styles.card}>
            <Text style={type.body}>{reflectionCard.text}</Text>
          </SurfaceCard>
        </>
      )}

      {isEnriched && (
        <>
          <SectionHead title="Parts that showed up" style={sectionStyle} />
          {partsStatus === 'loading' ? (
            <SkeletonRows count={2} style={styles.partsLoading} />
          ) : partsStatus === 'error' ? (
            <InlineError
              message="Couldn’t load the parts and people for this entry."
              onRetry={retryParts}
            />
          ) : parts.length === 0 ? (
            <View style={styles.partsEmpty}>
              <Text style={type.subheadline}>No parts surfaced in this entry.</Text>
              <TouchableOpacity
                activeOpacity={ActiveOpacity}
                onPress={onSeeParts}
                style={styles.emptyAction}
                accessibilityRole="button"
              >
                <Text style={styles.emptyActionText}>See all your parts</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.partList}>
              {parts.map((part, index) => (
                <View key={`${part.partId}-${index}`} style={styles.partRow}>
                  <TouchableOpacity
                    activeOpacity={ActiveOpacity}
                    onPress={() => onOpenPart(part.partId)}
                    accessibilityRole="button"
                    accessibilityLabel={`Open the ${part.name} part`}
                    style={styles.partChipTouch}
                    hitSlop={PART_CHIP_SLOP}
                  >
                    <PartChip role={part.roleCategory as RoleKey} label={part.name} />
                  </TouchableOpacity>
                  {part.quote ? <Text style={styles.quote}>{`“${part.quote}”`}</Text> : null}
                </View>
              ))}
            </View>
          )}
        </>
      )}

      {isEnriched && persons.length > 0 && (
        <>
          <SectionHead title="People & places" style={sectionStyle} />
          <View style={styles.partList}>
            {persons.map((person, index) => (
              <View key={person.personId ?? `${person.name}-${index}`} style={styles.personRow}>
                <Text style={styles.personName}>{person.name}</Text>
                {person.context ? (
                  <Text style={styles.personContext}>{person.context}</Text>
                ) : null}
              </View>
            ))}
          </View>
        </>
      )}
    </>
  );
}

// Width is content-driven but a chip (padding + dot + a short part name) is credibly
// >= 44, so it gets zero horizontal slop; only the 24pt visual height needs extending.
// Width floor 36, not HitTarget: part names are user-editable down to 1-2
// characters, and a 2-char chip measures ~35-42pt — narrower than the chrome
// suggests. 4pt/side of horizontal slop covers the short-name case.
const PART_CHIP_SLOP = hitSlopToReach(36, 24);

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    card: { padding: Spacing.cardPadding },
    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
    partsLoading: { paddingVertical: Spacing.md },
    partsEmpty: { marginTop: Spacing.xs, alignItems: 'flex-start' },
    emptyAction: { minHeight: HitTarget, justifyContent: 'center' },
    emptyActionText: { fontFamily: Typography.headline.fontFamily, fontSize: 14, color: colors.accentText },
    partList: { gap: Spacing.md },
    partRow: { gap: Spacing.xs, alignItems: 'flex-start' },
    // partRow is full-width (stretched in partList), so capping the tap target at
    // 100% gives the chip a definite width to wrap a long part name against
    // instead of letting it overflow on one line.
    partChipTouch: { maxWidth: '100%' },
    quote: {
      fontFamily: Typography.body.fontFamily,
      fontSize: 14,
      lineHeight: 20,
      fontStyle: 'italic',
      color: colors.textSecondary,
      paddingLeft: Spacing.xs,
    },
    personRow: { gap: 2 },
    personName: { fontFamily: Typography.headline.fontFamily, fontSize: 15, color: colors.textPrimary },
    personContext: { fontFamily: Typography.body.fontFamily, fontSize: 13, lineHeight: 19, color: colors.textSecondary },
  });
