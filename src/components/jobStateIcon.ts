import { JobState } from '../data/pipeline';
import type { GoodPartsIconName } from './GoodPartsIcon';

/** Maps a pipeline job state to its display icon name. */
export function jobStateIcon(state: JobState): GoodPartsIconName {
  if (state === 'running') return 'spinner';
  if (state === 'queued') return 'hourglass';
  if (state === 'paused') return 'wifiOff';
  if (state === 'failed') return 'alert';
  return 'check';
}
