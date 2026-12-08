# CivicProof AI – From Civic Complaints to Verified Action

> **Verified Citizen Reporting, AI Municipal Triage, and Transparent Resolution Audit Ledger.**

---

## 1. Project Title

**CivicProof AI – From Civic Complaints to Verified Action**

---

## 2. Chosen Vertical

**Industries — Smart Cities, Civic Governance & Public Infrastructure**

---

## 3. Problem Identified

Urban residents regularly encounter hazardous potholes, overflowing garbage dumps, pressurized water leaks, unlit pedestrian crosswalks, and clogged storm drains. Yet traditional municipal grievance portals fail citizens and city engineers alike:
- **Unstructured Intake & Misrouting:** Free-text submissions lack clear hazard prioritization, causing critical safety hazards (such as live electrical poles near schools) to sit behind routine maintenance requests.
- **Duplicate Ticket Overload:** Neighbors independently submit dozens of redundant complaints for the exact same pothole or broken streetlight instead of consolidating community support on one trackable record.
- **Opaque Resolution Lifecycle:** Citizens receive little to no audit trail or verifiable photographic proof showing that a municipal crew inspected, repaired, and resolved the issue.
- **Privacy Exposure:** Unfiltered civic reports often leak personal phone numbers, Aadhaar/ID digits, UPI handles, or emails into third-party AI prompts or public logs.

---

## 4. Target Audience

- **Citizens & Neighborhood Associations:** Residents seeking a fast, privacy-safe, evidence-backed channel to report local infrastructure issues, endorse existing neighbor reports, and monitor real-time status updates.
- **Municipal Civic Authorities & Field Engineers:** Public Works, Sanitation, Water Utilities, Electrical, and Stormwater units needing prioritized AI dispatch briefs, progress logging, and resolution evidence uploads.
- **Municipal Administrators & Oversight Auditors:** Governance leads overseeing platform integrity, role-based access control (RBAC), spam/gibberish moderation, duplicate linking, and SLA resolution analytics.

---

## 5. Proposed Solution

**CivicProof AI** transforms citizen grievances into an accountable, auditable civic action ledger:
1. **Multimodal Gemini AI Triage (`POST /api/ai/analyze-complaint`):** Classifies complaints into 7 municipal categories, assigns safety-weighted priority (`Low`, `Medium`, `High`, `Critical`), generates a crisp dispatch summary, recommends the responsible municipal unit, and flags spam/gibberish submissions.
2. **Semantic Duplicate Detection (`POST /api/ai/check-duplicates`):** Scans active public complaints so residents can add an atomic endorsement vote (`Support Existing Report Instead`) rather than flooding authorities with redundant tickets.
3. **Client-Side & Server-Side PII Firewall (`src/utils/piiSanitizer.ts`):** Strips HTML markup, enforces a `5000`-character limit, and deterministically masks Indian phone numbers (`[PHONE_1]`), 12-digit ID/Aadhaar numbers (`[ID_1]`), UPI handles (`[UPI_1]`), and emails (`[EMAIL_1]`) locally before any external AI API call.
4. **Deterministic Offline Triage Fallback (`src/utils/civicTriage.ts`):** Guarantees seamless classification, priority scoring, SLA assignment (`4h` / `24h` / `72h` / `168h`), and duplicate matching even if `GEMINI_API_KEY` is unconfigured or offline.
5. **Backend-Enforced RBAC & Firestore Eight Pillars:** Separates Citizen, Civic Authority, and Administrator privileges across verified Firebase ID tokens (`server.ts`) and granular `firestore.rules` (isolated private PII subcollections, server timestamps, atomic endorsement increments, and locked terminal states).

---

## 6. Approach & Logic

### System Architecture

```text
+-------------------------------------------------------------------------+
|                    Browser Client (React 19 + Vite + Tailwind)          |
|  - Skip-to-content & WCAG 2.1 AA landmarks, aria-live regions           |
|  - Client PII Firewall (piiSanitizer.ts): masks PHONE/ID/UPI/EMAIL      |
|  - Deterministic Offline Fallback (civicTriage.ts) if AI is offline     |
+--------------------+----------------------------------+-----------------+
                     | HTTPS + Firebase Bearer ID Token | Firebase SDK
                     v                                  v
+----------------------------------------+   +----------------------------+
|   Express Backend (server.ts)          |   | Firebase Auth & Firestore  |
| - firebase-admin verifyIdToken()       |   | - users/{uid}/private/info |
| - RBAC middleware: citizen/auth/admin  |   | - complaints/{id} + media  |
| - /api/ai/* -> Gemini API (Server Key) |   | - updates/ + supports/     |
| - /api/complaints/:id/status -> Commit |   | - firestore.rules RBAC     |
+----------------------------------------+   +----------------------------+
```

