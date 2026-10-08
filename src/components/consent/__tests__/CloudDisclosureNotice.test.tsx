import { fireEvent, render, screen } from '@testing-library/react-native';

import { CloudDisclosureNotice } from '../CloudDisclosureNotice';
import {
  CLOUD_DISCLOSURE_LINK_LABEL,
  CLOUD_DISCLOSURE_SUMMARY,
  CLOUD_DISCLOSURE_TITLE,
} from '../../../services/cloudDisclosure';

jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

describe('CloudDisclosureNotice', () => {
  it('renders exactly the hashed title and summary, the title as a header', async () => {
    await render(<CloudDisclosureNotice onOpenFull={jest.fn()} />);

    expect(screen.getByRole('header', { name: CLOUD_DISCLOSURE_TITLE })).toBeTruthy();
    expect(screen.getByText(CLOUD_DISCLOSURE_SUMMARY, { exact: true })).toBeTruthy();
  });

  it('opens the full disclosure from a link-role control', async () => {
    const onOpenFull = jest.fn();
    await render(<CloudDisclosureNotice onOpenFull={onOpenFull} />);

    await fireEvent.press(screen.getByRole('link', { name: CLOUD_DISCLOSURE_LINK_LABEL }));

    expect(onOpenFull).toHaveBeenCalledTimes(1);
  });
});
