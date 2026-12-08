import 'dotenv/config';
import { randomUUID } from 'crypto';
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
import { sanitizePii } from './src/utils/piiSanitizer.ts';
import {
  classifyComplaintOffline,
  detectDuplicatesOffline,
  type DuplicateCandidate,
} from './src/utils/civicTriage.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

const CONFIG_PATH = path.resolve(__dirname, 'firebase-applet-config.json');
if (!fs.existsSync(CONFIG_PATH)) {
  throw new Error('Missing firebase-applet-config.json in project root.');
}
const firebaseConfig: FirebaseAppletConfig = JSON.parse(
  fs.readFileSync(CONFIG_PATH, 'utf-8')
);

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const BOOTSTRAPPED_ADMIN_EMAIL = 'officialbharatlux@gmail.com';
const GEMINI_MODEL = 'gemini-4-hydrogen';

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

interface AnalyzeInput {
  title: string;
  description: string;
  location: string;
  imageBase64: string;
  imageMimeType: string;
}

interface StatusUpdatePayload {
  status: ComplaintStatus;
  priority?: ComplaintPriority;
  note: string;
  assignedDepartment?: string;
  resolutionDataUrl: string;
  resolutionMimeType: string;
}

function isGeminiConfigured(): boolean {
  const apiKey = process.env.GEMINI_API_KEY;
  return Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
}

function decodeFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('mapValue' in val) return decodeFirestoreMap(val.mapValue.fields);
  return undefined;
}

function decodeFirestoreMap(
  fields?: Record<string, FirestoreValue>
): Record<string, unknown> {
  const obj: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields ?? {})) {
    obj[k] = decodeFirestoreValue(v);
  }
  return obj;
}

function decodeFirestoreDoc(doc: {
  name?: string;
  fields?: Record<string, FirestoreValue>;
}): Record<string, unknown> {
  const result = decodeFirestoreMap(doc.fields);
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
    throw new Error(`Firestore GET ${docPath} failed (${res.status}).`);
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
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  const res = await fetch(`${FIRESTORE_BASE_URL}:runQuery`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ structuredQuery }),
  });
  if (!res.ok) {
    throw new Error(`Firestore runQuery failed (${res.status}).`);
  }
  const rows = (await res.json()) as Array<{
    document?: { name?: string; fields?: Record<string, FirestoreValue> };
  }>;
  return rows.filter((r) => r.document).map((r) => decodeFirestoreDoc(r.document!));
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
    throw new Error(`Firestore commit failed (${res.status}).`);
  }
}

function normalizeUserRole(raw: unknown): UserRole | null {
  if (raw === 'admin' || raw === 'authority' || raw === 'citizen') return raw;
  return null;
}

/**
 * Verifies a Firebase ID token and resolves the caller's server-side RBAC profile.
 */
async function resolveAuthenticatedUser(
  idToken: string
): Promise<AuthenticatedUser> {
  const decoded = await adminAuth.verifyIdToken(idToken);
  const email = (decoded.email ?? '').toLowerCase();
  if (decoded.email_verified !== true) throw new Error('UNVERIFIED_EMAIL');

  const isBootAdmin = email === BOOTSTRAPPED_ADMIN_EMAIL;
  const baseUser: AuthenticatedUser = {
    uid: decoded.uid,
    email,
    emailVerified: true,
    displayName:
      typeof decoded.name === 'string' && decoded.name.trim()
        ? decoded.name.trim().slice(0, 100)
        : email.split('@')[0] || 'Citizen',
    role: isBootAdmin ? 'admin' : 'citizen',
    department: isBootAdmin ? 'Civic Oversight & Administration' : '',
    active: true,
    idToken,
  };

  return mergeUserProfileDoc(baseUser, isBootAdmin);
}

