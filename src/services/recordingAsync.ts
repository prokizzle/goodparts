/**
 * Reject after `ms` if `promise` hasn't settled, so a wedged native/network call
 * can't hold a guard open indefinitely. The underlying promise keeps running
 * (e.g. an in-flight model download still completes for next time).
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => { clearTimeout(t); resolve(value); },
      (error) => { clearTimeout(t); reject(error); }
    );
  });
}
