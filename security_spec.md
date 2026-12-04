# Security Specification & Payload-First TDD — ReShoes Banjarbaru Firestore Rules

## 1. Data Invariants
1. **Default Deny Safety Net**: Any unmatched Firestore path is denied (`allow read, write: if false`).
2. **Verified Email Identity**: No unauthenticated or unverified-email (`email_verified == false`) requests may read or write workshop data.
3. **PII & Profile Isolation**: `/users/{userId}` can only be read/written by `request.auth.uid == userId`; `list` queries are disabled.
4. **Access & Invite Authorization**: `/workshops/{workshopId}/access/{accessId}` may only be created/deleted by a verified Workshop Owner (`shoesre7@gmail.com`, `rpratamamedia180922@gmail.com`, or active `OWNER` access doc). Non-owners may only `get` their own exact email slug doc and `update` only `status` (`INVITED` -> `ACTIVE`), `acceptedUid`, and `updatedAt`.
5. **Immutable Audit Fields & Server Timestamps**: `createdAt` must equal `request.time` on `create` and remain unchanged on `update`; `updatedAt` must equal `request.time`.
6. **Path Variable Hardening & Strict Keys**: Every document ID must match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every `create` validates exact required + allowed keys (`hasAll` + `hasOnly`).
7. **Sync Chunk Integrity**: Only verified active workshop members may read/write `/workshops/{workshopId}/syncChunks/{chunkId}` (`core`, `orders`, `production`, `finance`), with `updatedByUid == request.auth.uid` and `updatedByEmail.lower() == request.auth.token.email.lower()`.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated Read**: Read `/workshops/reshoes_main/syncChunks/orders` with `request.auth == null`.
2. **Unverified Email Spoof**: Write `/workshops/reshoes_main/access/shoesre7_gmail_com` with `email: "shoesre7@gmail.com"` and `email_verified: false`.
3. **Shadow Field Injection**: Create `/users/u1` including extra ghost field `isAdmin: true`.
4. **Cross-User Profile Read**: User `u2` reads `/users/u1`.
5. **Privilege Escalation on Invite Accept**: Invited technician updates their `/workshops/reshoes_main/access/tek_gmail_com` changing `role` from `'TECHNICIAN'` to `'OWNER'`.
6. **Non-Owner Invite Creation**: Technician creates `/workshops/reshoes_main/access/friend_gmail_com`.
7. **Path ID Poisoning**: Write `/workshops/reshoes_main/access/invalid@id!` with illegal characters or `> 128` chars.
8. **Timestamp Spoofing**: Create `/users/u1` with client-forged `createdAt` not equal to `request.time`.
9. **Immutable Timestamp Mutation**: Update `/users/u1` changing `createdAt`.
10. **Outsider SyncChunk Read**: Verified user not in `/workshops/reshoes_main/access/*` reads `/workshops/reshoes_main/syncChunks/core`.
11. **Impersonated SyncChunk Write**: Workshop member writes `syncChunks/core` with `updatedByUid: "someone_else"`.
12. **Blanket User List Scraping**: Authenticated user runs `list` on `/users`.
