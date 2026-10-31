import { act, renderHook, waitFor } from '@testing-library/react-native';
import Purchases from 'react-native-purchases';
import { INTRO_ELIGIBLE } from '../annualTrialOffer';
import { IOS_PRODUCT_IDS } from '../productIds';
import { useAnnualTrialOffer } from '../useAnnualTrialOffer';

jest.mock('react-native-purchases', () => ({
  __esModule: true,
  default: { checkTrialOrIntroductoryPriceEligibility: jest.fn() },
}));

const mockCheck = Purchases.checkTrialOrIntroductoryPriceEligibility as jest.Mock;
const FREE_3_DAYS = { price: 0, cycles: 1, periodUnit: 'DAY', periodNumberOfUnits: 3 };
const annual = { identifier: IOS_PRODUCT_IDS.annual, priceString: '$34.99', introPrice: FREE_3_DAYS };
const PRODUCTS = [annual];
const eligible = { [IOS_PRODUCT_IDS.annual]: { status: INTRO_ELIGIBLE } };

beforeEach(() => mockCheck.mockReset());

describe('useAnnualTrialOffer', () => {
  it('is null until the store confirms eligibility, then the offer', async () => {
    mockCheck.mockResolvedValue(eligible);
    const { result } = await renderHook(() => useAnnualTrialOffer('ios', PRODUCTS));
    await waitFor(() => expect(result.current).toEqual({ productIdentifier: IOS_PRODUCT_IDS.annual, priceString: '$34.99' }));
    expect(mockCheck).toHaveBeenCalledWith([IOS_PRODUCT_IDS.annual]);
  });

  it('stays null on Android without asking the store', async () => {
    const { result } = await renderHook(() => useAnnualTrialOffer('android', PRODUCTS));
    await act(async () => {});
    expect(result.current).toBeNull();
    expect(mockCheck).not.toHaveBeenCalled();
  });

  it('drops an answer that lands after the sheet closed', async () => {
    let resolve: (v: unknown) => void = () => {};
    mockCheck.mockReturnValue(new Promise((r) => { resolve = r; }));
    const { result, unmount } = await renderHook(() => useAnnualTrialOffer('ios', PRODUCTS));
    await unmount();
    await act(async () => resolve(eligible));
    expect(result.current).toBeNull();
  });
});
