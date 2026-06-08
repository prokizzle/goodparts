import React, { useEffect, useRef } from 'react';
import { View, Animated, StyleSheet } from 'react-native';
import { PipelineStage } from '../data/pipeline';
import { GoodPartsIcon, GoodPartsIconName } from './GoodPartsIcon';

const ICONS: Record<string, GoodPartsIconName> = {
  alert: 'alert',
  bell: 'bell',
  book: 'book',
  calendar: 'calendar',
  check: 'check',
  cloud: 'cloud',
  compass: 'compass',
  feather: 'feather',
  hourglass: 'hourglass',
  layers: 'layers',
  lightbulb: 'lightbulb',
  link: 'link',
  merge: 'merge',
  mic: 'micFill',
  'mic-fill': 'micFill',
  people: 'people',
  refresh: 'refresh',
  sparkles: 'sparkles',
  spinner: 'spinner',
  tag: 'tag',
  wave: 'wave',
  'wifi-off': 'wifiOff',
};

interface Props {
  stage: PipelineStage;
  status: 'done' | 'active' | 'upcoming' | 'failed' | 'paused' | 'queued';
  size?: number;
  reduceMotion?: boolean;
}

export const StageGlyph = React.memo(function StageGlyph({ stage, status, size = 38, reduceMotion = false }: Props) {
  const tone = stage.tone;
  const icon = ICONS[stage.icon] || 'sparkles';

  if (status === 'done') {
    return (
      <View style={[styles.node, { width: size, height: size, borderRadius: size / 2, backgroundColor: tone }]}>
        <GoodPartsIcon name="check" size={size * 0.44} color="#fff" />
      </View>
    );
  }

  if (status === 'active') {
    return <ActiveGlyph tone={tone} icon={icon} size={size} reduceMotion={reduceMotion} />;
  }

  return (
    <View style={[styles.node, {
      width: size, height: size, borderRadius: size / 2,
      backgroundColor: 'rgba(46,59,42,0.04)', borderWidth: 1, borderColor: 'rgba(46,59,42,0.10)',
    }]}>
      <GoodPartsIcon name={icon} size={size * 0.44} color="rgba(46,59,42,0.28)" />
    </View>
  );
});

function ActiveGlyph({ tone, icon, size, reduceMotion }: {
  tone: string; icon: GoodPartsIconName; size: number; reduceMotion: boolean;
}) {
  const haloOpacity = useRef(new Animated.Value(0.3)).current;
  useEffect(() => {
    if (reduceMotion) {
      haloOpacity.setValue(0.3);
      return;
    }
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(haloOpacity, { toValue: 0.55, duration: 1500, useNativeDriver: true }),
        Animated.timing(haloOpacity, { toValue: 0.3, duration: 1500, useNativeDriver: true }),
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
