import type { Breadcrumb } from '@sentry/core';
import { filterAppBreadcrumb, sanitizeBreadcrumbUrl } from '../sentry';

describe('sanitizeBreadcrumbUrl', () => {
  it('redacts sensitive query parameters', () => {
    const sanitized = sanitizeBreadcrumbUrl(
      'https://api.example.com/v1/data?token=secret&email=user@test.com&page=2',
    );
    expect(sanitized).toContain('token=%5Bfiltered%5D');
    expect(sanitized).toContain('email=%5Bfiltered%5D');
    expect(sanitized).toContain('page=2');
  });

  it('returns the original string when parsing fails', () => {
    expect(sanitizeBreadcrumbUrl('not-a-url')).toBe('not-a-url');
  });
});

describe('filterAppBreadcrumb', () => {
  it('sanitizes xhr breadcrumbs', () => {
    const breadcrumb: Breadcrumb = {
      category: 'xhr',
      type: 'http',
      data: { url: 'https://example.com?api_key=abc' },
    };
    const filtered = filterAppBreadcrumb(breadcrumb);
    expect(filtered?.data?.url).toContain('api_key=%5Bfiltered%5D');
  });

  it('passes navigation breadcrumbs through unchanged', () => {
    const breadcrumb: Breadcrumb = {
      category: 'navigation',
      message: 'Navigation to /activity/123',
    };
    expect(filterAppBreadcrumb(breadcrumb)).toEqual(breadcrumb);
  });
});
