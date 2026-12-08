# CivicProof AI Security Policy & Hardening Overview

## 1. Threat Model & Trust Boundaries
- **Browser Client**: Untrusted execution environment. Never stores `GEMINI_API_KEY` or private service credentials. Scrubs sensitive citizen PII before sending complaint text to AI triage routes.
- **Express Backend (`/api/*`)**: Verifies Firebase ID tokens (`adminAuth.verifyIdToken(token)`) and enforces role-based access control (`citizen`, `authority`, `admin`) prior to mutating state or invoking Gemini AI.
- **Firestore Database (`firestore.rules`)**: Enforces Eight Pillars schema validation, server timestamp integrity (`request.time`), PII subcollection isolation (`/users/{uid}/private/info`), terminal state locking (`Resolved` / `Rejected`), and atomic vote increments (`existsAfter` / `getAfter`).

## 2. Client-Side PII Firewall (`src/utils/piiSanitizer.ts`)
Before complaint payloads are dispatched to AI triage or duplicate-detection routes, `sanitizePii` strips HTML tags (`<[^>]*>`), enforces a `5000`-character length cap, and deterministically masks:
- Indian mobile numbers (`+91...` / 10-digit numbers) -> `[PHONE_1]`, `[PHONE_2]`, ...
- 12-digit Aadhaar / national ID patterns -> `[ID_1]`, `[ID_2]`, ...
- UPI handles (`@okaxis`, `@ybl`, `@upi`, `@paytm`, etc.) -> `[UPI_1]`, `[UPI_2]`, ...
- Email addresses -> `[EMAIL_1]`, `[EMAIL_2]`, ...

## 3. Static Code & API Guardrails
- Zero `new RegExp(variable)` constructors (only static regex literals to prevent ReDoS).
- Zero `dangerouslySetInnerHTML` usage across React components.
- Zero dynamic `fs` or `path.join` paths from untrusted inputs.
- Cryptographically random `crypto.randomUUID()` ticket, update, media, and notification IDs.
- Hardened HTTP response headers defined in `vercel.json` (`Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`).

## 4. Reporting Security Issues
If you discover a security concern in CivicProof AI, please report it privately to the project maintainers before public disclosure and review `firestore.rules` prior to production deployment.
