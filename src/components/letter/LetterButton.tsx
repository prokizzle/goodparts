import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { USE_SUPABASE } from '../../supabase/config';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { LETTER_COPY, LETTER_LABELS } from './letterCopy';

type LetterButtonProps =
  | { kind: 'part'; partId: string; name: string }
  | { kind: 'person'; personId: string; name: string };

/**
 * "Write a letter" on part and person detail (GOO-787): opens the letter already addressed to this
 * part or person. VisitButton's neutral pill, so Reflect keeps the view's one accent. The name
 * travels with the link, because the store holds only the top parts and a detail screen can show
 * any. Hidden on the Firebase fallback, which has no letter door.
 */
export function LetterButton(props: LetterButtonProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const router = useRouter();
  if (!USE_SUPABASE) return null;
  const params =
    props.kind === 'part'
      ? { kind: 'to_part', partId: props.partId, partName: props.name }
      : { kind: 'to_person', personId: props.personId, personName: props.name };
  return (
    <TouchableOpacity
      activeOpacity={ActiveOpacity}
      onPress={() => router.push({ pathname: '/letter', params })}
      style={styles.button}
      accessibilityRole="button"
      accessibilityLabel={LETTER_LABELS.writeTo(props.name)}
      accessibilityHint={props.kind === 'part' ? LETTER_COPY.writePartHint : LETTER_COPY.writePersonHint}
    >
      <GoodPartsIcon name="pencil" size={15} color={colors.textSecondary} />
      <Text style={[type.subheadline, styles.label]}>{LETTER_COPY.writeAction}</Text>
    </TouchableOpacity>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    // VisitButton's neutral pill: surfaceCard under a hairline.
    button: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      minHeight: HitTarget,
      gap: Spacing.sm,
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.lg,
      borderRadius: Radius.pill,
      borderWidth: 1,
      borderColor: colors.hairline,
      backgroundColor: colors.surfaceCard,
    },
    // Sized by type.subheadline, as Reflect's label beside it is, so it follows the in-app text
    // size. A bare fontWeight falls back to the system font; pair it with the bold face (GOO-502).
    label: { fontFamily: FontFamilies.sansBold, fontWeight: '600', color: colors.textPrimary },
  });
