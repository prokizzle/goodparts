import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AudioModule } from 'expo-audio';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { Colors } from '../src/design-tokens/colors';
import { Typography } from '../src/design-tokens/typography';
import { WhisperModelLoadingScreen } from '../src/components/WhisperModelLoadingScreen';
import { useWhisperModelPreparation } from '../src/hooks/useWhisperModelPreparation';
import { markOnboardingComplete } from '../src/services/onboardingState';

interface OnboardingProps { onComplete?: () => void }

export default function OnboardingScreen({ onComplete }: OnboardingProps) {
  const [step, setStep] = useState(0);
  const [completionRequested, setCompletionRequested] = useState(false);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { state: whisperPrep, retry: retryWhisperPrep } = useWhisperModelPreparation(true);
  const totalSteps = 5;

  const next = () => { if (step < totalSteps - 1) setStep(step + 1); else handleComplete(); };
  const finishOnboarding = useCallback(() => {
    markOnboardingComplete()
      .catch(() => {})
      .finally(() => {
        if (onComplete) onComplete();
        else router.replace('/journal');
      });
  }, [onComplete, router]);
  const handleComplete = () => {
    if (whisperPrep.phase === 'ready') finishOnboarding();
    else setCompletionRequested(true);
  };

  useEffect(() => {
    if (completionRequested && whisperPrep.phase === 'ready') finishOnboarding();
  }, [completionRequested, finishOnboarding, whisperPrep.phase]);

  if (completionRequested && whisperPrep.phase !== 'ready' && whisperPrep.phase !== 'idle') {
    return (
      <WhisperModelLoadingScreen
        phase={whisperPrep.phase}
        progress={whisperPrep.progress}
        error={whisperPrep.error}
        onRetry={retryWhisperPrep}
      />
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.topBar}>
      {step > 0 ? <TouchableOpacity onPress={() => setStep(step - 1)}><Text style={styles.backText}>‹</Text></TouchableOpacity> : <View style={{ width: 32 }} />}
      {step > 0 ? (
        <View style={styles.dots}>
          {Array.from({ length: totalSteps - 1 }).map((_, i) => <View key={i} style={[styles.dot, i === step - 1 && { width: 22, backgroundColor: Colors.primary }]} />)}
        </View>
      ) : <View />}
        <TouchableOpacity onPress={handleComplete}><Text style={styles.skipText}>{step === totalSteps - 1 ? 'Done' : 'Skip'}</Text></TouchableOpacity>
      </View>

      {step === 0 && <WelcomeScreen onNext={next} />}
      {step === 1 && <IFSIntroScreen onNext={next} />}
      {step === 2 && <HowItWorksScreen onNext={next} />}
      {step === 3 && <PermissionsScreen onNext={next} />}
      {step === 4 && <FirstPartScreen onComplete={handleComplete} />}
    </View>
  );
}

function WelcomeScreen({ onNext }: { onNext: () => void }) {
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <View style={styles.constellation}>
        <View style={[styles.constDot, { backgroundColor: '#c4956a', top: 40, left: '30%', width: 32, height: 32 }]} />
        <View style={[styles.constDot, { backgroundColor: '#5c6b5a', top: 100, left: '60%', width: 24, height: 24 }]} />
        <View style={[styles.constDot, { backgroundColor: '#c45b4a', top: 80, left: '15%', width: 20, height: 20 }]} />
        <View style={[styles.constDot, { backgroundColor: '#8b6b5a', top: 160, left: '45%', width: 28, height: 28 }]} />
        <View style={[styles.constDot, { backgroundColor: '#7a8b6e', top: 140, left: '75%', width: 22, height: 22 }]} />
        <View style={[styles.constCore, { left: '40%', top: 90 }]}>
          <Text style={styles.coreText}>g</Text>
        </View>
      </View>
      <View style={{ flex: 1 }} />
      <Text style={[Typography.sectionEyebrow, { textAlign: 'center', color: Colors.textSecondary }]}>GOODPARTS</Text>
      <Text style={[Typography.display, { textAlign: 'center', fontSize: 36 }]}>You are many parts<Text style={{ color: Colors.accent }}>.</Text></Text>
      <Text style={[Typography.subheadline, { textAlign: 'center', marginTop: 14, maxWidth: 300, alignSelf: 'center', color: Colors.textSecondary }]}>
        A quiet place to listen to them — speak freely, on your terms.
      </Text>
      <TouchableOpacity style={styles.cta} onPress={onNext} activeOpacity={0.85}><Text style={styles.ctaText}>Begin</Text></TouchableOpacity>
    </ScrollView>
  );
}

