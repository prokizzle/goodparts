/**
 * A date formatter built once, rebuilt when the device's UTC offset changes (goodparts-bs5).
 *
 * On Hermes each toLocale*String call with options builds a new formatter, and the lists format
 * every row. An Intl.DateTimeFormat fixes its time zone when it is built, so a cached one would
 * keep the old zone after the person travels. The offset is cheap to read, so each call checks it
 * and rebuilds on a change. A zone change that keeps the same offset is not seen, and it formats
 * the same instants identically until the zones' rules diverge.
 */
export type DateFormatFn = (date: Date) => string;

export function zonedFormatter(
  locale: string,
  options: Intl.DateTimeFormatOptions,
  offsetNow: () => number = () => new Date().getTimezoneOffset(),
): DateFormatFn {
  let cached: { offset: number; format: Intl.DateTimeFormat } | null = null;
  return (date) => {
    const offset = offsetNow();
    if (cached?.offset !== offset) cached = { offset, format: new Intl.DateTimeFormat(locale, options) };
    return cached.format.format(date);
  };
}
