# Security Specification — Museo Lumière Permanent History

## 1. Data Invariants
1. **Immutable History (Never Deletable)**: `visit_history/{visitId}` documents can never be deleted (`allow delete: if false;`), and `enteredAt`, `name`, `deviceName`, `category`, `os`, `browser`, `screen`, and `sessionToken` cannot be altered after creation.
2. **Admin-Only Telemetry Visibility**: Only the verified admin account (`jhonmavisoy12@gmail.com` with `email_verified == true`) can read (`get` or `list`) `visit_history`. Guests can never read other guests' names, visit times, or device details.
3. **Heartbeat Integrity**: Unauthenticated guests scanning the QR can create their own entry (requiring `enteredAt == request.time`, `lastSeenAt == request.time`, `visitCount == 1`) and may update only `lastSeenAt` (or `lastSeenAt`, `visitCount`, `source` on reconnection) if and only if `incoming().sessionToken == existing().sessionToken` and `incoming().lastSeenAt == request.time`.
4. **Strict Schema & Boundaries**: Every string field enforces `.size()` limits matching `firebase-blueprint.json`, `visitId` and `sessionToken` enforce `^[a-zA-Z0-9_-]+$`, and `keys().hasOnly(...)` blocks shadow fields.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated `get` on `/visit_history/doc1`
2. Unauthenticated `list` on `/visit_history`
3. Non-admin authenticated user (`other@gmail.com`) `list` on `/visit_history`
4. Admin user with `email_verified: false` reading `/visit_history`
5. Any user (even admin) attempting `delete` on `/visit_history/doc1`
6. Guest `create` injecting shadow field `{ ..., isAdmin: true }`
7. Guest `create` forging past `enteredAt` instead of `request.time`
8. Guest `create` with oversized `name` (> 60 chars) or empty `name`
9. Guest `create` with invalid document ID (`../bad` or > 128 chars)
10. Guest `create` starting `visitCount` at `999` instead of `1`
11. Attacker `update` changing another guest's `name` or `enteredAt`
12. Attacker `update` updating `lastSeenAt` with mismatched `sessionToken`