async function mergeUserProfileDoc(
  user: AuthenticatedUser,
  isBootAdmin: boolean
): Promise<AuthenticatedUser> {
  try {
    const profile = await firestoreGetDoc(`users/${user.uid}`, user.idToken);
    if (!profile) return user;
    const role = normalizeUserRole(profile.role);
    return {
      ...user,
      role: isBootAdmin ? 'admin' : role ?? user.role,
      department:
        typeof profile.department === 'string' ? profile.department : user.department,
      displayName:
        typeof profile.displayName === 'string' && profile.displayName
          ? profile.displayName
          : user.displayName,
      active: typeof profile.active === 'boolean' ? profile.active : user.active,
    };
  } catch {
    return user;
  }
}

/**
 * Express middleware enforcing verified Firebase Authentication on protected routes.
 */
async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ')
      ? header.slice('Bearer '.length).trim()
      : '';
    if (!token || token.length > 8192) {
      res.status(401).json({ error: 'Missing or invalid authorization token.' });
      return;
    }
    const user = await resolveAuthenticatedUser(token);
    if (!user.active) {
      res.status(403).json({ error: 'Account suspended by administrator.' });
      return;
    }
    req.authUser = user;
    next();
  } catch (err) {
    const unverified = err instanceof Error && err.message === 'UNVERIFIED_EMAIL';
    res
      .status(unverified ? 403 : 401)
      .json({ error: unverified ? 'Verified email required.' : 'Auth failed.' });
  }
}

/**
 * Express middleware factory enforcing role-based access control on the backend.
 */
function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      res
        .status(403)
        .json({ error: `Access denied. Required role: ${allowedRoles.join(' or ')}.` });
      return;
    }
    next();
  };
}

function validateIdParam(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  return VALIDATION_LIMITS.ID_PATTERN.test(raw) ? raw : null;
}

function createPrefixedId(prefix: string): string {
  return `${prefix}_${randomUUID()}`;
}

function validateAnalyzeInput(
  body: Record<string, unknown>
): { data?: AnalyzeInput; error?: string } {
  const title = sanitizePii(
    typeof body.title === 'string' ? body.title : '',
    VALIDATION_LIMITS.TITLE_MAX
  );
  const description = sanitizePii(
    typeof body.description === 'string' ? body.description : '',
    VALIDATION_LIMITS.DESCRIPTION_MAX
  );
  const location = sanitizePii(
    typeof body.location === 'string' ? body.location : '',
    VALIDATION_LIMITS.LOCATION_MAX
  );

  if (title.length < VALIDATION_LIMITS.TITLE_MIN) {
    return { error: `Title must be at least ${VALIDATION_LIMITS.TITLE_MIN} characters.` };
  }
  if (description.length < VALIDATION_LIMITS.DESCRIPTION_MIN) {
    return { error: `Description must be at least ${VALIDATION_LIMITS.DESCRIPTION_MIN} characters.` };
  }
  if (location.length < VALIDATION_LIMITS.LOCATION_MIN) {
    return { error: `Location must be at least ${VALIDATION_LIMITS.LOCATION_MIN} characters.` };
  }

  return {
    data: {
      title,
      description,
      location,
      imageBase64: typeof body.imageBase64 === 'string' ? body.imageBase64 : '',
      imageMimeType: typeof body.imageMimeType === 'string' ? body.imageMimeType : '',
    },
  };
}

function buildAnalysisParts(
  input: AnalyzeInput
): Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> {
  const parts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [];

  if (
    input.imageBase64 &&
    ['image/jpeg', 'image/png', 'image/webp'].includes(input.imageMimeType) &&
    input.imageBase64.length <= 1_400_000
  ) {
    const data = input.imageBase64.includes(',')
      ? input.imageBase64.split(',')[1]
      : input.imageBase64;
    parts.push({ inlineData: { mimeType: input.imageMimeType, data } });
  }

  parts.push({
    text: [
      'Analyze the following citizen civic complaint and optional photograph:',
      `Title: ${input.title}`,
      `Location: ${input.location}`,
      `Description: ${input.description}`,
      `Classify into: ${COMPLAINT_CATEGORIES.join(', ')}.`,
      'Assess priority (Low, Medium, High, Critical), executive aiSummary, priorityReasoning, recommendedDepartment, and isSuspicious.',
    ].join('\n'),
  });
  return parts;
}

