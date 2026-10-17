import React from 'react';
import { act, render } from '@testing-library/react-native';
import JournalTab from '../../../../app/(tabs)/journal';
import { getOnboardingProfile } from '../../../services/onboardingProfile';
import { useHomePromptOptions } from '../../../hooks/useHomePromptOptions';
import { HomePromptOptionsProvider } from '../HomePromptOptionsProvider';
import type { PromptOption } from '../promptGenerator';
import { beforeEachJournalTab, prompt, recordButtons, setState } from './journalTabHarness';

// Home under the real HomePromptOptionsProvider, as app/_layout.tsx mounts it. The other JournalTab
// suites let home build its options itself, so only this one fails if home stops reading the one
// app-wide instance. It registers every shared mock but that override (homeOptionsWithoutProvider).

jest.mock('@sentry/react-native', () => require('./journalTabMocks').journalTabModuleMocks.sentry());
jest.mock('expo-router', () => require('./journalTabMocks').journalTabModuleMocks.expoRouter());
jest.mock('../../../theme/ThemeContext', () => require('./journalTabMocks').journalTabModuleMocks.themeContext());
jest.mock('../../primitives/confirmDestructive', () => require('./journalTabMocks').journalTabModuleMocks.confirmDestructive());
jest.mock('../../GoodPartsIcon', () => require('./journalTabMocks').journalTabModuleMocks.goodPartsIcon());
jest.mock('../../ContentMenu', () => require('./journalTabMocks').journalTabModuleMocks.contentMenu());
jest.mock('../../../store/journalStore', () => require('./journalTabMocks').journalTabModuleMocks.journalStore());
jest.mock('../firstCompletionHandoff', () => require('./journalTabMocks').journalTabModuleMocks.firstCompletionHandoff());
jest.mock('../../../services/firstCompletionSeen', () => require('./journalTabMocks').journalTabModuleMocks.firstCompletionSeen());
jest.mock('../../../services/agoDismissal', () => require('./journalTabMocks').journalTabModuleMocks.agoDismissal());
jest.mock('../../recording/RecordingProvider', () => require('./journalTabMocks').journalTabModuleMocks.recordingProvider());
jest.mock('../../navigation/PipelineJobsProvider', () => require('./journalTabMocks').journalTabModuleMocks.pipelineJobsProvider());
jest.mock('../../navigation/AppTopBarInsetContext', () => require('./journalTabMocks').journalTabModuleMocks.appTopBarInset());
jest.mock('../../navigation/peekSurfaceState', () => require('./journalTabMocks').journalTabModuleMocks.peekSurfaceState());
jest.mock('../../../hooks/usePermissions', () => require('./journalTabMocks').journalTabModuleMocks.permissions());
jest.mock('../../permissions/MicrophoneAccess', () => require('./journalTabMocks').journalTabModuleMocks.microphoneAccess());
jest.mock('../index', () => require('./journalTabMocks').journalTabModuleMocks.journalIndex());
jest.mock('../journalSelectors', () => require('./journalTabMocks').journalTabModuleMocks.journalSelectors());
jest.mock('../../../hooks/useNetworkStatus', () => require('./journalTabMocks').journalTabModuleMocks.networkStatus());
jest.mock('../../../store/journalStoreSelectors', () => require('./journalTabMocks').journalTabModuleMocks.journalStoreSelectors());
jest.mock('../promptGenerator', () => require('./journalTabMocks').journalTabModuleMocks.promptGenerator());
jest.mock('../firstSessionPrompt', () => require('./journalTabMocks').journalTabModuleMocks.firstSessionPrompt());
jest.mock('../../../services/onboardingProfile', () => require('./journalTabMocks').journalTabModuleMocks.onboardingProfile());
jest.mock('../../../services/seedQuestionHistory', () => require('./journalTabMocks').journalTabModuleMocks.seedQuestionHistory());
jest.mock('../../../store/onboardingSeedGate', () => require('./journalTabMocks').journalTabModuleMocks.onboardingSeedGate());
jest.mock('../../../supabase/config', () => require('./journalTabMocks').journalTabModuleMocks.supabaseConfig());

beforeEach(beforeEachJournalTab);

describe('JournalTab, under the app-wide prompt options', () => {
  it('lists the one instance the prompt screen reads, and builds no second one', async () => {
    let shared: PromptOption[] = [];
    // Reads the provider as the prompt detail screen does (usePromptView).
    function PromptScreenProbe() {
      shared = useHomePromptOptions().options;
      return null;
    }
    setState({ serverPrompts: [prompt('a'), prompt('b')] });
    await render(
      <>
        <JournalTab />
        <PromptScreenProbe />
      </>,
      { wrapper: HomePromptOptionsProvider },
    );
    await act(async () => {});

    // Every instance reads the onboarding profile as it mounts, so a second one, home building its
    // own or mounting a provider of its own, makes a second read.
    expect(getOnboardingProfile).toHaveBeenCalledTimes(1);
    expect(recordButtons().map((b) => b.props.accessibilityLabel)).toEqual(shared.map((o) => `Record: ${o.text}`));
  });
});
