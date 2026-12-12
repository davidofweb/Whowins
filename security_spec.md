# Security Specification: Who Wins? - Nigeria Poll

## 1. Data Invariants
1. `/poll/main` is the only valid document in `/poll/{pollId}`. It may only be initialized once with `{ obi: 0, tinubu: 0 }`.
2. Updates to `/poll/main` may only increment either `obi` or `tinubu` by exactly `+1` per operation, never decrement, reset, or add arbitrary keys.
3. Collection listing (`allow list`) is strictly denied on both `/poll` and `/voted` to prevent scraping device IDs.
4. `/voted/{deviceId}` documents require a valid alphanumeric/underscore/hyphen `deviceId` (`8..128` chars), strict keys `['choice', 'time']`, `choice in ['obi', 'tinubu']`, and server timestamp `time == request.time`.
5. `/voted/{deviceId}` documents are strictly immutable after creation (`update` and `delete` are denied).

## 2. Adversarial Payloads Tested Against Rules
1. Create `/poll/other` -> Denied (`pollId != 'main'`).
2. Create `/poll/main` with `{ obi: 500, tinubu: 0 }` -> Denied (must initialize at `0, 0`).
3. Create `/poll/main` with shadow field `{ obi: 0, tinubu: 0, admin: true }` -> Denied (`hasOnly`).
4. Update `/poll/main` with `{ obi: 100 }` (bulk increment) -> Denied (`obi == existing().obi + 1`).
5. Update `/poll/main` with `{ obi: -1 }` -> Denied (`obi == existing().obi + 1`).
6. Update `/poll/main` modifying both `obi` and `tinubu` in one update -> Denied (`affectedKeys().hasOnly`).
7. Update `/poll/main` with string `{ obi: "1" }` -> Denied (`is int`).
8. List `/voted` collection -> Denied (`allow list: if false`).
9. Create `/voted/bad..id` with path-poisoning characters -> Denied (`isValidId`).
10. Create `/voted/dev_12345678` with `{ choice: "other", time: request.time }` -> Denied (`choice in ['obi', 'tinubu']`).
11. Create `/voted/dev_12345678` with client-forged timestamp -> Denied (`time == request.time`).
12. Update or delete `/voted/dev_12345678` to vote again -> Denied (`allow update, delete: if false`).