function normalizeAiAnalysis(
  raw: Partial<AiAnalysisResult>,
  location: string
): AiAnalysisResult {
  const category = COMPLAINT_CATEGORIES.includes(raw.category as ComplaintCategory)
    ? (raw.category as ComplaintCategory)
    : 'Other Community Issue';
  const suggestedPriority = COMPLAINT_PRIORITIES.includes(
    raw.suggestedPriority as ComplaintPriority
  )
    ? (raw.suggestedPriority as ComplaintPriority)
    : 'Medium';

  return {
    category,
    suggestedPriority,
    priorityReasoning: String(
      raw.priorityReasoning ?? 'Assessed based on municipal safety impact.'
    ).slice(0, 480),
    aiSummary: String(
      raw.aiSummary ?? `${category} reported at ${location}.`
    ).slice(0, 480),
    recommendedDepartment: String(
      raw.recommendedDepartment ?? 'Public Works & Roads'
    ).slice(0, 100),
    isSuspicious: Boolean(raw.isSuspicious),
    suspiciousReason: raw.isSuspicious
      ? String(raw.suspiciousReason ?? 'Flagged for manual review.').slice(0, 280)
      : '',
  };
}

async function runGeminiTriage(input: AnalyzeInput): Promise<AiAnalysisResult> {
  const ai = getGeminiClient();
  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: { parts: buildAnalysisParts(input) },
    config: {
      systemInstruction:
        'You are a municipal civic triage AI for CivicProof AI. Return concise structured JSON classifications.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING },
          suggestedPriority: { type: Type.STRING },
          priorityReasoning: { type: Type.STRING },
          aiSummary: { type: Type.STRING },
          recommendedDepartment: { type: Type.STRING },
          isSuspicious: { type: Type.BOOLEAN },
          suspiciousReason: { type: Type.STRING },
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
  return normalizeAiAnalysis(parsed, input.location);
}

async function fetchActiveDuplicateCandidates(
  idToken: string
): Promise<DuplicateCandidate[]> {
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
    idToken
  );

  return existingDocs
    .filter((d) => d.status !== 'Resolved' && d.status !== 'Rejected')
    .map((d) => ({
      id: String(d.id ?? ''),
      title: String(d.title ?? ''),
      category: String(d.category ?? ''),
      location: String(d.location ?? ''),
      description: String(d.description ?? '').slice(0, 220),
    }));
}