function IFSIntroScreen({ onNext }: { onNext: () => void }) {
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>01 · WHAT IS IFS?</Text>
      <Text style={[Typography.display, { fontSize: 30, marginTop: 10 }]}>There are no bad parts<Text style={{ color: Colors.accent }}>.</Text></Text>
      <Text style={[Typography.subheadline, { marginTop: 14, color: Colors.textSecondary }]}>
        Internal Family Systems sees every voice inside you as having a purpose. Managers keep you organized. Exiles hold old pain. Firefighters react fast to protect you. And Self can lead them all.
      </Text>
      <View style={styles.orbit}>
        <View style={[styles.orbitRing, { width: 180, height: 180, borderRadius: 90 }]} />
        <View style={[styles.orbitRing, { width: 260, height: 260, borderRadius: 130 }]} />
        <View style={styles.orbitCore}><Text style={styles.orbitCoreText}>Self</Text></View>
        <View style={[styles.orbitNode, { top: 20, left: '30%', backgroundColor: Colors.manager }]} />
        <View style={[styles.orbitNode, { top: 100, right: 10, backgroundColor: Colors.firefighter }]} />
        <View style={[styles.orbitNode, { bottom: 30, left: '25%', backgroundColor: Colors.exile }]} />
      </View>
      <TouchableOpacity style={styles.cta} onPress={onNext} activeOpacity={0.85}><Text style={styles.ctaText}>Continue</Text></TouchableOpacity>
    </ScrollView>
  );
}

function HowItWorksScreen({ onNext }: { onNext: () => void }) {
  const steps = [
    { icon: '🎤', title: 'Record', desc: 'Talk freely — a minute or an hour.' },
    { icon: '✏️', title: 'Transcribe', desc: 'We turn your voice into text, on device.' },
    { icon: '✨', title: 'Reflect', desc: 'AI gently names the parts it hears.' },
    { icon: '📖', title: 'Return', desc: 'Revisit them. Get to know them over time.' },
  ];
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>02 · HOW IT WORKS</Text>
      <Text style={[Typography.display, { fontSize: 30, marginTop: 10 }]}>Speak, then listen<Text style={{ color: Colors.accent }}>.</Text></Text>
      <View style={{ marginTop: 24, gap: 12 }}>
        {steps.map((s, i) => (
          <View key={i} style={[styles.howStep, i === 0 && { backgroundColor: Colors.primary + '14', borderColor: Colors.primary + '33' }]}>
            <View style={[styles.howStepIcon, i === 0 && { backgroundColor: Colors.primary }]}>
              <Text style={{ fontSize: 20 }}>{s.icon}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[Typography.headline, { color: i === 0 ? Colors.primary : Colors.textPrimary }]}>{s.title}</Text>
              <Text style={[Typography.caption, { color: Colors.textSecondary, marginTop: 2 }]}>{s.desc}</Text>
            </View>
          </View>
        ))}
      </View>
      <TouchableOpacity style={styles.cta} onPress={onNext} activeOpacity={0.85}><Text style={styles.ctaText}>Continue</Text></TouchableOpacity>
    </ScrollView>
  );
}

function PermissionsScreen({ onNext }: { onNext: () => void }) {
  const [granted, setGranted] = useState<Record<number, boolean>>({});
  const perms = [
    { icon: '🎤', title: 'Microphone', desc: 'To record your entries', required: true },
    { icon: '🔔', title: 'Notifications', desc: 'Gentle reminders to journal', required: false },
    { icon: '🔒', title: 'Face ID', desc: 'Keep your entries private', required: false },
  ];
  const handleAllow = async (i: number) => {
    let ok = false;
    if (i === 0) {
      const mic = await AudioModule.requestRecordingPermissionsAsync();
      ok = mic.granted;
    } else if (i === 1) {
      const notif = await Notifications.requestPermissionsAsync();
      ok = notif.granted ?? notif.status === 'granted';
    } else {
      ok = true;
    }
    setGranted((prev) => ({ ...prev, [i]: ok }));
  };
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>03 · A FEW YESES</Text>
      <Text style={[Typography.display, { fontSize: 30, marginTop: 10 }]}>We'll need your mic<Text style={{ color: Colors.accent }}>.</Text></Text>
      <Text style={[Typography.subheadline, { marginTop: 10, color: Colors.textSecondary }]}>Everything else is optional. You can change these any time in Settings.</Text>
      <View style={{ marginTop: 24, gap: 12 }}>
        {perms.map((p, i) => (
          <View key={i} style={[styles.permCard, granted[i] && { borderColor: Colors.success }]}>
            <View style={styles.permIcon}><Text style={{ fontSize: 20 }}>{p.icon}</Text></View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={Typography.headline}>{p.title}</Text>
                {p.required && <View style={styles.requiredBadge}><Text style={styles.requiredText}>Required</Text></View>}
              </View>
              <Text style={[Typography.caption, { color: Colors.textSecondary, marginTop: 2 }]}>{p.desc}</Text>
            </View>
            {granted[i] ? <View style={styles.permCheck}><Text style={{ color: '#fff', fontSize: 12 }}>✓</Text></View> : <TouchableOpacity style={styles.allowBtn} onPress={() => handleAllow(i)}><Text style={styles.allowText}>Allow</Text></TouchableOpacity>}
          </View>
        ))}
      </View>
      <TouchableOpacity style={styles.cta} onPress={onNext} activeOpacity={0.85}><Text style={styles.ctaText}>Continue</Text></TouchableOpacity>
    </ScrollView>
  );
}

