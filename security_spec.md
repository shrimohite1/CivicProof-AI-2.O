# CivicProof AI Security Specification (Payload-First Security TDD)

## 1. Data Invariants

1. **Identity & Anti-Privilege-Escalation**: A user cannot self-assign `role: "authority"` or `role: "admin"` when creating or updating `/users/{userId}` (except the bootstrapped platform administrator email when verified). Only an existing verified Administrator can update another user's `role`, `department`, or `active` status.
2. **PII Isolation**: User email addresses reside exclusively in `/users/{userId}/private/info` and are strictly unreadable to any user other than the account owner or an Administrator.
3. **Complaint Ownership & Initial State**: Newly created complaints must have `reporterUid == request.auth.uid`, `status == "Submitted"`, `supportCount == 0`, `hasResolutionMedia == false`, and `createdAt == request.time`.
4. **Atomic Support Endorsements**: A citizen can endorse a complaint at most once via `/complaints/{complaintId}/supports/{uid}`, and that creation must occur atomically alongside `supportCount == existing.supportCount + 1` on the parent complaint.
5. **Terminal State Locking**: Once a complaint reaches `Resolved` or `Rejected`, Citizens and Authorities can no longer mutate it; only an Administrator may override or reopen a terminal complaint.
6. **Public Query Guarding**: Unauthenticated or public list queries on `/complaints` can only match documents where `isPublic == true && isSuspicious == false`. Flagged suspicious complaints are isolated to the reporter, Authorities, and Administrators.
7. **Media Boundary Limits**: Uploaded images in `/complaints/{complaintId}/media/{mediaId}` are bounded to `<= 450000` characters, restricted to `image/jpeg`, `image/png`, or `image/webp`, and `resolution` media can only be uploaded by an Authority or Administrator.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Self-Admin Escalation**: Citizen creates `/users/{uid}` with `role: "admin"`. Expected: `PERMISSION_DENIED`.
2. **Shadow Field Injection on Complaint**: Citizen creates complaint with extra ghost field `isVerifiedByMayor: true`. Expected: `PERMISSION_DENIED`.
3. **Spoofed Reporter Identity**: User A creates complaint with `reporterUid: "user_B"`. Expected: `PERMISSION_DENIED`.
4. **Initial Status Shortcut**: Citizen creates complaint directly with `status: "Resolved"` and `supportCount: 999`. Expected: `PERMISSION_DENIED`.
5. **Unverified Email Write**: Authenticated token with `email_verified: false` attempts to create a complaint. Expected: `PERMISSION_DENIED`.
6. **ID Poisoning**: Attacker targets `/complaints/abc$bad_id` or a 300-character document ID. Expected: `PERMISSION_DENIED`.
7. **Timestamp Forgery**: Citizen submits `createdAt` backdated by 30 days instead of `request.time`. Expected: `PERMISSION_DENIED`.
8. **Double-Support / Non-Atomic Vote Inflation**: Citizen updates `supportCount` from 0 to 50 without creating `/supports/{uid}`. Expected: `PERMISSION_DENIED`.
9. **Citizen Unauthorized Status Mutation**: Citizen updates their own complaint's `status` to `"In Progress"` or `priority` to `"Critical"`. Expected: `PERMISSION_DENIED`.
10. **PII Blanket Read**: User B attempts `get` on `/users/user_A/private/info`. Expected: `PERMISSION_DENIED`.
11. **Terminal State Tampering**: Authority attempts to edit a complaint whose existing `status` is `"Resolved"`. Expected: `PERMISSION_DENIED`.
12. **Citizen Uploading Resolution Evidence**: Citizen attempts to create `/complaints/{id}/media/res_1` with `kind: "resolution"`. Expected: `PERMISSION_DENIED`.
