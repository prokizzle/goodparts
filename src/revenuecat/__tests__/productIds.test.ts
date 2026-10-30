import { ANDROID_PRODUCT_IDS, IOS_PRODUCT_IDS, paywallProductIds, productIdsFor } from '../productIds';

// goodparts-9yw: the direct-products fallback asked Play for the App Store ids, which Play never
// has. Each store names its own products; RevenueCat names a Play subscription product
// `<subscription id>:<base plan id>`, as its GoodParts (Android) app registers them.
describe('productIdsFor', () => {
  it('names the App Store products on iOS', () => {
    expect(productIdsFor('ios')).toEqual({
      annual: 'com.feelingmindful.goodparts.annual',
      monthly: 'com.feelingmindful.goodparts.monthly',
    });
  });

  it('names the Play subscription and its base plans on Android', () => {
    expect(productIdsFor('android')).toEqual({
      annual: 'goodparts_pro:annual',
      monthly: 'goodparts_pro:monthly',
    });
  });

  it('falls back to the App Store ids on any other platform', () => {
    expect(productIdsFor('web')).toBe(IOS_PRODUCT_IDS);
    expect(productIdsFor('android')).toBe(ANDROID_PRODUCT_IDS);
  });
});

describe('paywallProductIds', () => {
  it('asks each store for its own two products, annual first', () => {
    expect(paywallProductIds('ios')).toEqual(['com.feelingmindful.goodparts.annual', 'com.feelingmindful.goodparts.monthly']);
    expect(paywallProductIds('android')).toEqual(['goodparts_pro:annual', 'goodparts_pro:monthly']);
  });
});