### Key Triage & Integrity Rules
- **PII Scrubbing Order:** HTML tags stripped -> 12-digit IDs masked (`[ID_N]`) -> Indian `+91`/10-digit mobiles masked (`[PHONE_N]`) -> UPI handles masked (`[UPI_N]`) -> emails masked (`[EMAIL_N]`).
- **Priority & SLA Assignment:** Critical hazards (electrocution, live wires, open manholes, flooding, school/hospital proximity) map to a `4`-hour SLA; High hazards map to `24` hours; Medium to `72` hours; Low to `168` hours.
- **Terminal State Immutability:** Once a complaint reaches `Resolved` or `Rejected`, field Authorities are blocked at both `server.ts` (`HTTP 409`) and `firestore.rules` from modifying it; only an Administrator can reopen or moderate terminal tickets.

---

## 7. Technology Stack

- **Frontend:** React 19, TypeScript (Strict Mode), Vite 8, Tailwind CSS v4, React Router v7, Lucide React
- **Backend:** Node.js, Express 4, `tsx`, Firebase Admin SDK (`firebase-admin/auth`)
- **Database & Auth:** Firebase Firestore (with Eight Pillars security rules), Firebase Authentication (Google Sign-In)
- **AI Engine:** Google Gemini API (`@google/genai`) + deterministic offline rule-based triage engine (`src/utils/civicTriage.ts`)
- **Security & Testing:** Vercel Security Headers (`vercel.json`), Vitest 5, JSDOM, React Testing Library, ESLint Security Rules linter

---

## 8. How It Works

1. **Authenticate:** Citizens, Civic Authorities, and Administrators sign in with verified Google accounts (`AuthContext.tsx`), which syncs with `users/{uid}` and verifies claims via `/api/auth/session`.
2. **Report & Triage:** On `/report`, a citizen enters title, location, ward, description, and an optional compressed photo (`compressImageFile`). Locally scrubbed text is sent to `/api/ai/analyze-complaint` (or falls back to `classifyComplaintOffline`).
3. **Prevent Duplicates:** Clicking **Check for Duplicates** scans open neighborhood tickets so citizens can endorse an existing report atomically via Firestore `writeBatch` (`supports/{uid}` + `increment(1)`).
4. **Authority Dispatch & Verification:** Staff on `/authority` update status (`Submitted` -> `Under Review` -> `Assigned` -> `In Progress` -> `Resolved`), append official notes, upload before/after resolution proof, and dispatch real-time citizen notifications.
5. **Admin Governance & Analytics:** Administrators on `/admin` inspect aggregate metrics, manage user roles/departments/suspensions, seed sample civic cases, and moderate flagged or duplicate reports.

---

## 9. Deployment Instructions

### Prerequisites
- Node.js `20+`
- A Firebase project with Authentication (Google provider enabled) and Firestore database (`firebase-applet-config.json`)
- A Google Gemini API key (`GEMINI_API_KEY`) configured in environment secrets (optional for demo due to deterministic offline fallback)

### Local Development
```bash
npm install
cp .env.example .env
# Populate GEMINI_API_KEY in .env (keep secrets out of version control)
npm run dev
```

### Verification Commands
```bash
npm test              # Runs headless Vitest unit & smoke suite
npm run typecheck     # Strict TypeScript compilation check (tsc --noEmit)
npm run build         # Production Vite bundle build
```

### Cloud Deployment (Vercel Frontend + Render / Cloud Run Backend)
1. **Frontend (Vercel):** Connect the repository, set build command `npm run build` and output directory `dist`. `vercel.json` automatically configures `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`.
2. **Backend (Render / Cloud Run):** Set build command `npm install && npm run build`, start command `npm start`, and inject `GEMINI_API_KEY` and `NODE_ENV=production` in platform environment variables.
3. **Firestore Rules:** Deploy `/firestore.rules` to your Firebase project (`firebase deploy --only firestore:rules`).

---

## 10. Assumptions and Limitations

- **Client-Side Image Compression Cap:** Uploaded evidence and resolution photos are compressed client-side (`maxDimension = 960px`, JPEG under `430 KB`) so media documents stay cleanly within Firestore's `1 MiB` document limit without requiring separate object storage buckets.
- **Authentication Gate for Public Ledger Reads:** Per strict Firestore RBAC and privacy rules, signing in with a verified Google account is required to browse and endorse complaints on the live ledger.
- **Offline Lexical Duplicate Matching Limit:** When Gemini AI is offline, `detectDuplicatesOffline` uses normalized token Jaccard similarity (`>= 55%`) + category boost, whereas online Gemini semantic matching handles paraphrased street descriptions more broadly.

---

## 11. Live Application Link

- **Live Deployed Applet:** Hosted on Google AI Studio / Cloud Run (preview active on port `3000`)
- **Repository:** `<YOUR_GITHUB_REPOSITORY_URL>`
