import { useEffect, useRef } from 'react';
import { jobProgress } from '../../data/pipeline';
import { selectPartitionedJobs } from '../../store/journalStoreSelectors';
import { useJournalStore } from '../../store/journalStore';
import { end, startOrUpdate } from '../../services/liveActivity';
import { endedCountFor, liveActivityContent } from '../../services/liveActivityState';
import { usePipelineJobsContext } from './PipelineJobsProvider';

/**
 * Drives the Lock Screen activity from the in-flight aggregate. Renders nothing.
 *
 * The activity is a pure function of how much work is outstanding, so start, update
 * and end all fall out of one reactive expression rather than being hooked onto three
 * different events. This also means no AppState listener is needed: when the app
 * returns to the foreground, Realtime reconnects, usePipelineJobs re-emits, and this
 * effect reconciles.
 */
export function LiveActivityBridge() {
  const jobs = usePipelineJobsContext();
  // An empty queue means three different things: "nothing is running", "entries have
  // not loaded yet", and "the load failed". Only the first is a reason to end an
  // activity, so the terminal branch waits for the store to settle SUCCESSFULLY.
  const isLoading = useJournalStore((s) => s.isLoading);
  const loadError = useJournalStore((s) => s.error);
  // What the previous render saw, used only to pick the terminal label's plurality
  // and to avoid ending an activity that never started.
  const previousCount = useRef(0);

  useEffect(() => {
    const { inFlight, failedCount } = selectPartitionedJobs(jobs);
    const count = inFlight.length;
    const leading = inFlight[0] ? jobProgress(inFlight[0]) : 0;
    const endedCount = endedCountFor(count, previousCount.current, failedCount);
    const content = liveActivityContent(count, leading, Date.now(), endedCount, failedCount);

    if (!content.isTerminal) {
      void startOrUpdate(content);
    } else if (!isLoading && !loadError) {
      // End even on a cold start where previousCount is still zero: `end()` adopts an
      // activity left running by a previous app session, and skipping the call is what
      // strands a finished one on the Lock Screen until iOS's 8 hour ceiling.
      //
      // But only once the store has settled successfully. An empty queue is a claim
      // about the world, and it is only true when the load that produced it worked.
      // While loading, nothing is KNOWN yet. On a failed load, `loadAll` sets `error`
      // AND clears `isLoading` in the same update (journalStore.ts:314), so an offline
      // launch would otherwise look identical to "everything finished" and dismiss an
      // activity whose pipeline is still running server-side.
      //
      // The cost of this guard is the inverse case: a user stuck offline with a
      // finished pipeline keeps a stale activity until a load succeeds. That is the
      // right side to err on — a stale row is recoverable and self-limiting at iOS's
      // 8 hour ceiling, while a dismissed activity cannot be brought back.
      void end(content);
    }

    previousCount.current = count;
  }, [jobs, isLoading, loadError]);

  return null;
}