async function runGeminiDuplicateCheck(
  draft: { title: string; description: string; location: string; category: string },
  candidates: DuplicateCandidate[]
): Promise<DuplicateCheckResult> {
  const ai = getGeminiClient();
  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: [
      `New Draft: ${draft.title} | ${draft.category} | ${draft.location} | ${draft.description}`,
      `Active Reports: ${JSON.stringify(candidates)}`,
      'Set isDuplicate=true only if similarityScore >= 70 for the same issue and location.',
    ].join('\n'),
    config: {
      systemInstruction: 'Detect duplicate civic reports accurately.',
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

  const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<DuplicateCheckResult>;
  const match = candidates.find((c) => c.id === parsed.matchedComplaintId);
  return {
    isDuplicate: Boolean(parsed.isDuplicate && match),
    matchedComplaintId: match ? match.id : '',
    matchedTitle: match ? match.title : '',
    similarityScore: Math.max(0, Math.min(100, Number(parsed.similarityScore ?? 0))),
    reasoning: String(parsed.reasoning ?? 'Evaluated against active reports.').slice(0, 350),
  };
}

function parseStatusUpdatePayload(
  body: Record<string, unknown>
): { data?: StatusUpdatePayload; error?: string } {
  const status = body.status as ComplaintStatus;
  const priority = body.priority as ComplaintPriority | undefined;
  const note = typeof body.note === 'string' ? sanitizePii(body.note, VALIDATION_LIMITS.NOTE_MAX) : '';

  if (!COMPLAINT_STATUSES.includes(status)) {
    return { error: 'Invalid status value.' };
  }
  if (priority && !COMPLAINT_PRIORITIES.includes(priority)) {
    return { error: 'Invalid priority value.' };
  }
  if (note.length < VALIDATION_LIMITS.NOTE_MIN) {
    return { error: `Progress note must be at least ${VALIDATION_LIMITS.NOTE_MIN} characters.` };
  }

  return {
    data: {
      status,
      priority,
      note,
      assignedDepartment:
        typeof body.assignedDepartment === 'string'
          ? body.assignedDepartment.trim().slice(0, 100)
          : undefined,
      resolutionDataUrl:
        typeof body.resolutionDataUrl === 'string' ? body.resolutionDataUrl : '',
      resolutionMimeType:
        typeof body.resolutionMimeType === 'string' ? body.resolutionMimeType : '',
    },
  };
}

function buildComplaintPatchWrite(
  complaintDocName: string,
  payload: StatusUpdatePayload,
  actor: AuthenticatedUser,
  existing: Record<string, unknown>,
  hasMedia: boolean
): FirestoreCommitWrite[] {
  const fields: Record<string, FirestoreValue> = {
    status: encodeFirestoreValue(payload.status),
    assignedAuthorityUid: encodeFirestoreValue(actor.uid),
  };
  const maskPaths = ['status', 'assignedAuthorityUid', 'updatedAt'];

  if (payload.priority) {
    fields.priority = encodeFirestoreValue(payload.priority);
    maskPaths.push('priority');
  }
  if (payload.assignedDepartment !== undefined) {
    fields.assignedDepartment = encodeFirestoreValue(payload.assignedDepartment);
    maskPaths.push('assignedDepartment');
  } else if (actor.department && !existing.assignedDepartment) {
    fields.assignedDepartment = encodeFirestoreValue(actor.department);
    maskPaths.push('assignedDepartment');
  }
  if (hasMedia) {
    fields.hasResolutionMedia = encodeFirestoreValue(true);
    maskPaths.push('hasResolutionMedia');
  }

  return [
    {
      update: { name: complaintDocName, fields },
      updateMask: { fieldPaths: maskPaths },
      currentDocument: { exists: true },
    },
    {
      transform: {
        document: complaintDocName,
        fieldTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      },
    },
  ];
}

function buildAuditAndMediaWrites(
  complaintId: string,
  updateId: string,
  payload: StatusUpdatePayload,
  actor: AuthenticatedUser,
  hasMedia: boolean
): FirestoreCommitWrite[] {
  const updateDocName = `${FIRESTORE_DOC_ROOT}/complaints/${complaintId}/updates/${updateId}`;
  const writes: FirestoreCommitWrite[] = [
    {
      update: {
        name: updateDocName,
        fields: {
          id: encodeFirestoreValue(updateId),
          complaintId: encodeFirestoreValue(complaintId),
          authorUid: encodeFirestoreValue(actor.uid),
          authorName: encodeFirestoreValue(actor.displayName),
          authorRole: encodeFirestoreValue(actor.role),
          status: encodeFirestoreValue(payload.status),
          note: encodeFirestoreValue(payload.note),
        },
      },
      currentDocument: { exists: false },
    },
    {
      transform: {
        document: updateDocName,
        fieldTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      },
    },
  ];

  if (hasMedia) {
    const mediaId = createPrefixedId('res');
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
            mimeType: encodeFirestoreValue(payload.resolutionMimeType),
            dataUrl: encodeFirestoreValue(payload.resolutionDataUrl),
          },
        },
        currentDocument: { exists: false },
      },
      {
        transform: {
          document: mediaDocName,
          fieldTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
        },
      }
    );
  }
  return writes;
}

function buildCitizenNotificationWrite(
  complaintId: string,
  payload: StatusUpdatePayload,
  existing: Record<string, unknown>
): FirestoreCommitWrite[] {
  const reporterUid = String(existing.reporterUid ?? '');
  if (!reporterUid || !VALIDATION_LIMITS.ID_PATTERN.test(reporterUid)) {
    return [];
  }
  const notifId = createPrefixedId('ntf');
  const notifDocName = `${FIRESTORE_DOC_ROOT}/users/${reporterUid}/notifications/${notifId}`;
  return [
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
          status: encodeFirestoreValue(payload.status),
          message: encodeFirestoreValue(
            `Status changed to ${payload.status}: ${payload.note}`.slice(0, 400)
          ),
          read: encodeFirestoreValue(false),
        },
      },
      currentDocument: { exists: false },
    },
    {
      transform: {
        document: notifDocName,
        fieldTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      },
    },
  ];
}

