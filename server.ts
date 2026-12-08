import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { GoogleGenAI, Type } from '@google/genai';
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_PRIORITIES,
  COMPLAINT_STATUSES,
  VALIDATION_LIMITS,
  type AiAnalysisResult,
  type ComplaintCategory,
  type ComplaintPriority,
  type ComplaintStatus,
  type DuplicateCheckResult,
  type UserRole,
} from './src/types/civic.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
if (!fs.existsSync(configPath)) {
  throw new Error('Missing firebase-applet-config.json in project root.');
}
const firebaseConfig: FirebaseAppletConfig = JSON.parse(
  fs.readFileSync(configPath, 'utf-8')
);

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const BOOTSTRAPPED_ADMIN_EMAIL = 'officialbharatlux@gmail.com';
const GEMINI_MODEL = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// ---------------------------------------------------------------------------
// Firestore REST API Helpers (forwards caller's verified Firebase ID token)
// ---------------------------------------------------------------------------
const FIRESTORE_DB =
  firebaseConfig.firestoreDatabaseId &&
  firebaseConfig.firestoreDatabaseId !== '(default)'
    ? firebaseConfig.firestoreDatabaseId
    : '(default)';

const FIRESTORE_DOC_ROOT = `projects/${firebaseConfig.projectId}/databases/${FIRESTORE_DB}/documents`;
const FIRESTORE_BASE_URL = `https://firestore.googleapis.com/v1/${FIRESTORE_DOC_ROOT}`;

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null }
  | { mapValue: { fields: Record<string, FirestoreValue> } };

function decodeFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('mapValue' in val) {
    const obj: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields ?? {})) {
      obj[k] = decodeFirestoreValue(v);
    }
    return obj;
  }
  return undefined;
}

function decodeFirestoreDoc(doc: {
  name?: string;
  fields?: Record<string, FirestoreValue>;
}): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    result[k] = decodeFirestoreValue(v);
  }
  if (!result.id && doc.name) {
    result.id = doc.name.split('/').pop();
  }
  return result;
}

function encodeFirestoreValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      fields[k] = encodeFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

async function firestoreGetDoc(
  docPath: string,
  idToken?: string
): Promise<Record<string, unknown> | null> {
  const headers: Record<string, string> = {};
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  const res = await fetch(`${FIRESTORE_BASE_URL}/${docPath}`, { headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore GET ${docPath} failed (${res.status}): ${errText}`);
  }
  const data = (await res.json()) as {
    name?: string;
    fields?: Record<string, FirestoreValue>;
  };
  return decodeFirestoreDoc(data);
}

async function firestoreRunQuery(
  structuredQuery: Record<string, unknown>,
  idToken?: string
): Promise<Record<string, unknown>[]> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  const res = await fetch(`${FIRESTORE_BASE_URL}:runQuery`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ structuredQuery }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore runQuery failed (${res.status}): ${errText}`);
  }
  const rows = (await res.json()) as Array<{
    document?: { name?: string; fields?: Record<string, FirestoreValue> };
  }>;
  return rows
    .filter((row) => row.document)
    .map((row) => decodeFirestoreDoc(row.document!));
}

interface FirestoreCommitWrite {
  update?: {
    name: string;
    fields: Record<string, FirestoreValue>;
  };
  updateMask?: { fieldPaths: string[] };
  currentDocument?: { exists?: boolean };
  transform?: {
    document: string;
    fieldTransforms: Array<{
      fieldPath: string;
      setToServerValue?: 'REQUEST_TIME';
      increment?: { integerValue: string };
    }>;
  };
}

