import { useRef } from 'react';
import type { ScrollViewInstance } from 'react-native';
import { useScrollToTop } from 'expo-router';

/**
 * A ref for a tab screen's main ScrollView that scrolls it to the top when its tab is tapped
 * again (goodparts-avw, HIG-06). The tab bars emit `tabPress` on every tap, including a reselect,
 * and useScrollToTop scrolls only when the pressed tab is the one already in view.
 */
export function useTabScrollToTop() {
  const ref = useRef<ScrollViewInstance>(null);
  useScrollToTop(ref);
  return ref;
}