function buildModerationFields(body: Record<string, unknown>): {
  fields: Record<string, FirestoreValue>;
  maskPaths: string[];
} {
  const fields: Record<string, FirestoreValue> = {};
  const maskPaths = ['updatedAt'];

  if (typeof body.isSuspicious === 'boolean') {
    fields.isSuspicious = encodeFirestoreValue(body.isSuspicious);
    maskPaths.push('isSuspicious');
  }
  if (typeof body.suspiciousReason === 'string') {
    fields.suspiciousReason = encodeFirestoreValue(body.suspiciousReason.trim().slice(0, 300));
    maskPaths.push('suspiciousReason');
  }
  if (typeof body.isPublic === 'boolean') {
    fields.isPublic = encodeFirestoreValue(body.isPublic);
    maskPaths.push('isPublic');
  }
  if (typeof body.duplicateOfId === 'string') {
    fields.duplicateOfId = encodeFirestoreValue(body.duplicateOfId.trim().slice(0, 128));
    maskPaths.push('duplicateOfId');
  }
  if (
    typeof body.status === 'string' &&
    COMPLAINT_STATUSES.includes(body.status as ComplaintStatus)
  ) {
    fields.status = encodeFirestoreValue(body.status);
    maskPaths.push('status');
  }
  return { fields, maskPaths };
}

function computeComplaintAnalytics(complaints: Record<string, unknown>[]) {
  const total = complaints.length;
  const resolved = complaints.filter((c) => c.status === 'Resolved').length;
  const inProgress = complaints.filter(
    (c) => c.status === 'In Progress' || c.status === 'Assigned' || c.status === 'Under Review'
  ).length;
  const submitted = complaints.filter((c) => c.status === 'Submitted').length;
  const suspicious = complaints.filter((c) => c.isSuspicious === true).length;
  const duplicates = complaints.filter(
    (c) => typeof c.duplicateOfId === 'string' && c.duplicateOfId.length > 0
  ).length;
  const totalSupports = complaints.reduce((acc, c) => acc + Number(c.supportCount ?? 0), 0);

  const byCategory: Record<string, number> = {};
  const byPriority: Record<string, number> = {};
  for (const c of complaints) {
    const cat = String(c.category ?? 'Other Community Issue');
    const pri = String(c.priority ?? 'Medium');
    byCategory[cat] = (byCategory[cat] ?? 0) + 1;
    byPriority[pri] = (byPriority[pri] ?? 0) + 1;
  }

  return {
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
  };
}

function registerAiRoutes(app: express.Express): void {
  app.post('/api/ai/analyze-complaint', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { data, error } = validateAnalyzeInput(req.body as Record<string, unknown>);
    if (error || !data) {
      res.status(400).json({ error: error ?? 'Invalid complaint input.' });
      return;
    }

    if (isGeminiConfigured()) {
      try {
        const aiResult = await runGeminiTriage(data);
        res.json(aiResult);
        return;
      } catch {
        // Deterministic rule-based triage fallback activates if Gemini is offline or rate-limited
      }
    }

    const fallback = classifyComplaintOffline({
      title: data.title,
      description: data.description,
      location: data.location,
    });
    res.json(fallback);
  });

  app.post('/api/ai/check-duplicates', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as Record<string, unknown>;
      const title = sanitizePii(typeof body.title === 'string' ? body.title : '', 140);
      const description = sanitizePii(typeof body.description === 'string' ? body.description : '', 2000);
      const location = sanitizePii(typeof body.location === 'string' ? body.location : '', 240);
      const category = typeof body.category === 'string' ? body.category.trim() : '';

      if (!title || !description || !location) {
        res.status(400).json({ error: 'Title, description, and location are required.' });
        return;
      }

      const candidates = await fetchActiveDuplicateCandidates(req.authUser!.idToken);
      if (candidates.length === 0) {
        res.json({
          isDuplicate: false,
          matchedComplaintId: '',
          matchedTitle: '',
          similarityScore: 0,
          reasoning: 'No active complaints match this issue or location.',
        } satisfies DuplicateCheckResult);
        return;
      }

      if (isGeminiConfigured()) {
        try {
          res.json(await runGeminiDuplicateCheck({ title, description, location, category }, candidates));
          return;
        } catch {
          // Fall back to deterministic offline lexical duplicate detection
        }
      }

      res.json(detectDuplicatesOffline({ title, description, location, category }, candidates));
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Duplicate detection failed.',
      });
    }
  });
}

