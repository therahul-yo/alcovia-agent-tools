# Alcovia assistant tools

This TypeScript backend gives Alcovia’s AI assistant eight tools to help teens, parents and coaches track progress, manage mentoring sessions and request support. The backend checks permissions on every call.

## Run locally

From the project root with Node.js 22.18+ (22 or 24 LTS), run `npm ci && npm start`.
The server listens on `127.0.0.1:3000` by default. Set `PORT` to change it.
Run `npm test` for isolated HTTP tests and `npm run check` for type checking.

## Tools

`GET /tools` lists descriptions and JSON argument schemas. Call a tool with `POST /tools/<tool_name>`.

| Tool | What it does |
| --- | --- |
| `list_students` | Lists students the caller can access, optionally filtered by name. |
| `get_roadmap` | Shows a student’s goals, milestones, due dates and status. |
| `list_sessions` | Lists past, upcoming or all sessions in chronological order. |
| `get_progress` | Returns progress entries within an optional inclusive date range. |
| `search_faqs` | Finds current policy answers the caller is allowed to see. |
| `reschedule_session` | Moves an upcoming session after checking notice, limits and conflicts. |
| `escalate_to_coach` | Creates a task for the student’s assigned coach. |
| `log_feedback` | Records feedback or a complaint without creating a coach task. |

To list both children linked to parent P004, run this in another terminal.

```sh
curl localhost:3000/tools/list_students -H 'Content-Type: application/json' \
  -d '{"caller_id":"P004","role":"parent","args":{}}'
```

## Decisions from the data

- **Access and privacy.** The app authenticates callers. Teens see only themselves. Parent and coach links must agree in both records. S010 contains an instruction in a private note, so every role gets only family summaries or `null`.
- **Records.** Deduplicate S057 by ID and normalize mixed date formats and L010’s lowercase student ID. ST015 has no roadmap (`not_found`) and no progress entries (empty list).
- **Scheduling.** Use `meta.json` as the clock. S006 is past despite its scheduled status. F017 allows three moves per student per request month with 12 hours’ notice before the original start. Reject moves for paused students, student or mentor overlaps, and December 30–January 3 IST.
- **FAQs.** Restrict internal entries to coaches and keep the newest answer per question. Exact questions take priority over topic phrases. Unmatched queries return no results.
- **Storage.** One process logs successful actions in `actions_log.jsonl` and replays them on restart. No notifications are sent. For local testing, `POST /reset` clears the log and restores the original data.
