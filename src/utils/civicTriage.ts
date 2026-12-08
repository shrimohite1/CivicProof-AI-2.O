import type {
  AiAnalysisResult,
  ComplaintCategory,
  ComplaintPriority,
  DuplicateCheckResult,
} from '../types/civic.ts';
import { sanitizePii } from './piiSanitizer.ts';

export interface OfflineTriageInput {
  title: string;
  description: string;
  location: string;
}

export interface OfflineTriageOutput extends AiAnalysisResult {
  slaHours: number;
  triageSource: 'offline-fallback';
}

export interface DuplicateCandidate {
  id: string;
  title: string;
  category: string;
  location: string;
  description: string;
}

const TOKEN_SPLIT_REGEX = /[^a-z0-9]+/;
const GIBBERISH_REGEX = /(.)\1{5,}/;

const CATEGORY_RULES: Array<{ category: ComplaintCategory; department: string; keywords: string[] }> = [
  {
    category: 'Potholes & Roads',
    department: 'Public Works & Roads',
    keywords: ['pothole', 'asphalt', 'road', 'crater', 'pavement', 'curb', 'crosswalk', 'speedbreaker'],
  },
  {
    category: 'Garbage Accumulation',
    department: 'Sanitation & Solid Waste',
    keywords: ['garbage', 'trash', 'waste', 'dump', 'litter', 'bin', 'rubbish', 'debris'],
  },
  {
    category: 'Water Leakage',
    department: 'Water & Utilities',
    keywords: ['water', 'pipe', 'leak', 'seepage', 'main', 'valve', 'hydrant', 'meter'],
  },
  {
    category: 'Broken Streetlights',
    department: 'Electrical & Streetlighting',
    keywords: ['streetlight', 'lamp', 'light', 'dark', 'pole', 'outage', 'flicker', 'bulb'],
  },
  {
    category: 'Drainage & Sewage',
    department: 'Stormwater & Drainage',
    keywords: ['drain', 'sewage', 'sewer', 'manhole', 'gutter', 'clog', 'flood', 'stormwater'],
  },
  {
    category: 'Public Infrastructure',
    department: 'Municipal Facilities',
    keywords: ['bench', 'park', 'railing', 'sidewalk', 'footpath', 'ramp', 'shelter', 'signage'],
  },
];

const CRITICAL_KEYWORDS = [
  'electrocution',
  'sparking',
  'live wire',
  'open manhole',
  'collapse',
  'main burst',
  'sinkhole',
  'school',
  'hospital',
  'flooding',
];

const HIGH_KEYWORDS = [
  'deep',
  'hazard',
  'accident',
  'swerve',
  'outage',
  'overflow',
  'dark',
  'slippery',
  'arterial',
  'urgent',
];

/**
 * Returns the target municipal SLA response window in hours for a priority level.
 */
export function calculateSlaHours(priority: ComplaintPriority): number {
  switch (priority) {
    case 'Critical':
      return 4;
    case 'High':
      return 24;
    case 'Medium':
      return 72;
    case 'Low':
      return 168;
  }
}

function matchCategoryRule(text: string): {
  category: ComplaintCategory;
  department: string;
} {
  let bestCategory: ComplaintCategory = 'Other Community Issue';
  let bestDepartment = 'Community Services';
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

function assessPriorityLevel(text: string): {
  priority: ComplaintPriority;
  reasoning: string;
} {
  if (CRITICAL_KEYWORDS.some((kw) => text.includes(kw))) {
    return {
      priority: 'Critical',
      reasoning: 'Critical priority assigned due to acute public safety hazard or essential corridor risk.',
    };
  }
  if (HIGH_KEYWORDS.some((kw) => text.includes(kw))) {
    return {
      priority: 'High',
      reasoning: 'High priority assigned due to active traffic, pedestrian, or sanitation disruption.',
    };
  }
  if (text.length > 90) {
    return {
      priority: 'Medium',
      reasoning: 'Medium priority assigned for scheduled municipal maintenance inspection.',
    };
  }
  return {
    priority: 'Low',
    reasoning: 'Low priority assigned pending routine district inspection.',
  };
}

function evaluateSuspiciousText(title: string, description: string): {
  isSuspicious: boolean;
  suspiciousReason: string;
} {
  const combined = `${title} ${description}`.toLowerCase();
  if (GIBBERISH_REGEX.test(combined) || combined.includes('asdf') || combined.includes('qwerty')) {
    return {
      isSuspicious: true,
      suspiciousReason: 'Contains repetitive or test-like character sequences flagged for moderation.',
    };
  }
  return { isSuspicious: false, suspiciousReason: '' };
}

/**
 * Deterministic offline rule-based triage engine used when Gemini AI is unavailable.
 */
export function classifyComplaintOffline(
  input: OfflineTriageInput
): OfflineTriageOutput {
  const cleanTitle = sanitizePii(input.title, 140);
  const cleanDesc = sanitizePii(input.description, 2000);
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
    triageSource: 'offline-fallback',
  };
}

function tokenize(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .split(TOKEN_SPLIT_REGEX)
    .filter((t) => t.length >= 3);
  return new Set(tokens);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Offline lexical duplicate detector comparing draft title and location against active tickets.
 */
export function detectDuplicatesOffline(
  draft: OfflineTriageInput & { category?: string },
  candidates: DuplicateCandidate[]
): DuplicateCheckResult {
  const draftTokens = tokenize(`${draft.title} ${draft.location} ${draft.description}`);
  let bestMatch: DuplicateCandidate | null = null;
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
    matchedComplaintId: isDuplicate && bestMatch ? bestMatch.id : '',
    matchedTitle: isDuplicate && bestMatch ? bestMatch.title : '',
    similarityScore: pct,
    reasoning: isDuplicate && bestMatch
      ? `Matches active report "${bestMatch.title}" at ${bestMatch.location} (${pct}% lexical overlap).`
      : 'No active municipal complaints show sufficient location and issue overlap.',
  };
}