function registerComplaintRoutes(app: express.Express): void {
  app.get('/api/complaints', async (req: AuthenticatedRequest, res) => {
    try {
      const header = req.headers.authorization;
      const idToken = header?.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : undefined;
      const role: UserRole = idToken ? (await resolveAuthenticatedUser(idToken)).role : 'citizen';

      const structuredQuery =
        role === 'admin' || role === 'authority'
          ? { from: [{ collectionId: 'complaints' }], limit: 100 }
          : {
              from: [{ collectionId: 'complaints' }],
              where: {
                compositeFilter: {
                  op: 'AND',
                  filters: [
                    { fieldFilter: { field: { fieldPath: 'isPublic' }, op: 'EQUAL', value: { booleanValue: true } } },
                    { fieldFilter: { field: { fieldPath: 'isSuspicious' }, op: 'EQUAL', value: { booleanValue: false } } },
                  ],
                },
              },
              limit: 100,
            };

      res.json({ complaints: await firestoreRunQuery(structuredQuery, idToken) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to fetch complaints.' });
    }
  });

  app.post(
    '/api/complaints/:id/status',
    requireAuth,
    requireRole('authority', 'admin'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const complaintId = validateIdParam(req.params.id);
        const parsed = parseStatusUpdatePayload(req.body as Record<string, unknown>);
        if (!complaintId || parsed.error || !parsed.data) {
          res.status(400).json({ error: parsed.error ?? 'Invalid complaint ID.' });
          return;
        }

        const actor = req.authUser!;
        const existing = await firestoreGetDoc(`complaints/${complaintId}`, actor.idToken);
        if (!existing) {
          res.status(404).json({ error: 'Complaint not found.' });
          return;
        }
        const statusNow = String(existing.status ?? '');
        if (actor.role === 'authority' && (statusNow === 'Resolved' || statusNow === 'Rejected')) {
          res.status(409).json({ error: 'Terminal complaints are locked. Only Administrators can reopen them.' });
          return;
        }

        const payload = parsed.data;
        const hasMedia =
          payload.resolutionDataUrl.length >= 20 &&
          payload.resolutionDataUrl.length <= 450000 &&
          ['image/jpeg', 'image/png', 'image/webp'].includes(payload.resolutionMimeType);

        const updateId = createPrefixedId('upd');
        const complaintDocName = `${FIRESTORE_DOC_ROOT}/complaints/${complaintId}`;
        const writes = [
          ...buildComplaintPatchWrite(complaintDocName, payload, actor, existing, hasMedia),
          ...buildAuditAndMediaWrites(complaintId, updateId, payload, actor, hasMedia),
          ...buildCitizenNotificationWrite(complaintId, payload, existing),
        ];

        await firestoreCommit(writes, actor.idToken);
        res.json({ ok: true, complaintId, status: payload.status, updateId });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Status update failed.' });
      }
    }
  );

  app.post('/api/complaints/:id/support', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const complaintId = validateIdParam(req.params.id);
      if (!complaintId) {
        res.status(400).json({ error: 'Invalid complaint ID.' });
        return;
      }
      const actor = req.authUser!;
      const existing = await firestoreGetDoc(`complaints/${complaintId}/supports/${actor.uid}`, actor.idToken);
      if (existing) {
        res.status(409).json({ error: 'You have already supported this complaint.' });
        return;
      }

      const complaintDocName = `${FIRESTORE_DOC_ROOT}/complaints/${complaintId}`;
      const supportDocName = `${FIRESTORE_DOC_ROOT}/complaints/${complaintId}/supports/${actor.uid}`;
      await firestoreCommit(
        [
          {
            update: {
              name: supportDocName,
              fields: { uid: encodeFirestoreValue(actor.uid), complaintId: encodeFirestoreValue(complaintId) },
            },
            currentDocument: { exists: false },
          },
          { transform: { document: supportDocName, fieldTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }] } },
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
      res.status(500).json({ error: err instanceof Error ? err.message : 'Support action failed.' });
    }
  });
}