function FirstPartScreen({ onComplete }: { onComplete: () => void }) {
  const [selected, setSelected] = useState(0);
  const parts = [
    { name: 'Inner Critic', role: 'Manager', dot: '#5c6b5a' },
    { name: 'The Perfectionist', role: 'Manager', dot: '#5c6b5a' },
    { name: 'The People-Pleaser', role: 'Firefighter', dot: '#c4956a' },
    { name: 'The Withdrawer', role: 'Exile', dot: '#8b6b5a' },
    { name: 'Someone else', role: '', dot: Colors.accent },
  ];
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>04 · FIRST PART</Text>
      <Text style={[Typography.display, { fontSize: 26, marginTop: 10 }]}>Who shows up for you most often<Text style={{ color: Colors.accent }}>?</Text></Text>
      <Text style={[Typography.subheadline, { marginTop: 10, color: Colors.textSecondary }]}>You can rename them later.</Text>
      <View style={{ marginTop: 24, gap: 10 }}>
        {parts.map((p, i) => (
          <TouchableOpacity key={i} style={[styles.partCard, selected === i && { borderColor: Colors.primary, backgroundColor: Colors.primary + '08' }]} onPress={() => setSelected(i)} activeOpacity={0.7}>
            <View style={[styles.partRadio, selected === i && { borderColor: Colors.primary, backgroundColor: Colors.primary }]}>
              {selected === i && <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>✓</Text>}
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={[Typography.title2, { fontSize: 18 }]}>{p.name}</Text>
                {p.role ? <View style={[styles.partDot, { backgroundColor: p.dot }]} /> : null}
              </View>
            </View>
          </TouchableOpacity>
        ))}
      </View>
      <TouchableOpacity style={styles.cta} onPress={onComplete} activeOpacity={0.85}><Text style={styles.ctaText}>Meet them</Text></TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12 },
  backText: { fontSize: 28, color: Colors.primary, fontWeight: '300' },
  skipText: { fontFamily: Typography.captionBold.fontFamily, fontSize: 13, fontWeight: '600', color: Colors.textSecondary },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(46,59,42,0.18)' },
  screen: { padding: 32, paddingBottom: 160 },
  cta: { marginTop: 32, height: 54, borderRadius: 16, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 16px rgba(63,80,56,0.25)' },
  ctaText: { fontFamily: Typography.headline.fontFamily, fontSize: 15, fontWeight: '700', color: Colors.textOnPrimary },
  constellation: { height: 220, position: 'relative' },
  constDot: { position: 'absolute', borderRadius: 50, opacity: 0.7 },
  constCore: { position: 'absolute', width: 48, height: 48, borderRadius: 24, backgroundColor: Colors.accent, alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 24px rgba(196,149,106,0.4)' },
  coreText: { fontFamily: Typography.title2.fontFamily, fontSize: 22, color: Colors.textOnPrimary },
  orbit: { height: 260, marginTop: 28, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  orbitRing: { position: 'absolute', borderWidth: 1, borderColor: 'rgba(46,59,42,0.12)', borderStyle: 'dashed' as any },
  orbitCore: { width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.accent + '22', alignItems: 'center', justifyContent: 'center' },
  orbitCoreText: { fontFamily: Typography.captionBold.fontFamily, fontSize: 12, fontWeight: '600', color: Colors.accent },
  orbitNode: { position: 'absolute', width: 16, height: 16, borderRadius: 8 },
  howStep: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 14, backgroundColor: Colors.surfaceCard, borderWidth: 0.5, borderColor: Colors.hairline },
  howStepIcon: { width: 46, height: 46, borderRadius: 12, backgroundColor: Colors.surface, alignItems: 'center', justifyContent: 'center' },
  permCard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 14, backgroundColor: Colors.surfaceCard, borderWidth: 0.5, borderColor: Colors.hairline },
  permIcon: { width: 40, height: 40, borderRadius: 10, backgroundColor: Colors.surface, alignItems: 'center', justifyContent: 'center' },
  requiredBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: Colors.primary + '14' },
  requiredText: { fontFamily: Typography.captionBold.fontFamily, fontSize: 9, fontWeight: '600', color: Colors.primary, letterSpacing: 1 },
  permCheck: { width: 26, height: 26, borderRadius: 13, backgroundColor: Colors.success, alignItems: 'center', justifyContent: 'center' },
  allowBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: Colors.primary + '14' },
  allowText: { fontFamily: Typography.captionBold.fontFamily, fontSize: 11, fontWeight: '600', color: Colors.primary },
  partCard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 14, backgroundColor: Colors.surfaceCard, borderWidth: 1, borderColor: Colors.hairline },
  partRadio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: 'rgba(46,59,42,0.18)', alignItems: 'center', justifyContent: 'center' },
  partDot: { width: 8, height: 8, borderRadius: 4 },
});
