type RetryTranscription = (jobId: string) => Promise<boolean>;
type ResolvePending = (jobId: string) => void;
type DiscardTranscription = (jobId: string) => Promise<unknown>;

export async function retryPendingTake(
  jobId: string,
  retry: RetryTranscription,
  resolve: ResolvePending,
): Promise<void> {
  if (!(await retry(jobId))) resolve(jobId);
}

export function discardPendingTake(
  jobId: string,
  resolve: ResolvePending,
  discard: DiscardTranscription,
): void {
  resolve(jobId);
  void discard(jobId);
}
