import { useMemo } from 'react';
import { useRouter } from 'expo-router';
import { PipelineJob } from '../data/pipeline';
import { PipelineBannerActive } from './pipelineBanner/PipelineBannerActive';
import { PipelineBannerIdle } from './pipelineBanner/PipelineBannerIdle';
import { summarizeBannerJobs } from './pipelineBanner/pipelineBannerUtils';

interface Props {
  jobs: PipelineJob[];
}

export function PipelineBanner({ jobs }: Props) {
  const router = useRouter();
  const summary = useMemo(() => summarizeBannerJobs(jobs), [jobs]);
  const handleOpen = () => router.push('/activity');

  if (summary.isIdle) {
    return <PipelineBannerIdle onPress={handleOpen} />;
  }

  return (
    <PipelineBannerActive
      jobs={jobs}
      running={summary.running}
      runningStages={summary.runningStages}
      headline={summary.headline}
      sub={summary.sub}
      onPress={handleOpen}
    />
  );
}
