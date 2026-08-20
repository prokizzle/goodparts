// Config guard for GOO-494, following androidBackupContract.test.ts.
//
// Android 16 ignores orientation/resizability restrictions for targetSdk-36 apps on
// displays >= sw600dp, so `orientation: "portrait"` stops holding on tablets and
// unfolded foldables — surfaces this app has never been validated on. The documented
// temporary opt-out is an application-level manifest property; it is removed at the
// next major API level, so the removal condition (a real large-screen pass) lives in
// Decision 001's outcome.
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  RESTRICTED_RESIZABILITY_PROPERTY,
  withRestrictedResizabilityProperty,
} from '../../plugins/withAndroidLargeScreenPortrait';

const config = JSON.parse(readFileSync(join(__dirname, '../../app.json'), 'utf8')).expo;

describe('Android large-screen portrait contract (GOO-494)', () => {
  it('locks portrait and registers the opt-out plugin', () => {
    expect(config.orientation).toBe('portrait');
    expect(config.plugins).toContain('./plugins/withAndroidLargeScreenPortrait');
  });

  it('upserts the documented compat property on the application element', () => {
    expect(RESTRICTED_RESIZABILITY_PROPERTY).toBe(
      'android.window.PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY',
    );
    const out = withRestrictedResizabilityProperty({ $: { 'android:name': '.MainApplication' } });
    expect(out.property).toEqual([
      { $: { 'android:name': RESTRICTED_RESIZABILITY_PROPERTY, 'android:value': 'true' } },
    ]);
    expect(out.$).toEqual({ 'android:name': '.MainApplication' });
  });

  it('replaces rather than duplicates an existing entry, preserving other properties', () => {
    const application = {
      property: [
        { $: { 'android:name': 'other.prop', 'android:value': 'x' } },
        { $: { 'android:name': RESTRICTED_RESIZABILITY_PROPERTY, 'android:value': 'false' } },
      ],
    };
    const out = withRestrictedResizabilityProperty(application);
    expect(out.property).toHaveLength(2);
    expect(out.property[0].$['android:name']).toBe('other.prop');
    expect(out.property[1].$['android:value']).toBe('true');
  });
});
