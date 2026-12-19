import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import original from '../data/sessions.json' with { type: 'json' };
import meta from '../data/meta.json' with { type: 'json' };
import type { Caller } from './access.ts';

export type Session = (typeof original)[number];
type Action = Caller & { student_id: string; at: string } & (
    | { tool: 'reschedule_session'; session_id: string; new_datetime: string }
    | { tool: 'escalate_to_coach'; task_id: string; coach_id: string; reason: string; summary: string }
    | { tool: 'log_feedback'; feedback_id: string; text: string }
  );

function freshSessions() {
  // The source contains two identical copies of S057.
  const unique = new Map(original.map((s) => [s.session_id, s]));
  return structuredClone([...unique.values()]);
}

export function createStore(path: string) {
  let sessions = freshSessions();
  const actions: Action[] = [];
  function apply(action: Action) {
    if (action.tool === 'reschedule_session') {
      const session = sessions.find((s) => s.session_id === action.session_id);
      if (!session) throw new Error('Unknown session in action log');
      session.start = action.new_datetime;
    }
    actions.push(action);
  }

  if (existsSync(path)) {
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      if (line.trim()) apply(JSON.parse(line));
    }
  }

  return {
    get sessions() {
      return sessions;
    },
    actions,
    record(action: Action) {
      // Write first so a failed disk write cannot change the schedule.
      appendFileSync(path, JSON.stringify(action) + '\n', { mode: 0o600 });
      apply(action);
    },
    reset() {
      writeFileSync(path, '', { mode: 0o600 });
      sessions = freshSessions();
      actions.length = 0;
    },
  };
}
export type Store = ReturnType<typeof createStore>;
export const now = meta.now;
