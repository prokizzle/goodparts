import { useHomePromptOptions } from '../../hooks/useHomePromptOptions';
import { useReminderQuestions } from '../../hooks/useReminderQuestions';
import { useJournalStore } from '../../store/journalStore';

/** Feeds home's questions to the question reminder (GOO-585). Renders nothing. */
export function ReminderQuestionSync() {
  const { options } = useHomePromptOptions();
  const uid = useJournalStore((s) => s.uid);
  useReminderQuestions(options, uid);
  return null;
}
