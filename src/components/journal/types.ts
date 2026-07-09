import { RoleKey } from '../../design-tokens/colors';

// The journal feed filters by IFS part role only (GOO-310). Pipeline-status
// filtering (processing / complete / failed) lives on the Activity view now.
export type JournalFilter = 'all' | RoleKey;