async function firestoreCommit(
  writes: FirestoreCommitWrite[],
  idToken: string
): Promise<void> {
  const res = await fetch(`${FIRESTORE_BASE_URL}:commit`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ writes }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore commit failed (${res.status}): ${errText}`);
  }
}

// ---------------------------------------------------------------------------
// Authentication & Backend RBAC Middleware
// ---------------------------------------------------------------------------
interface AuthenticatedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  role: UserRole;
  department: string;
  active: boolean;
  idToken: string;
}

interface AuthenticatedRequest extends Request {
  authUser?: AuthenticatedUser;
}

async function resolveAuthenticatedUser(
  idToken: string
): Promise<AuthenticatedUser> {
  const decoded = await adminAuth.verifyIdToken(idToken);
  const uid = decoded.uid;
  const email = (decoded.email ?? '').toLowerCase();
  const emailVerified = decoded.email_verified === true;
  const fallbackName =
    typeof decoded.name === 'string' && decoded.name.trim().length > 0
      ? decoded.name.trim().slice(0, 100)
      : email.split('@')[0] || 'Citizen';

  if (!emailVerified) {
    throw new Error('UNVERIFIED_EMAIL');
  }

  let role: UserRole = 'citizen';
  let department = '';
  let active = true;
  let displayName = fallbackName;

  if (email === BOOTSTRAPPED_ADMIN_EMAIL) {
    role = 'admin';
    department = 'Civic Oversight & Administration';
  }

  try {
    const profile = await firestoreGetDoc(`users/${uid}`, idToken);
    if (profile) {
      if (
        profile.role === 'admin' ||
        profile.role === 'authority' ||
        profile.role === 'citizen'
      ) {
        role =
          email === BOOTSTRAPPED_ADMIN_EMAIL
            ? 'admin'
            : (profile.role as UserRole);
      }
      if (typeof profile.department === 'string') {
        department = profile.department;
      }
      if (typeof profile.displayName === 'string' && profile.displayName) {
        displayName = profile.displayName;
      }
      if (typeof profile.active === 'boolean') {
        active = profile.active;
      }
    }
  } catch {
    // If profile read fails before first-run creation, bootstrapped admin still resolves; citizens stay citizen.
  }

  return {
    uid,
    email,
    emailVerified,
    displayName,
    role,
    department,
    active,
    idToken,
  };
}

async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Bearer authorization token.' });
      return;
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token || token.length > 8192) {
      res.status(401).json({ error: 'Invalid authorization token.' });
      return;
    }

    const user = await resolveAuthenticatedUser(token);
    if (!user.active) {
      res.status(403).json({
        error: 'Your account has been suspended by an administrator.',
      });
      return;
    }

    req.authUser = user;
    next();
  } catch (err) {
    if (err instanceof Error && err.message === 'UNVERIFIED_EMAIL') {
      res.status(403).json({ error: 'Verified email address is required.' });
      return;
    }
    res.status(401).json({ error: 'Authentication verification failed.' });
  }
}

function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      res.status(403).json({
        error: `Access denied. Required role: ${allowedRoles.join(' or ')}.`,
      });
      return;
    }
    next();
  };
}

function validateIdParam(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (!VALIDATION_LIMITS.ID_PATTERN.test(raw)) return null;
  return raw;
}

function sanitizeShortId(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// ---------------------------------------------------------------------------
// Express App & Routes
// ---------------------------------------------------------------------------
async function createAppServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'CivicProof AI', timestamp: new Date().toISOString() });
  });

  // Verified session inspection
  app.get(
    '/api/auth/session',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const u = req.authUser!;
      res.json({
        uid: u.uid,
        email: u.email,
        displayName: u.displayName,
        role: u.role,
        department: u.department,
        active: u.active,
      });
    }
  );

  // -------------------------------------------------------------------------
  // Gemini AI: Complaint Classification, Priority Assessment & Summary
  // -------------------------------------------------------------------------
  app.post(
    '/api/ai/analyze-complaint',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as Record<string, unknown>;
        const title =
          typeof body.title === 'string' ? body.title.trim() : '';
        const description =
          typeof body.description === 'string' ? body.description.trim() : '';
        const location =
          typeof body.location === 'string' ? body.location.trim() : '';
        const imageBase64 =
          typeof body.imageBase64 === 'string' ? body.imageBase64 : '';
        const imageMimeType =
          typeof body.imageMimeType === 'string' ? body.imageMimeType : '';

        if (
          title.length < VALIDATION_LIMITS.TITLE_MIN ||
          title.length > VALIDATION_LIMITS.TITLE_MAX
        ) {
          res.status(400).json({
            error: `Title must be between ${VALIDATION_LIMITS.TITLE_MIN} and ${VALIDATION_LIMITS.TITLE_MAX} characters.`,
          });
          return;
        }
        if (
          description.length < VALIDATION_LIMITS.DESCRIPTION_MIN ||
          description.length > VALIDATION_LIMITS.DESCRIPTION_MAX
        ) {
          res.status(400).json({
            error: `Description must be between ${VALIDATION_LIMITS.DESCRIPTION_MIN} and ${VALIDATION_LIMITS.DESCRIPTION_MAX} characters.`,
          });
          return;
        }
        if (
          location.length < VALIDATION_LIMITS.LOCATION_MIN ||
          location.length > VALIDATION_LIMITS.LOCATION_MAX
        ) {
          res.status(400).json({
            error: `Location must be between ${VALIDATION_LIMITS.LOCATION_MIN} and ${VALIDATION_LIMITS.LOCATION_MAX} characters.`,
          });
          return;
        }

        const ai = getGeminiClient();

        const parts: Array<
          | { text: string }
          | { inlineData: { mimeType: string; data: string } }
        > = [];

        if (
          imageBase64 &&
          ['image/jpeg', 'image/png', 'image/webp'].includes(imageMimeType) &&
          imageBase64.length <= 1_400_000
        ) {
          const cleanBase64 = imageBase64.includes(',')
            ? imageBase64.split(',')[1]
            : imageBase64;
          parts.push({
            inlineData: {
              mimeType: imageMimeType,
              data: cleanBase64,
            },
          });
        }

        parts.push({
          text: [
            `Analyze the following citizen civic complaint and optional photograph:`,
            `Title: ${title}`,
            `Location: ${location}`,
            `Description: ${description}`,
            ``,
            `Classify it into one exact category from: ${COMPLAINT_CATEGORIES.join(', ')}.`,
            `Assess priority (Low, Medium, High, Critical) based on physical hazard severity, public safety urgency, and community impact.`,
            `Provide a crisp 1-2 sentence executive civic summary (aiSummary) suitable for municipal dispatch, and concise priorityReasoning.`,
            `Recommend the responsible municipal department.`,
            `Evaluate authenticity: mark isSuspicious=true ONLY if the report is gibberish, obvious spam, offensive nonsense, or clearly fabricated/contradictory with the photo; otherwise false.`,
          ].join('\n'),
        });

        const response = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: { parts },
          config: {
            systemInstruction:
              'You are a municipal civic triage AI for CivicProof AI. Return accurate, concise, structured JSON classifications for urban infrastructure and civic reports.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                category: {
                  type: Type.STRING,
                  description:
                    'Exact category from Potholes & Roads, Garbage Accumulation, Water Leakage, Broken Streetlights, Drainage & Sewage, Public Infrastructure, or Other Community Issue.',
                },
                suggestedPriority: {
                  type: Type.STRING,
                  description: 'One of Low, Medium, High, Critical.',
                },
                priorityReasoning: {
                  type: Type.STRING,
                  description:
                    'Concise 1-2 sentence rationale covering safety risk and public impact.',
                },
                aiSummary: {
                  type: Type.STRING,
                  description:
                    'Executive 1-2 sentence dispatch summary under 350 characters.',
                },
                recommendedDepartment: {
                  type: Type.STRING,
                  description:
                    'Responsible municipal department name.',
                },
                isSuspicious: {
                  type: Type.BOOLEAN,
                  description:
                    'True only if spam, gibberish, or clearly invalid submission.',
                },
                suspiciousReason: {
                  type: Type.STRING,
                  description: 'Reason if suspicious, otherwise empty string.',
                },
              },
              required: [
                'category',
                'suggestedPriority',
                'priorityReasoning',
                'aiSummary',
                'recommendedDepartment',
                'isSuspicious',
                'suspiciousReason',
              ],
            },
          },
        });

        const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<AiAnalysisResult>;
        const safeCategory: ComplaintCategory = COMPLAINT_CATEGORIES.includes(
          parsed.category as ComplaintCategory
        )
          ? (parsed.category as ComplaintCategory)
          : 'Other Community Issue';

        const safePriority: ComplaintPriority = COMPLAINT_PRIORITIES.includes(
          parsed.suggestedPriority as ComplaintPriority
        )
          ? (parsed.suggestedPriority as ComplaintPriority)
          : 'Medium';

        const result: AiAnalysisResult = {
          category: safeCategory,
          suggestedPriority: safePriority,
          priorityReasoning: String(
            parsed.priorityReasoning ?? 'Assessed based on reported municipal impact.'
          ).slice(0, 480),
          aiSummary: String(
            parsed.aiSummary ?? `${safeCategory} reported at ${location}.`
          ).slice(0, 480),
          recommendedDepartment: String(
            parsed.recommendedDepartment ?? 'Public Works & Roads'
          ).slice(0, 100),
          isSuspicious: Boolean(parsed.isSuspicious),
          suspiciousReason: parsed.isSuspicious
            ? String(parsed.suspiciousReason ?? 'Flagged for manual review.').slice(0, 280)
            : '',
        };

        res.json(result);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'AI analysis failed.';
        const statusCode = message.includes('RESOURCE_EXHAUSTED')
          ? 429
          : message.includes('API_KEY') || message.includes('GEMINI_API_KEY')
            ? 503
            : 500;
        res.status(statusCode).json({ error: message });
      }
    }
  );

  // -------------------------------------------------------------------------
  // Gemini AI: Semantic Duplicate Complaint Detection
  // -------------------------------------------------------------------------
  app.post(
    '/api/ai/check-duplicates',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as Record<string, unknown>;
        const title =
          typeof body.title === 'string' ? body.title.trim() : '';
        const description =
          typeof body.description === 'string' ? body.description.trim() : '';
        const location =
          typeof body.location === 'string' ? body.location.trim() : '';
        const category =
          typeof body.category === 'string' ? body.category.trim() : '';

        if (!title || !description || !location) {
          res.status(400).json({
            error: 'Title, description, and location are required for duplicate detection.',
          });
          return;
        }

        // Fetch recent active public complaints directly from Firestore via caller's token
        const existingDocs = await firestoreRunQuery(
          {
            from: [{ collectionId: 'complaints' }],
            where: {
              compositeFilter: {
                op: 'AND',
                filters: [
                  {
                    fieldFilter: {
                      field: { fieldPath: 'isPublic' },
                      op: 'EQUAL',
                      value: { booleanValue: true },
                    },
                  },
                  {
                    fieldFilter: {
                      field: { fieldPath: 'isSuspicious' },
                      op: 'EQUAL',
                      value: { booleanValue: false },
                    },
                  },
                ],
              },
            },
            limit: 30,
          },
          req.authUser!.idToken
        );

        const activeCandidates = existingDocs
          .filter((d) => d.status !== 'Resolved' && d.status !== 'Rejected')
          .map((d) => ({
            id: String(d.id ?? ''),
            title: String(d.title ?? ''),
            category: String(d.category ?? ''),
            location: String(d.location ?? ''),
            ward: String(d.ward ?? ''),
            description: String(d.description ?? '').slice(0, 220),
            status: String(d.status ?? ''),
          }));

        if (activeCandidates.length === 0) {
          const emptyRes: DuplicateCheckResult = {
            isDuplicate: false,
            matchedComplaintId: '',
            matchedTitle: '',
            similarityScore: 0,
            reasoning: 'No active complaints match this issue or location.',
          };
          res.json(emptyRes);
          return;
        }

        const ai = getGeminiClient();
        const response = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: [
            `New Complaint Draft:`,
            `- Title: ${title}`,
            `- Category: ${category}`,
            `- Location: ${location}`,
            `- Description: ${description}`,
            ``,
            `Existing Active Complaints (JSON):`,
            JSON.stringify(activeCandidates),
            ``,
            `Determine if the new draft describes the exact same physical civic issue at the same or immediately adjacent location as one of the existing active complaints.`,
            `Only set isDuplicate=true if similarityScore >= 70 (same problem and overlapping location). Otherwise set isDuplicate=false and matchedComplaintId="".`,
          ].join('\n'),
          config: {
            systemInstruction:
              'You detect duplicate civic issue reports accurately so citizens can endorse existing issues instead of creating redundant tickets.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                isDuplicate: { type: Type.BOOLEAN },
                matchedComplaintId: { type: Type.STRING },
                matchedTitle: { type: Type.STRING },
                similarityScore: { type: Type.INTEGER },
                reasoning: { type: Type.STRING },
              },
              required: [
                'isDuplicate',
                'matchedComplaintId',
                'matchedTitle',
                'similarityScore',
                'reasoning',
              ],
            },
          },
        });

        const parsed = JSON.parse(
          (response.text ?? '{}').trim()
        ) as Partial<DuplicateCheckResult>;

        const validMatch = activeCandidates.find(
          (c) => c.id === parsed.matchedComplaintId
        );

        const result: DuplicateCheckResult = {
          isDuplicate: Boolean(parsed.isDuplicate && validMatch),
          matchedComplaintId: validMatch ? validMatch.id : '',
          matchedTitle: validMatch ? validMatch.title : '',
          similarityScore: Math.max(
            0,
            Math.min(100, Number(parsed.similarityScore ?? 0))
          ),
          reasoning: String(
            parsed.reasoning ?? 'Evaluated against active municipal reports.'
          ).slice(0, 350),
        };

        res.json(result);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Duplicate detection failed.';
        res.status(500).json({ error: message });
      }
    }
  );

  // -------------------------------------------------------------------------
  // Public & Role-Scoped Complaints List REST API
  // -------------------------------------------------------------------------
  app.get('/api/complaints', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const header = req.headers.authorization;
      let idToken: string | undefined;
      let role: UserRole = 'citizen';

      if (header && header.startsWith('Bearer ')) {
        idToken = header.slice('Bearer '.length).trim();
        const user = await resolveAuthenticatedUser(idToken);
        role = user.role;
      }

      const structuredQuery =
        role === 'admin' || role === 'authority'
          ? {
              from: [{ collectionId: 'complaints' }],
              limit: 100,
            }
          : {
              from: [{ collectionId: 'complaints' }],
              where: {
                compositeFilter: {
                  op: 'AND',
                  filters: [
                    {
                      fieldFilter: {
                        field: { fieldPath: 'isPublic' },
                        op: 'EQUAL',
                        value: { booleanValue: true },
                      },
                    },
                    {
                      fieldFilter: {
                        field: { fieldPath: 'isSuspicious' },
                        op: 'EQUAL',
                        value: { booleanValue: false },
                      },
                    },
                  ],
                },
              },
              limit: 100,
            };

      const complaints = await firestoreRunQuery(structuredQuery, idToken);
      res.json({ complaints });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to fetch complaints.';
      res.status(500).json({ error: message });
    }
  });

  // -------------------------------------------------------------------------
  // Authority & Admin: Update Complaint Status, Priority, Notes & Evidence
  // -------------------------------------------------------------------------
  app.post(
    '/api/complaints/:id/status',
    requireAuth,
    requireRole('authority', 'admin'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const complaintId = validateIdParam(req.params.id);
        if (!complaintId) {
          res.status(400).json({ error: 'Invalid complaint ID.' });
          return;
        }

        const body = req.body as Record<string, unknown>;
        const status = body.status as ComplaintStatus;
        const priority = body.priority as ComplaintPriority | undefined;
        const note = typeof body.note === 'string' ? body.note.trim() : '';
        const assignedDepartment =
          typeof body.assignedDepartment === 'string'
            ? body.assignedDepartment.trim().slice(0, 100)
            : undefined;
        const resolutionDataUrl =
          typeof body.resolutionDataUrl === 'string'
            ? body.resolutionDataUrl
            : '';
        const resolutionMimeType =
          typeof body.resolutionMimeType === 'string'
            ? body.resolutionMimeType
            : '';

        if (!COMPLAINT_STATUSES.includes(status)) {
          res.status(400).json({ error: 'Invalid status value.' });
          return;
        }
        if (priority && !COMPLAINT_PRIORITIES.includes(priority)) {
          res.status(400).json({ error: 'Invalid priority value.' });
          return;
        }
        if (
          note.length < VALIDATION_LIMITS.NOTE_MIN ||
          note.length > VALIDATION_LIMITS.NOTE_MAX
        ) {
          res.status(400).json({
            error: `Progress note must be between ${VALIDATION_LIMITS.NOTE_MIN} and ${VALIDATION_LIMITS.NOTE_MAX} characters.`,
          });
          return;
        }

        const actor = req.authUser!;
        const existing = await firestoreGetDoc(
          `complaints/${complaintId}`,
          actor.idToken
        );
        if (!existing) {
          res.status(404).json({ error: 'Complaint not found.' });
          return;
        }

        const existingStatus = String(existing.status ?? '');
        if (
          actor.role === 'authority' &&
          (existingStatus === 'Resolved' || existingStatus === 'Rejected')
        ) {
          res.status(409).json({
            error:
              'Terminal complaints (Resolved or Rejected) are locked. Only an Administrator can reopen them.',
          });
          return;
        }

        const hasValidResolutionMedia =
          resolutionDataUrl.length >= 20 &&
          resolutionDataUrl.length <= 450000 &&
          ['image/jpeg', 'image/png', 'image/webp'].includes(resolutionMimeType);

        const updateId = `upd_${sanitizeShortId()}`;
        const notifId = `ntf_${sanitizeShortId()}`;
        const mediaId = `res_${sanitizeShortId()}`;

        const complaintDocName = `${FIRESTORE_DOC_ROOT}/complaints/${complaintId}`;
        const updateDocName = `${FIRESTORE_DOC_ROOT}/complaints/${complaintId}/updates/${updateId}`;
        const reporterUid = String(existing.reporterUid ?? '');
        const notifDocName = `${FIRESTORE_DOC_ROOT}/users/${reporterUid}/notifications/${notifId}`;

        const fieldsToUpdate: Record<string, FirestoreValue> = {
          status: encodeFirestoreValue(status),
          assignedAuthorityUid: encodeFirestoreValue(actor.uid),
        };
        const maskPaths = ['status', 'assignedAuthorityUid', 'updatedAt'];

        if (priority) {
          fieldsToUpdate.priority = encodeFirestoreValue(priority);
          maskPaths.push('priority');
        }
        if (assignedDepartment !== undefined) {
          fieldsToUpdate.assignedDepartment =
            encodeFirestoreValue(assignedDepartment);
          maskPaths.push('assignedDepartment');
        } else if (actor.department && !existing.assignedDepartment) {
          fieldsToUpdate.assignedDepartment = encodeFirestoreValue(
            actor.department
          );
          maskPaths.push('assignedDepartment');
        }
        if (hasValidResolutionMedia) {
          fieldsToUpdate.hasResolutionMedia = encodeFirestoreValue(true);
          maskPaths.push('hasResolutionMedia');
        }

        const writes: FirestoreCommitWrite[] = [
          {
            update: {
              name: complaintDocName,
              fields: fieldsToUpdate,
            },
            updateMask: { fieldPaths: maskPaths },
            currentDocument: { exists: true },
          },
          {
            transform: {
              document: complaintDocName,
              fieldTransforms: [
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          },
          {
            update: {
              name: updateDocName,
              fields: {
                id: encodeFirestoreValue(updateId),
                complaintId: encodeFirestoreValue(complaintId),
                authorUid: encodeFirestoreValue(actor.uid),
                authorName: encodeFirestoreValue(actor.displayName),
                authorRole: encodeFirestoreValue(actor.role),
                status: encodeFirestoreValue(status),
                note: encodeFirestoreValue(note),
              },
            },
            currentDocument: { exists: false },
          },
          {
            transform: {
              document: updateDocName,
              fieldTransforms: [
                { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          },
        ];

        if (hasValidResolutionMedia) {
          const mediaDocName = `${FIRESTORE_DOC_ROOT}/complaints/${complaintId}/media/${mediaId}`;
          writes.push(
            {
              update: {
                name: mediaDocName,
                fields: {
                  id: encodeFirestoreValue(mediaId),
                  complaintId: encodeFirestoreValue(complaintId),
                  uploaderUid: encodeFirestoreValue(actor.uid),
                  kind: encodeFirestoreValue('resolution'),
                  mimeType: encodeFirestoreValue(resolutionMimeType),
                  dataUrl: encodeFirestoreValue(resolutionDataUrl),
                },
              },
              currentDocument: { exists: false },
            },
            {
              transform: {
                document: mediaDocName,
                fieldTransforms: [
                  { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                ],
              },
            }
          );
        }

        if (reporterUid && VALIDATION_LIMITS.ID_PATTERN.test(reporterUid)) {
          writes.push(
            {
              update: {
                name: notifDocName,
                fields: {
                  id: encodeFirestoreValue(notifId),
                  userId: encodeFirestoreValue(reporterUid),
                  complaintId: encodeFirestoreValue(complaintId),
                  complaintTitle: encodeFirestoreValue(
                    String(existing.title ?? 'Civic Report').slice(0, 140)
                  ),
                  status: encodeFirestoreValue(status),
                  message: encodeFirestoreValue(
                    `Status changed to ${status}: ${note}`.slice(0, 400)
                  ),
                  read: encodeFirestoreValue(false),
                },
              },
              currentDocument: { exists: false },
            },
            {
              transform: {
                document: notifDocName,
                fieldTransforms: [
                  { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                ],
              },
            }
          );
        }

        await firestoreCommit(writes, actor.idToken);
        res.json({ ok: true, complaintId, status, updateId });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Status update failed.';
        res.status(500).json({ error: message });
      }
    }
  );

  // -------------------------------------------------------------------------
  // Citizen: Atomic Community Support Endorsement
  // -------------------------------------------------------------------------
  app.post(
    '/api/complaints/:id/support',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const complaintId = validateIdParam(req.params.id);
        if (!complaintId) {
          res.status(400).json({ error: 'Invalid complaint ID.' });
          return;
        }
        const actor = req.authUser!;
        const existingSupport = await firestoreGetDoc(
          `complaints/${complaintId}/supports/${actor.uid}`,
          actor.idToken
        );
        if (existingSupport) {
          res
            .status(409)
            .json({ error: 'You have already supported this complaint.' });
          return;
        }

        const complaintDocName = `${FIRESTORE_DOC_ROOT}/complaints/${complaintId}`;
        const supportDocName = `${FIRESTORE_DOC_ROOT}/complaints/${complaintId}/supports/${actor.uid}`;

        await firestoreCommit(
          [
            {
              update: {
                name: supportDocName,
                fields: {
                  uid: encodeFirestoreValue(actor.uid),
                  complaintId: encodeFirestoreValue(complaintId),
                },
              },
              currentDocument: { exists: false },
            },
            {
              transform: {
                document: supportDocName,
                fieldTransforms: [
                  { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                ],
              },
            },
            {
              transform: {
                document: complaintDocName,
                fieldTransforms: [
                  { fieldPath: 'supportCount', increment: { integerValue: '1' } },
                  { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                ],
              },
            },
          ],
          actor.idToken
        );

        res.json({ ok: true, complaintId });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Support action failed.';
        res.status(500).json({ error: message });
      }
    }
  );

  // -------------------------------------------------------------------------
  // Admin-Only: User Role & Authority Account Management
  // -------------------------------------------------------------------------
  app.patch(
    '/api/admin/users/:uid/role',
    requireAuth,
    requireRole('admin'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const targetUid = validateIdParam(req.params.uid);
        if (!targetUid) {
          res.status(400).json({ error: 'Invalid target user ID.' });
          return;
        }
        const body = req.body as Record<string, unknown>;
        const role = body.role as UserRole;
        const department =
          typeof body.department === 'string'
            ? body.department.trim().slice(0, 100)
            : '';
        const active =
          typeof body.active === 'boolean' ? body.active : true;

        if (!['citizen', 'authority', 'admin'].includes(role)) {
          res.status(400).json({ error: 'Invalid role specified.' });
          return;
        }
        if (targetUid === req.authUser!.uid && !active) {
          res
            .status(400)
            .json({ error: 'Administrators cannot suspend their own account.' });
          return;
        }

        const userDocName = `${FIRESTORE_DOC_ROOT}/users/${targetUid}`;
        await firestoreCommit(
          [
            {
              update: {
                name: userDocName,
                fields: {
                  role: encodeFirestoreValue(role),
                  department: encodeFirestoreValue(department),
                  active: encodeFirestoreValue(active),
                },
              },
              updateMask: { fieldPaths: ['role', 'department', 'active'] },
              currentDocument: { exists: true },
            },
            {
              transform: {
                document: userDocName,
                fieldTransforms: [
                  { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                ],
              },
            },
          ],
          req.authUser!.idToken
        );

        res.json({ ok: true, uid: targetUid, role, department, active });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Role update failed.';
        res.status(500).json({ error: message });
      }
    }
  );

  // -------------------------------------------------------------------------
  // Admin-Only: Moderate Suspicious / Duplicate Submissions
  // -------------------------------------------------------------------------
  app.patch(
    '/api/admin/complaints/:id/moderate',
    requireAuth,
    requireRole('admin'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const complaintId = validateIdParam(req.params.id);
        if (!complaintId) {
          res.status(400).json({ error: 'Invalid complaint ID.' });
          return;
        }

        const body = req.body as Record<string, unknown>;
        const fields: Record<string, FirestoreValue> = {};
        const maskPaths: string[] = ['updatedAt'];

        if (typeof body.isSuspicious === 'boolean') {
          fields.isSuspicious = encodeFirestoreValue(body.isSuspicious);
          maskPaths.push('isSuspicious');
        }
        if (typeof body.suspiciousReason === 'string') {
          fields.suspiciousReason = encodeFirestoreValue(
            body.suspiciousReason.trim().slice(0, 300)
          );
          maskPaths.push('suspiciousReason');
        }
        if (typeof body.isPublic === 'boolean') {
          fields.isPublic = encodeFirestoreValue(body.isPublic);
          maskPaths.push('isPublic');
        }
        if (typeof body.duplicateOfId === 'string') {
          fields.duplicateOfId = encodeFirestoreValue(
            body.duplicateOfId.trim().slice(0, 128)
          );
          maskPaths.push('duplicateOfId');
        }
        if (
          typeof body.status === 'string' &&
          COMPLAINT_STATUSES.includes(body.status as ComplaintStatus)
        ) {
          fields.status = encodeFirestoreValue(body.status);
          maskPaths.push('status');
        }

        if (maskPaths.length === 1) {
          res.status(400).json({ error: 'No valid moderation fields provided.' });
          return;
        }

        const docName = `${FIRESTORE_DOC_ROOT}/complaints/${complaintId}`;
        await firestoreCommit(
          [
            {
              update: { name: docName, fields },
              updateMask: { fieldPaths: maskPaths },
              currentDocument: { exists: true },
            },
            {
              transform: {
                document: docName,
                fieldTransforms: [
                  { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                ],
              },
            },
          ],
          req.authUser!.idToken
        );

        res.json({ ok: true, complaintId });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Moderation update failed.';
        res.status(500).json({ error: message });
      }
    }
  );

  // -------------------------------------------------------------------------
  // Admin & Authority: Server-Verified Analytics Aggregation
  // -------------------------------------------------------------------------
  app.get(
    '/api/admin/analytics',
    requireAuth,
    requireRole('admin', 'authority'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const complaints = await firestoreRunQuery(
          {
            from: [{ collectionId: 'complaints' }],
            limit: 250,
          },
          req.authUser!.idToken
        );

        const total = complaints.length;
        const resolved = complaints.filter((c) => c.status === 'Resolved').length;
        const inProgress = complaints.filter(
          (c) =>
            c.status === 'In Progress' ||
            c.status === 'Assigned' ||
            c.status === 'Under Review'
        ).length;
        const submitted = complaints.filter((c) => c.status === 'Submitted').length;
        const suspicious = complaints.filter((c) => c.isSuspicious === true).length;
        const duplicates = complaints.filter(
          (c) => typeof c.duplicateOfId === 'string' && c.duplicateOfId.length > 0
        ).length;
        const totalSupports = complaints.reduce(
          (acc, c) => acc + Number(c.supportCount ?? 0),
          0
        );

        const byCategory: Record<string, number> = {};
        const byPriority: Record<string, number> = {};
        for (const c of complaints) {
          const cat = String(c.category ?? 'Other Community Issue');
          const pri = String(c.priority ?? 'Medium');
          byCategory[cat] = (byCategory[cat] ?? 0) + 1;
          byPriority[pri] = (byPriority[pri] ?? 0) + 1;
        }

        res.json({
          total,
          resolved,
          inProgress,
          submitted,
          suspicious,
          duplicates,
          totalSupports,
          resolutionRate: total > 0 ? Math.round((resolved / total) * 100) : 0,
          byCategory,
          byPriority,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Analytics query failed.';
        res.status(500).json({ error: message });
      }
    }
  );

  // -------------------------------------------------------------------------
  // Vite Dev Middleware or Production Static Bundle
  // -------------------------------------------------------------------------
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = Number(process.env.PORT ?? 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CivicProof AI server listening on http://0.0.0.0:${PORT}`);
  });
}

createAppServer().catch((err) => {
  console.error('Failed to start CivicProof AI server:', err);
  process.exit(1);
});