function registerAdminRoutes(app: express.Express): void {
  app.patch('/api/admin/users/:uid/role', requireAuth, requireRole('admin'), async (req: AuthenticatedRequest, res) => {
    try {
      const targetUid = validateIdParam(req.params.uid);
      const body = req.body as Record<string, unknown>;
      const role = normalizeUserRole(body.role);
      const department = typeof body.department === 'string' ? body.department.trim().slice(0, 100) : '';
      const active = typeof body.active === 'boolean' ? body.active : true;

      if (!targetUid || !role) {
        res.status(400).json({ error: 'Invalid target user ID or role.' });
        return;
      }
      if (targetUid === req.authUser!.uid && !active) {
        res.status(400).json({ error: 'Administrators cannot suspend their own account.' });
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
          { transform: { document: userDocName, fieldTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] } },
        ],
        req.authUser!.idToken
      );
      res.json({ ok: true, uid: targetUid, role, department, active });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Role update failed.' });
    }
  });

  app.patch('/api/admin/complaints/:id/moderate', requireAuth, requireRole('admin'), async (req: AuthenticatedRequest, res) => {
    try {
      const complaintId = validateIdParam(req.params.id);
      if (!complaintId) {
        res.status(400).json({ error: 'Invalid complaint ID.' });
        return;
      }
      const { fields, maskPaths } = buildModerationFields(req.body as Record<string, unknown>);
      if (maskPaths.length === 1) {
        res.status(400).json({ error: 'No valid moderation fields provided.' });
        return;
      }
      const docName = `${FIRESTORE_DOC_ROOT}/complaints/${complaintId}`;
      await firestoreCommit(
        [
          { update: { name: docName, fields }, updateMask: { fieldPaths: maskPaths }, currentDocument: { exists: true } },
          { transform: { document: docName, fieldTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] } },
        ],
        req.authUser!.idToken
      );
      res.json({ ok: true, complaintId });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Moderation update failed.' });
    }
  });

  app.get('/api/admin/analytics', requireAuth, requireRole('admin', 'authority'), async (req: AuthenticatedRequest, res) => {
    try {
      const complaints = await firestoreRunQuery(
        { from: [{ collectionId: 'complaints' }], limit: 250 },
        req.authUser!.idToken
      );
      res.json(computeComplaintAnalytics(complaints));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Analytics query failed.' });
    }
  });
}

async function attachFrontendRuntime(app: express.Express): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
    return;
  }
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}

/**
 * Bootstraps and starts the CivicProof AI Express + Vite server.
 */
async function createAppServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'CivicProof AI', timestamp: new Date().toISOString() });
  });

  app.get('/api/auth/session', requireAuth, (req: AuthenticatedRequest, res) => {
    const u = req.authUser!;
    res.json({
      uid: u.uid,
      email: u.email,
      displayName: u.displayName,
      role: u.role,
      department: u.department,
      active: u.active,
    });
  });

  registerAiRoutes(app);
  registerComplaintRoutes(app);
  registerAdminRoutes(app);
  await attachFrontendRuntime(app);

  const port = parseInt(process.env.PORT ?? '3000', 10) || 3000;
  app.listen(port, '0.0.0.0');
}

createAppServer().catch((err) => {
  console.error('Failed to start CivicProof AI server:', err);
  process.exit(1);
});
