/** The server prompt to retire after this render, or null. Only a real stop counts: a
 *  failed start never flips `recording` true, so the prompt on screen is not consumed
 *  (GOO-318). Local prompts carry a null id and have nothing to retire. */
export function promptToRetire(
  prev: { wasRecording: boolean; promptId: string | null },
  recording: boolean,
): string | null {
  return prev.wasRecording && !recording ? prev.promptId : null;
}
