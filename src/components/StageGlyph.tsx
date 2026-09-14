import React, { useEffect, useRef } from 'react';
import { View, Animated, StyleSheet } from 'react-native';
import { PipelineStage } from '../data/pipeline';
import { stageTone } from '../data/jobTones';
import { Motion } from '../design-tokens/motion';
import { useReduceMotionLive } from '../hooks/useReduceMotionLive';
import { useTheme } from '../theme/ThemeContext';
import { GoodPartsIcon, GoodPartsIconName } from './GoodPartsIcon';
import { resolveStageIcon } from './stageIconMap';

interface Props {
  stage: PipelineStage;
  status: 'done' | 'active' | 'upcoming' | 'failed' | 'paused' | 'queued';
  size?: number;
  /**
   * Override the system setting. Omit it — the default is the OS value. Present so a
   * test or a preview can force either state.
   */
  reduceMotion?: boolean;
}

export const StageGlyph = React.memo(function StageGlyph({ stage, status, size = 38, reduceMotion }: Props) {
  const { colors } = useTheme();
  // stageTone, not stage.tone: the stage hexes are light-palette ink.
  const tone = stageTone(colors, stage.tone);
  const icon = resolveStageIcon(stage.icon);

  if (status === 'done') {
    return (
      <View style={[styles.node, { width: size, height: size, borderRadius: size / 2, backgroundColor: tone }]}>
        <GoodPartsIcon name="check" size={size * 0.44} color={colors.textOnPrimary} />
      </View>
    );
  }

  if (status === 'active') {
    return <ActiveGlyph tone={tone} icon={icon} size={size} reduceMotion={reduceMotion} />;
  }

  return (
    <View style={[styles.node, {
      width: size, height: size, borderRadius: size / 2,
      backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.hairlineStrong,
    }]}>
      <GoodPartsIcon name={icon} size={size * 0.44} color={colors.textMuted} />
    </View>
  );
});

function ActiveGlyph({ tone, icon, size, reduceMotion: override }: {
  tone: string; icon: GoodPartsIconName; size: number; reduceMotion?: boolean;
}) {
  // Read here rather than in StageGlyph: this is the only branch that animates, and
  // StageGlyph returns early for every other status before reaching it. The live hook,
  // not Reanimated's useReducedMotion, which never updates after launch.
  const systemReduceMotion = useReduceMotionLive();
  const reduceMotion = override ?? systemReduceMotion;
  const haloOpacity = useRef(new Animated.Value(0.3)).current;
  useEffect(() => {
    // `!== false`: while the check is pending (null) the halo stays still.
    if (reduceMotion !== false) {
      haloOpacity.setValue(0.3);
      return;
    }
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(haloOpacity, { toValue: 0.55, duration: Motion.breathe, useNativeDriver: true }),
        Animated.timing(haloOpacity, { toValue: 0.3, duration: Motion.breathe, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => {
      anim.stop();
      haloOpacity.setValue(0.3);
    };
  }, [reduceMotion, haloOpacity]);

  return (
    <View style={{ width: size, height: size }}>
      <Animated.View style={[styles.halo, {
        width: size + 14, height: size + 14, borderRadius: (size + 14) / 2,
        top: -7, left: -7, backgroundColor: `${tone}33`, opacity: haloOpacity,
      }]} />
      <View style={[styles.node, {
        width: size, height: size, borderRadius: size / 2,
        backgroundColor: `${tone}22`, borderWidth: 1.5, borderColor: tone,
      }]}>
        <GoodPartsIcon name={icon} size={size * 0.44} color={tone} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  node: { alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute' },
});
