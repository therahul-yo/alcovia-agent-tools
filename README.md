# Alcovia assistant tools

Use Node.js 22.18+ (22 LTS or 24 LTS) from the repository root.

```sh
npm ci && npm start
```

The service listens on 127.0.0.1:3000. Set PORT to override. Run `npm test` for isolated HTTP tests and `npm run check` for TypeScript. Tests use temporary logs.

```sh
curl localhost:3000/tools
curl localhost:3000/tools/list_students -H 'Content-Type: application/json' \
  -d '{"caller_id":"P004","role":"parent","args":{}}'
```

## Decisions from the data

- **Access.** The calling app authenticates the identity. Each tool checks role and scope. Parent and coach links must agree in both directions. Unknown and inaccessible IDs get the same refusal to prevent guessing. Name search returns every visible match, including both Aaravs for C02.
- **Privacy.** All roles get the same family-safe session fields. A missing summary stays null, even when internal notes exist. S010 illustrates why raw notes must never reach the model. Only coaches can search internal FAQs.
- **Read behavior.** S057 appears twice, so sessions are keyed by ID. Progress dates use both ISO and day/month/year, and L010 has a lowercase student ID. Normalize before filtering. ST015 has no roadmap (not_found) and no progress (empty list).
- **Time.** Only meta.json defines now. Upcoming requires a future scheduled booking. Past uses elapsed start times, including stale S006. Unfiltered results preserve cancellations and existing anomalies such as S068 during winter break.
- **Actions.** Authorized callers can move active students’ sessions. F017 requires 12 hours before the original start and allows three moves per student per request month. Reject student or mentor overlaps and new bookings during Dec 30–Jan 3 IST. Paused students retain read and support access.
- **FAQ search.** Filter by audience, prefer the newest version per question (F017 and F018), then match exact questions or curated topic phrases. Unrecognized queries return no results. New topics need new phrases.
- **Storage.** One local process appends successful actions to actions_log.jsonl before applying them in memory. Restart replays the log. `POST /reset` clears it and restores the fixtures. Reset is for local evaluation only. No notifications are sent.
