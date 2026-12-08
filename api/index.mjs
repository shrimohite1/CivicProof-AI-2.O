// src/server/createApiApp.ts
import "dotenv/config";
import { randomUUID } from "crypto";
import express from "express";
import { getApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { GoogleGenAI, Type } from "@google/genai";

// firebase-applet-config.json
var firebase_applet_config_default = {
  projectId: "nimble-transport-nxjsq",
  appId: "1:859626936781:web:d0a41705f963cb7e1ccc84",
  apiKey: "AIzaSyDEf8eYymUiktSeswFI3Su8r3TF36C61_c",
  authDomain: "nimble-transport-nxjsq.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-eea615c7-9bdb-43ac-9ee0-a792c2282fca",
  storageBucket: "nimble-transport-nxjsq.firebasestorage.app",
  messagingSenderId: "859626936781",
  measurementId: "",
  oAuthClientId: "859626936781-n2n25qnap86gqieqp9n6a740qr04squr.apps.googleusercontent.com",
  recaptchaSiteKey: ""
};

// src/types/civic.ts
var COMPLAINT_CATEGORIES = [
  "Potholes & Roads",
  "Garbage Accumulation",
  "Water Leakage",
  "Broken Streetlights",
  "Drainage & Sewage",
  "Public Infrastructure",
  "Other Community Issue"
];
var COMPLAINT_STATUSES = [
  "Submitted",
  "Under Review",
  "Assigned",
  "In Progress",
  "Resolved",
  "Rejected"
];
var COMPLAINT_PRIORITIES = [
  "Low",
  "Medium",
  "High",
  "Critical"
];
var VALIDATION_LIMITS = {
  TITLE_MIN: 5,
  TITLE_MAX: 140,
  DESCRIPTION_MIN: 15,
  DESCRIPTION_MAX: 2e3,
  LOCATION_MIN: 3,
  LOCATION_MAX: 240,
  WARD_MAX: 80,
  NOTE_MIN: 3,
  NOTE_MAX: 1e3,
  ID_PATTERN: /^[a-zA-Z0-9_-]{1,128}$/
};

// src/utils/piiSanitizer.ts
var MAX_COMPLAINT_TEXT_LENGTH = 5e3;
var HTML_TAG_REGEX = /<[^>]*>/g;
var COLLAPSE_WHITESPACE_REGEX = /\s+/g;
var AADHAAR_ID_REGEX = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g;
var INDIAN_PHONE_REGEX = /(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g;
var UPI_HANDLE_REGEX = /\b[a-zA-Z0-9._-]+@(?:okaxis|okicici|oksbi|okhdfcbank|ybl|upi|paytm|ibl|axl|apl)\b/gi;
var EMAIL_REGEX = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;
function stripHtmlAndCap(input, maxLength = MAX_COMPLAINT_TEXT_LENGTH) {
  if (!input) return "";
  const limit = Math.max(1, Math.min(MAX_COMPLAINT_TEXT_LENGTH, Math.floor(maxLength)));
  return input.replace(HTML_TAG_REGEX, " ").replace(COLLAPSE_WHITESPACE_REGEX, " ").trim().slice(0, limit);
}
function replaceWithIndexedToken(text, pattern, prefix) {
  let index = 0;
  return text.replace(pattern, () => {
    index += 1;
    return `[${prefix}_${index}]`;
  });
}
function sanitizePii(input, maxLength = MAX_COMPLAINT_TEXT_LENGTH) {
  if (!input) return "";
  const stripped = stripHtmlAndCap(input, maxLength);
  const withoutIds = replaceWithIndexedToken(stripped, AADHAAR_ID_REGEX, "ID");
  const withoutPhones = replaceWithIndexedToken(withoutIds, INDIAN_PHONE_REGEX, "PHONE");
  const withoutUpi = replaceWithIndexedToken(withoutPhones, UPI_HANDLE_REGEX, "UPI");
  const withoutEmails = replaceWithIndexedToken(withoutUpi, EMAIL_REGEX, "EMAIL");
  return withoutEmails.slice(0, Math.max(1, Math.floor(maxLength)));
}

// src/utils/civicTriage.ts
var TOKEN_SPLIT_REGEX = /[^a-z0-9]+/;
var GIBBERISH_REGEX = /(.)\1{5,}/;
var CATEGORY_RULES = [
  {
    category: "Potholes & Roads",
    department: "Public Works & Roads",
    keywords: ["pothole", "asphalt", "road", "crater", "pavement", "curb", "crosswalk", "speedbreaker"]
  },
  {
    category: "Garbage Accumulation",
    department: "Sanitation & Solid Waste",
    keywords: ["garbage", "trash", "waste", "dump", "litter", "bin", "rubbish", "debris"]
  },
  {
    category: "Water Leakage",
    department: "Water & Utilities",
    keywords: ["water", "pipe", "leak", "seepage", "main", "valve", "hydrant", "meter"]
  },
  {
    category: "Broken Streetlights",
    department: "Electrical & Streetlighting",
    keywords: ["streetlight", "lamp", "light", "dark", "pole", "outage", "flicker", "bulb"]
  },
  {
    category: "Drainage & Sewage",
    department: "Stormwater & Drainage",
    keywords: ["drain", "sewage", "sewer", "manhole", "gutter", "clog", "flood", "stormwater"]
  },
  {
    category: "Public Infrastructure",
    department: "Municipal Facilities",
    keywords: ["bench", "park", "railing", "sidewalk", "footpath", "ramp", "shelter", "signage"]
  }
];
var CRITICAL_KEYWORDS = [
  "electrocution",
  "sparking",
  "live wire",
  "open manhole",
  "collapse",
  "main burst",
  "sinkhole",
  "school",
  "hospital",
  "flooding"
];
var HIGH_KEYWORDS = [
  "deep",
  "hazard",
  "accident",
  "swerve",
  "outage",
  "overflow",
  "dark",
  "slippery",
  "arterial",
  "urgent"
];
function calculateSlaHours(priority) {
  switch (priority) {
    case "Critical":
      return 4;
    case "High":
      return 24;
    case "Medium":
      return 72;
    case "Low":
      return 168;
  }
}
function matchCategoryRule(text) {
  let bestCategory = "Other Community Issue";
  let bestDepartment = "Community Services";
  let bestHits = 0;
  for (const rule of CATEGORY_RULES) {
    let hits = 0;
    for (const kw of rule.keywords) {
      if (text.includes(kw)) hits += 1;
    }
    if (hits > bestHits) {
      bestHits = hits;
      bestCategory = rule.category;
      bestDepartment = rule.department;
    }
  }
  return { category: bestCategory, department: bestDepartment };
}
function assessPriorityLevel(text) {
  if (CRITICAL_KEYWORDS.some((kw) => text.includes(kw))) {
    return {
      priority: "Critical",
      reasoning: "Critical priority assigned due to acute public safety hazard or essential corridor risk."
    };
  }
  if (HIGH_KEYWORDS.some((kw) => text.includes(kw))) {
    return {
      priority: "High",
      reasoning: "High priority assigned due to active traffic, pedestrian, or sanitation disruption."
    };
  }
  if (text.length > 90) {
    return {
      priority: "Medium",
      reasoning: "Medium priority assigned for scheduled municipal maintenance inspection."
    };
  }
  return {
    priority: "Low",
    reasoning: "Low priority assigned pending routine district inspection."
  };
}
function evaluateSuspiciousText(title, description) {
  const combined = `${title} ${description}`.toLowerCase();
  if (GIBBERISH_REGEX.test(combined) || combined.includes("asdf") || combined.includes("qwerty")) {
    return {
      isSuspicious: true,
      suspiciousReason: "Contains repetitive or test-like character sequences flagged for moderation."
    };
  }
  return { isSuspicious: false, suspiciousReason: "" };
}
function classifyComplaintOffline(input) {
  const cleanTitle = sanitizePii(input.title, 140);
  const cleanDesc = sanitizePii(input.description, 2e3);
  const cleanLoc = sanitizePii(input.location, 240);
  const normalized = `${cleanTitle} ${cleanDesc} ${cleanLoc}`.toLowerCase();
  const { category, department } = matchCategoryRule(normalized);
  const { priority, reasoning } = assessPriorityLevel(normalized);
  const { isSuspicious, suspiciousReason } = evaluateSuspiciousText(
    cleanTitle,
    cleanDesc
  );
  return {
    category,
    suggestedPriority: priority,
    priorityReasoning: reasoning,
    aiSummary: `${category} reported at ${cleanLoc}: ${cleanTitle}`.slice(0, 350),
    recommendedDepartment: department,
    isSuspicious,
    suspiciousReason,
    slaHours: calculateSlaHours(priority),
    triageSource: "offline-fallback"
  };
}
function tokenize(text) {
  const tokens = text.toLowerCase().split(TOKEN_SPLIT_REGEX).filter((t) => t.length >= 3);
  return new Set(tokens);
}
function jaccardSimilarity(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}
function detectDuplicatesOffline(draft, candidates) {
  const draftTokens = tokenize(`${draft.title} ${draft.location} ${draft.description}`);
  let bestMatch = null;
  let bestScore = 0;
  for (const candidate of candidates) {
    const candidateTokens = tokenize(
      `${candidate.title} ${candidate.location} ${candidate.description}`
    );
    let score = jaccardSimilarity(draftTokens, candidateTokens);
    if (draft.category && candidate.category === draft.category) {
      score = Math.min(1, score + 0.12);
    }
    if (score > bestScore) {
      bestScore = score;
      bestMatch = candidate;
    }
  }
  const pct = Math.round(bestScore * 100);
  const isDuplicate = Boolean(bestMatch && pct >= 55);
  return {
    isDuplicate,
    matchedComplaintId: isDuplicate && bestMatch ? bestMatch.id : "",
    matchedTitle: isDuplicate && bestMatch ? bestMatch.title : "",
    similarityScore: pct,
    reasoning: isDuplicate && bestMatch ? `Matches active report "${bestMatch.title}" at ${bestMatch.location} (${pct}% lexical overlap).` : "No active municipal complaints show sufficient location and issue overlap."
  };
}

// src/server/createApiApp.ts
var adminApp = getApps().length ? getApp() : initializeApp({ projectId: firebase_applet_config_default.projectId });
var adminAuth = getAuth(adminApp);
var BOOTSTRAPPED_ADMIN_EMAIL = "officialbharatlux@gmail.com";
var GEMINI_MODEL = "gemini-4-hydrogen";
var FIRESTORE_DB = firebase_applet_config_default.firestoreDatabaseId && firebase_applet_config_default.firestoreDatabaseId !== "(default)" ? firebase_applet_config_default.firestoreDatabaseId : "(default)";
var FIRESTORE_DOC_ROOT = `projects/${firebase_applet_config_default.projectId}/databases/${FIRESTORE_DB}/documents`;
var FIRESTORE_BASE_URL = `https://firestore.googleapis.com/v1/${FIRESTORE_DOC_ROOT}`;
function isGeminiConfigured() {
  const apiKey = process.env.GEMINI_API_KEY;
  return Boolean(apiKey && apiKey !== "MY_GEMINI_API_KEY");
}
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { "User-Agent": "aistudio-build" }
    }
  });
}
function decodeFirestoreValue(val) {
  if (!val) return void 0;
  if ("stringValue" in val) return val.stringValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return val.doubleValue;
  if ("booleanValue" in val) return val.booleanValue;
  if ("timestampValue" in val) return val.timestampValue;
  if ("nullValue" in val) return null;
  if ("mapValue" in val) return decodeFirestoreMap(val.mapValue.fields);
  return void 0;
}
function decodeFirestoreMap(fields) {
  const obj = {};
  for (const [k, v] of Object.entries(fields ?? {})) {
    obj[k] = decodeFirestoreValue(v);
  }
  return obj;
}
function decodeFirestoreDoc(doc) {
  const result = decodeFirestoreMap(doc.fields);
  if (!result.id && doc.name) {
    result.id = doc.name.split("/").pop();
  }
  return result;
}
function encodeFirestoreValue(value) {
  if (value === null || value === void 0) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "object") {
    const fields = {};
    for (const [k, v] of Object.entries(value)) {
      fields[k] = encodeFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}
async function firestoreGetDoc(docPath, idToken) {
  const headers = {};
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  const res = await fetch(`${FIRESTORE_BASE_URL}/${docPath}`, { headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Firestore GET ${docPath} failed (${res.status}).`);
  }
  const data = await res.json();
  return decodeFirestoreDoc(data);
}
async function firestoreRunQuery(structuredQuery, idToken) {
  const headers = { "Content-Type": "application/json" };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  const res = await fetch(`${FIRESTORE_BASE_URL}:runQuery`, {
    method: "POST",
    headers,
    body: JSON.stringify({ structuredQuery })
  });
  if (!res.ok) {
    throw new Error(`Firestore runQuery failed (${res.status}).`);
  }
  const rows = await res.json();
  return rows.filter((r) => r.document).map((r) => decodeFirestoreDoc(r.document));
}
async function firestoreCommit(writes, idToken) {
  const res = await fetch(`${FIRESTORE_BASE_URL}:commit`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`
    },
    body: JSON.stringify({ writes })
  });
  if (!res.ok) {
    throw new Error(`Firestore commit failed (${res.status}).`);
  }
}
function normalizeUserRole(raw) {
  if (raw === "admin" || raw === "authority" || raw === "citizen") return raw;
  return null;
}
async function mergeUserProfileDoc(user, isBootAdmin) {
  try {
    const profile = await firestoreGetDoc(`users/${user.uid}`, user.idToken);
    if (!profile) return user;
    const role = normalizeUserRole(profile.role);
    return {
      ...user,
      role: isBootAdmin ? "admin" : role ?? user.role,
      department: typeof profile.department === "string" ? profile.department : user.department,
      displayName: typeof profile.displayName === "string" && profile.displayName ? profile.displayName : user.displayName,
      active: typeof profile.active === "boolean" ? profile.active : user.active
    };
  } catch {
    return user;
  }
}
async function resolveAuthenticatedUser(idToken) {
  const decoded = await adminAuth.verifyIdToken(idToken);
  const email = (decoded.email ?? "").toLowerCase();
  if (decoded.email_verified !== true) throw new Error("UNVERIFIED_EMAIL");
  const isBootAdmin = email === BOOTSTRAPPED_ADMIN_EMAIL;
  const baseUser = {
    uid: decoded.uid,
    email,
    emailVerified: true,
    displayName: typeof decoded.name === "string" && decoded.name.trim() ? decoded.name.trim().slice(0, 100) : email.split("@")[0] || "Citizen",
    role: isBootAdmin ? "admin" : "citizen",
    department: isBootAdmin ? "Civic Oversight & Administration" : "",
    active: true,
    idToken
  };
  return mergeUserProfileDoc(baseUser, isBootAdmin);
}
async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
    if (!token || token.length > 8192) {
      res.status(401).json({ error: "Missing or invalid authorization token." });
      return;
    }
    const user = await resolveAuthenticatedUser(token);
    if (!user.active) {
      res.status(403).json({ error: "Account suspended by administrator." });
      return;
    }
    req.authUser = user;
    next();
  } catch (err) {
    const unverified = err instanceof Error && err.message === "UNVERIFIED_EMAIL";
    res.status(unverified ? 403 : 401).json({ error: unverified ? "Verified email required." : "Auth failed." });
  }
}
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.authUser) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      res.status(403).json({ error: `Access denied. Required role: ${allowedRoles.join(" or ")}.` });
      return;
    }
    next();
  };
}
function validateIdParam(raw) {
  if (typeof raw !== "string") return null;
  return VALIDATION_LIMITS.ID_PATTERN.test(raw) ? raw : null;
}
function createPrefixedId(prefix) {
  return `${prefix}_${randomUUID()}`;
}
function validateAnalyzeInput(body) {
  const title = sanitizePii(
    typeof body.title === "string" ? body.title : "",
    VALIDATION_LIMITS.TITLE_MAX
  );
  const description = sanitizePii(
    typeof body.description === "string" ? body.description : "",
    VALIDATION_LIMITS.DESCRIPTION_MAX
  );
  const location = sanitizePii(
    typeof body.location === "string" ? body.location : "",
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
      imageBase64: typeof body.imageBase64 === "string" ? body.imageBase64 : "",
      imageMimeType: typeof body.imageMimeType === "string" ? body.imageMimeType : ""
    }
  };
}
function buildAnalysisParts(input) {
  const parts = [];
  if (input.imageBase64 && ["image/jpeg", "image/png", "image/webp"].includes(input.imageMimeType) && input.imageBase64.length <= 14e5) {
    const data = input.imageBase64.includes(",") ? input.imageBase64.split(",")[1] : input.imageBase64;
    parts.push({ inlineData: { mimeType: input.imageMimeType, data } });
  }
  parts.push({
    text: [
      "Analyze the following citizen civic complaint and optional photograph:",
      `Title: ${input.title}`,
      `Location: ${input.location}`,
      `Description: ${input.description}`,
      `Classify into: ${COMPLAINT_CATEGORIES.join(", ")}.`,
      "Assess priority (Low, Medium, High, Critical), executive aiSummary, priorityReasoning, recommendedDepartment, and isSuspicious."
    ].join("\n")
  });
  return parts;
}
function normalizeAiAnalysis(raw, location) {
  const category = COMPLAINT_CATEGORIES.includes(raw.category) ? raw.category : "Other Community Issue";
  const suggestedPriority = COMPLAINT_PRIORITIES.includes(
    raw.suggestedPriority
  ) ? raw.suggestedPriority : "Medium";
  return {
    category,
    suggestedPriority,
    priorityReasoning: String(
      raw.priorityReasoning ?? "Assessed based on municipal safety impact."
    ).slice(0, 480),
    aiSummary: String(
      raw.aiSummary ?? `${category} reported at ${location}.`
    ).slice(0, 480),
    recommendedDepartment: String(
      raw.recommendedDepartment ?? "Public Works & Roads"
    ).slice(0, 100),
    isSuspicious: Boolean(raw.isSuspicious),
    suspiciousReason: raw.isSuspicious ? String(raw.suspiciousReason ?? "Flagged for manual review.").slice(0, 280) : ""
  };
}
async function runGeminiTriage(input) {
  const ai = getGeminiClient();
  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: { parts: buildAnalysisParts(input) },
    config: {
      systemInstruction: "You are a municipal civic triage AI for CivicProof AI. Return concise structured JSON classifications.",
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING },
          suggestedPriority: { type: Type.STRING },
          priorityReasoning: { type: Type.STRING },
          aiSummary: { type: Type.STRING },
          recommendedDepartment: { type: Type.STRING },
          isSuspicious: { type: Type.BOOLEAN },
          suspiciousReason: { type: Type.STRING }
        },
        required: [
          "category",
          "suggestedPriority",
          "priorityReasoning",
          "aiSummary",
          "recommendedDepartment",
          "isSuspicious",
          "suspiciousReason"
        ]
      }
    }
  });
  const parsed = JSON.parse((response.text ?? "{}").trim());
  return normalizeAiAnalysis(parsed, input.location);
}
async function fetchActiveDuplicateCandidates(idToken) {
  const existingDocs = await firestoreRunQuery(
    {
      from: [{ collectionId: "complaints" }],
      where: {
        compositeFilter: {
          op: "AND",
          filters: [
            {
              fieldFilter: {
                field: { fieldPath: "isPublic" },
                op: "EQUAL",
                value: { booleanValue: true }
              }
            },
            {
              fieldFilter: {
                field: { fieldPath: "isSuspicious" },
                op: "EQUAL",
                value: { booleanValue: false }
              }
            }
          ]
        }
      },
      limit: 30
    },
    idToken
  );
  return existingDocs.filter((d) => d.status !== "Resolved" && d.status !== "Rejected").map((d) => ({
    id: String(d.id ?? ""),
    title: String(d.title ?? ""),
    category: String(d.category ?? ""),
    location: String(d.location ?? ""),
    description: String(d.description ?? "").slice(0, 220)
  }));
}
async function runGeminiDuplicateCheck(draft, candidates) {
  const ai = getGeminiClient();
  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: [
      `New Draft: ${draft.title} | ${draft.category} | ${draft.location} | ${draft.description}`,
      `Active Reports: ${JSON.stringify(candidates)}`,
      "Set isDuplicate=true only if similarityScore >= 70 for the same issue and location."
    ].join("\n"),
    config: {
      systemInstruction: "Detect duplicate civic reports accurately.",
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          isDuplicate: { type: Type.BOOLEAN },
          matchedComplaintId: { type: Type.STRING },
          matchedTitle: { type: Type.STRING },
          similarityScore: { type: Type.INTEGER },
          reasoning: { type: Type.STRING }
        },
        required: [
          "isDuplicate",
          "matchedComplaintId",
          "matchedTitle",
          "similarityScore",
          "reasoning"
        ]
      }
    }
  });
  const parsed = JSON.parse((response.text ?? "{}").trim());
  const match = candidates.find((c) => c.id === parsed.matchedComplaintId);
  return {
    isDuplicate: Boolean(parsed.isDuplicate && match),
    matchedComplaintId: match ? match.id : "",
    matchedTitle: match ? match.title : "",
    similarityScore: Math.max(0, Math.min(100, Number(parsed.similarityScore ?? 0))),
    reasoning: String(parsed.reasoning ?? "Evaluated against active reports.").slice(0, 350)
  };
}
function parseStatusUpdatePayload(body) {
  const status = body.status;
  const priority = body.priority;
  const note = typeof body.note === "string" ? sanitizePii(body.note, VALIDATION_LIMITS.NOTE_MAX) : "";
  if (!COMPLAINT_STATUSES.includes(status)) {
    return { error: "Invalid status value." };
  }
  if (priority && !COMPLAINT_PRIORITIES.includes(priority)) {
    return { error: "Invalid priority value." };
  }
  if (note.length < VALIDATION_LIMITS.NOTE_MIN) {
    return { error: `Progress note must be at least ${VALIDATION_LIMITS.NOTE_MIN} characters.` };
  }
  return {
    data: {
      status,
      priority,
      note,
      assignedDepartment: typeof body.assignedDepartment === "string" ? body.assignedDepartment.trim().slice(0, 100) : void 0,
      resolutionDataUrl: typeof body.resolutionDataUrl === "string" ? body.resolutionDataUrl : "",
      resolutionMimeType: typeof body.resolutionMimeType === "string" ? body.resolutionMimeType : ""
    }
  };
}
function buildComplaintPatchWrite(complaintDocName, payload, actor, existing, hasMedia) {
  const fields = {
    status: encodeFirestoreValue(payload.status),
    assignedAuthorityUid: encodeFirestoreValue(actor.uid)
  };
  const maskPaths = ["status", "assignedAuthorityUid", "updatedAt"];
  if (payload.priority) {
    fields.priority = encodeFirestoreValue(payload.priority);
    maskPaths.push("priority");
  }
  if (payload.assignedDepartment !== void 0) {
    fields.assignedDepartment = encodeFirestoreValue(payload.assignedDepartment);
    maskPaths.push("assignedDepartment");
  } else if (actor.department && !existing.assignedDepartment) {
    fields.assignedDepartment = encodeFirestoreValue(actor.department);
    maskPaths.push("assignedDepartment");
  }
  if (hasMedia) {
    fields.hasResolutionMedia = encodeFirestoreValue(true);
    maskPaths.push("hasResolutionMedia");
  }
  return [
    {
      update: { name: complaintDocName, fields },
      updateMask: { fieldPaths: maskPaths },
      currentDocument: { exists: true }
    },
    {
      transform: {
        document: complaintDocName,
        fieldTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }]
      }
    }
  ];
}
function buildAuditAndMediaWrites(complaintId, updateId, payload, actor, hasMedia) {
  const updateDocName = `${FIRESTORE_DOC_ROOT}/complaints/${complaintId}/updates/${updateId}`;
  const writes = [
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
          note: encodeFirestoreValue(payload.note)
        }
      },
      currentDocument: { exists: false }
    },
    {
      transform: {
        document: updateDocName,
        fieldTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }]
      }
    }
  ];
  if (hasMedia) {
    const mediaId = createPrefixedId("res");
    const mediaDocName = `${FIRESTORE_DOC_ROOT}/complaints/${complaintId}/media/${mediaId}`;
    writes.push(
      {
        update: {
          name: mediaDocName,
          fields: {
            id: encodeFirestoreValue(mediaId),
            complaintId: encodeFirestoreValue(complaintId),
            uploaderUid: encodeFirestoreValue(actor.uid),
            kind: encodeFirestoreValue("resolution"),
            mimeType: encodeFirestoreValue(payload.resolutionMimeType),
            dataUrl: encodeFirestoreValue(payload.resolutionDataUrl)
          }
        },
        currentDocument: { exists: false }
      },
      {
        transform: {
          document: mediaDocName,
          fieldTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }]
        }
      }
    );
  }
  return writes;
}
function buildCitizenNotificationWrite(complaintId, payload, existing) {
  const reporterUid = String(existing.reporterUid ?? "");
  if (!reporterUid || !VALIDATION_LIMITS.ID_PATTERN.test(reporterUid)) {
    return [];
  }
  const notifId = createPrefixedId("ntf");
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
            String(existing.title ?? "Civic Report").slice(0, 140)
          ),
          status: encodeFirestoreValue(payload.status),
          message: encodeFirestoreValue(
            `Status changed to ${payload.status}: ${payload.note}`.slice(0, 400)
          ),
          read: encodeFirestoreValue(false)
        }
      },
      currentDocument: { exists: false }
    },
    {
      transform: {
        document: notifDocName,
        fieldTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }]
      }
    }
  ];
}
function buildModerationFields(body) {
  const fields = {};
  const maskPaths = ["updatedAt"];
  if (typeof body.isSuspicious === "boolean") {
    fields.isSuspicious = encodeFirestoreValue(body.isSuspicious);
    maskPaths.push("isSuspicious");
  }
  if (typeof body.suspiciousReason === "string") {
    fields.suspiciousReason = encodeFirestoreValue(body.suspiciousReason.trim().slice(0, 300));
    maskPaths.push("suspiciousReason");
  }
  if (typeof body.isPublic === "boolean") {
    fields.isPublic = encodeFirestoreValue(body.isPublic);
    maskPaths.push("isPublic");
  }
  if (typeof body.duplicateOfId === "string") {
    fields.duplicateOfId = encodeFirestoreValue(body.duplicateOfId.trim().slice(0, 128));
    maskPaths.push("duplicateOfId");
  }
  if (typeof body.status === "string" && COMPLAINT_STATUSES.includes(body.status)) {
    fields.status = encodeFirestoreValue(body.status);
    maskPaths.push("status");
  }
  return { fields, maskPaths };
}
function computeComplaintAnalytics(complaints) {
  const total = complaints.length;
  const resolved = complaints.filter((c) => c.status === "Resolved").length;
  const inProgress = complaints.filter(
    (c) => c.status === "In Progress" || c.status === "Assigned" || c.status === "Under Review"
  ).length;
  const submitted = complaints.filter((c) => c.status === "Submitted").length;
  const suspicious = complaints.filter((c) => c.isSuspicious === true).length;
  const duplicates = complaints.filter(
    (c) => typeof c.duplicateOfId === "string" && c.duplicateOfId.length > 0
  ).length;
  const totalSupports = complaints.reduce((acc, c) => acc + Number(c.supportCount ?? 0), 0);
  const byCategory = {};
  const byPriority = {};
  for (const c of complaints) {
    const cat = String(c.category ?? "Other Community Issue");
    const pri = String(c.priority ?? "Medium");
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
    resolutionRate: total > 0 ? Math.round(resolved / total * 100) : 0,
    byCategory,
    byPriority
  };
}
function registerAiRoutes(app2) {
  app2.post("/api/ai/analyze-complaint", requireAuth, async (req, res) => {
    const { data, error } = validateAnalyzeInput(req.body);
    if (error || !data) {
      res.status(400).json({ error: error ?? "Invalid complaint input." });
      return;
    }
    if (isGeminiConfigured()) {
      try {
        const aiResult = await runGeminiTriage(data);
        res.json(aiResult);
        return;
      } catch {
      }
    }
    const fallback = classifyComplaintOffline({
      title: data.title,
      description: data.description,
      location: data.location
    });
    res.json(fallback);
  });
  app2.post("/api/ai/check-duplicates", requireAuth, async (req, res) => {
    try {
      const body = req.body;
      const title = sanitizePii(typeof body.title === "string" ? body.title : "", 140);
      const description = sanitizePii(typeof body.description === "string" ? body.description : "", 2e3);
      const location = sanitizePii(typeof body.location === "string" ? body.location : "", 240);
      const category = typeof body.category === "string" ? body.category.trim() : "";
      if (!title || !description || !location) {
        res.status(400).json({ error: "Title, description, and location are required." });
        return;
      }
      const candidates = await fetchActiveDuplicateCandidates(req.authUser.idToken);
      if (candidates.length === 0) {
        res.json({
          isDuplicate: false,
          matchedComplaintId: "",
          matchedTitle: "",
          similarityScore: 0,
          reasoning: "No active complaints match this issue or location."
        });
        return;
      }
      if (isGeminiConfigured()) {
        try {
          res.json(await runGeminiDuplicateCheck({ title, description, location, category }, candidates));
          return;
        } catch {
        }
      }
      res.json(detectDuplicatesOffline({ title, description, location, category }, candidates));
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Duplicate detection failed."
      });
    }
  });
}
function registerComplaintRoutes(app2) {
  app2.get("/api/complaints", async (req, res) => {
    try {
      const header = req.headers.authorization;
      const idToken = header?.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : void 0;
      const role = idToken ? (await resolveAuthenticatedUser(idToken)).role : "citizen";
      const structuredQuery = role === "admin" || role === "authority" ? { from: [{ collectionId: "complaints" }], limit: 100 } : {
        from: [{ collectionId: "complaints" }],
        where: {
          compositeFilter: {
            op: "AND",
            filters: [
              { fieldFilter: { field: { fieldPath: "isPublic" }, op: "EQUAL", value: { booleanValue: true } } },
              { fieldFilter: { field: { fieldPath: "isSuspicious" }, op: "EQUAL", value: { booleanValue: false } } }
            ]
          }
        },
        limit: 100
      };
      res.json({ complaints: await firestoreRunQuery(structuredQuery, idToken) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to fetch complaints." });
    }
  });
  app2.post(
    "/api/complaints/:id/status",
    requireAuth,
    requireRole("authority", "admin"),
    async (req, res) => {
      try {
        const complaintId = validateIdParam(req.params.id);
        const parsed = parseStatusUpdatePayload(req.body);
        if (!complaintId || parsed.error || !parsed.data) {
          res.status(400).json({ error: parsed.error ?? "Invalid complaint ID." });
          return;
        }
        const actor = req.authUser;
        const existing = await firestoreGetDoc(`complaints/${complaintId}`, actor.idToken);
        if (!existing) {
          res.status(404).json({ error: "Complaint not found." });
          return;
        }
        const statusNow = String(existing.status ?? "");
        if (actor.role === "authority" && (statusNow === "Resolved" || statusNow === "Rejected")) {
          res.status(409).json({ error: "Terminal complaints are locked. Only Administrators can reopen them." });
          return;
        }
        const payload = parsed.data;
        const hasMedia = payload.resolutionDataUrl.length >= 20 && payload.resolutionDataUrl.length <= 45e4 && ["image/jpeg", "image/png", "image/webp"].includes(payload.resolutionMimeType);
        const updateId = createPrefixedId("upd");
        const complaintDocName = `${FIRESTORE_DOC_ROOT}/complaints/${complaintId}`;
        const writes = [
          ...buildComplaintPatchWrite(complaintDocName, payload, actor, existing, hasMedia),
          ...buildAuditAndMediaWrites(complaintId, updateId, payload, actor, hasMedia),
          ...buildCitizenNotificationWrite(complaintId, payload, existing)
        ];
        await firestoreCommit(writes, actor.idToken);
        res.json({ ok: true, complaintId, status: payload.status, updateId });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : "Status update failed." });
      }
    }
  );
  app2.post("/api/complaints/:id/support", requireAuth, async (req, res) => {
    try {
      const complaintId = validateIdParam(req.params.id);
      if (!complaintId) {
        res.status(400).json({ error: "Invalid complaint ID." });
        return;
      }
      const actor = req.authUser;
      const existing = await firestoreGetDoc(`complaints/${complaintId}/supports/${actor.uid}`, actor.idToken);
      if (existing) {
        res.status(409).json({ error: "You have already supported this complaint." });
        return;
      }
      const complaintDocName = `${FIRESTORE_DOC_ROOT}/complaints/${complaintId}`;
      const supportDocName = `${FIRESTORE_DOC_ROOT}/complaints/${complaintId}/supports/${actor.uid}`;
      await firestoreCommit(
        [
          {
            update: {
              name: supportDocName,
              fields: { uid: encodeFirestoreValue(actor.uid), complaintId: encodeFirestoreValue(complaintId) }
            },
            currentDocument: { exists: false }
          },
          { transform: { document: supportDocName, fieldTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }] } },
          {
            transform: {
              document: complaintDocName,
              fieldTransforms: [
                { fieldPath: "supportCount", increment: { integerValue: "1" } },
                { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }
              ]
            }
          }
        ],
        actor.idToken
      );
      res.json({ ok: true, complaintId });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Support action failed." });
    }
  });
}
function registerAdminRoutes(app2) {
  app2.patch("/api/admin/users/:uid/role", requireAuth, requireRole("admin"), async (req, res) => {
    try {
      const targetUid = validateIdParam(req.params.uid);
      const body = req.body;
      const role = normalizeUserRole(body.role);
      const department = typeof body.department === "string" ? body.department.trim().slice(0, 100) : "";
      const active = typeof body.active === "boolean" ? body.active : true;
      if (!targetUid || !role) {
        res.status(400).json({ error: "Invalid target user ID or role." });
        return;
      }
      if (targetUid === req.authUser.uid && !active) {
        res.status(400).json({ error: "Administrators cannot suspend their own account." });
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
                active: encodeFirestoreValue(active)
              }
            },
            updateMask: { fieldPaths: ["role", "department", "active"] },
            currentDocument: { exists: true }
          },
          { transform: { document: userDocName, fieldTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }] } }
        ],
        req.authUser.idToken
      );
      res.json({ ok: true, uid: targetUid, role, department, active });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Role update failed." });
    }
  });
  app2.patch("/api/admin/complaints/:id/moderate", requireAuth, requireRole("admin"), async (req, res) => {
    try {
      const complaintId = validateIdParam(req.params.id);
      if (!complaintId) {
        res.status(400).json({ error: "Invalid complaint ID." });
        return;
      }
      const { fields, maskPaths } = buildModerationFields(req.body);
      if (maskPaths.length === 1) {
        res.status(400).json({ error: "No valid moderation fields provided." });
        return;
      }
      const docName = `${FIRESTORE_DOC_ROOT}/complaints/${complaintId}`;
      await firestoreCommit(
        [
          { update: { name: docName, fields }, updateMask: { fieldPaths: maskPaths }, currentDocument: { exists: true } },
          { transform: { document: docName, fieldTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }] } }
        ],
        req.authUser.idToken
      );
      res.json({ ok: true, complaintId });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Moderation update failed." });
    }
  });
  app2.get("/api/admin/analytics", requireAuth, requireRole("admin", "authority"), async (req, res) => {
    try {
      const complaints = await firestoreRunQuery(
        { from: [{ collectionId: "complaints" }], limit: 250 },
        req.authUser.idToken
      );
      res.json(computeComplaintAnalytics(complaints));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Analytics query failed." });
    }
  });
}
function createApiApp() {
  const app2 = express();
  app2.disable("x-powered-by");
  app2.use(express.json({ limit: "2mb" }));
  app2.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "CivicProof AI", timestamp: (/* @__PURE__ */ new Date()).toISOString() });
  });
  app2.get("/api/auth/session", requireAuth, (req, res) => {
    const u = req.authUser;
    res.json({
      uid: u.uid,
      email: u.email,
      displayName: u.displayName,
      role: u.role,
      department: u.department,
      active: u.active
    });
  });
  registerAiRoutes(app2);
  registerComplaintRoutes(app2);
  registerAdminRoutes(app2);
  return app2;
}

// src/server/vercelEntry.ts
var app = createApiApp();
var vercelEntry_default = app;
export {
  vercelEntry_default as default
};
