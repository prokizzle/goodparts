import { createContext, useContext, type ReactNode } from 'react';
import { usePipelineJobs } from '../../hooks/usePipelineJobs';
import type { PipelineJob } from '../../data/pipeline';

const PipelineJobsContext = createContext<readonly PipelineJob[]>([]);

/**
 * Calls `usePipelineJobs()` exactly ONCE for the whole tab tree and shares the
 * result. `usePipelineJobs` opens a live subscription, so mounting it in both the
 * app top bar and the journal screen would open two of them.
 */
export function PipelineJobsProvider({ children }: { children: ReactNode }) {
  const jobs = usePipelineJobs();
  return <PipelineJobsContext.Provider value={jobs}>{children}</PipelineJobsContext.Provider>;
}

/** The shared pipeline jobs. Defaults to an empty list outside the provider. */
export function usePipelineJobsContext(): readonly PipelineJob[] {
  return useContext(PipelineJobsContext);
}
