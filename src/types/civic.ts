export type UserRole = 'citizen' | 'authority' | 'admin';

export type ComplaintCategory =
  | 'Potholes & Roads'
  | 'Garbage Accumulation'
  | 'Water Leakage'
  | 'Broken Streetlights'
  | 'Drainage & Sewage'
  | 'Public Infrastructure'
  | 'Other Community Issue';

export type ComplaintStatus =
  | 'Submitted'
  | 'Under Review'
  | 'Assigned'
  | 'In Progress'
  | 'Resolved'
  | 'Rejected';

export type ComplaintPriority = 'Low' | 'Medium' | 'High' | 'Critical';

export const COMPLAINT_CATEGORIES: ComplaintCategory[] = [
  'Potholes & Roads',
  'Garbage Accumulation',
  'Water Leakage',
  'Broken Streetlights',
  'Drainage & Sewage',
  'Public Infrastructure',
  'Other Community Issue',
];

export const COMPLAINT_STATUSES: ComplaintStatus[] = [
  'Submitted',
  'Under Review',
  'Assigned',
  'In Progress',
  'Resolved',
  'Rejected',
];

export const COMPLAINT_PRIORITIES: ComplaintPriority[] = [
  'Low',
  'Medium',
  'High',
  'Critical',
];

export const MUNICIPAL_DEPARTMENTS: string[] = [
  'Public Works & Roads',
  'Sanitation & Solid Waste',
  'Water & Utilities',
  'Electrical & Streetlighting',
  'Stormwater & Drainage',
  'Municipal Facilities',
  'Community Services',
];

export const VALIDATION_LIMITS = {
  TITLE_MIN: 5,
  TITLE_MAX: 140,
  DESCRIPTION_MIN: 15,
  DESCRIPTION_MAX: 2000,
  LOCATION_MIN: 3,
  LOCATION_MAX: 240,
  WARD_MAX: 80,
  NOTE_MIN: 3,
  NOTE_MAX: 1000,
  ID_PATTERN: /^[a-zA-Z0-9_-]{1,128}$/,
} as const;

export interface UserProfile {
  uid: string;
  displayName: string;
  role: UserRole;
  department: string;
  active: boolean;
  email?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Complaint {
  id: string;
  title: string;
  description: string;
  category: ComplaintCategory;
  location: string;
  ward: string;
  status: ComplaintStatus;
  priority: ComplaintPriority;
  aiCategory: string;
  aiPriority: ComplaintPriority;
  aiSummary: string;
  aiReasoning: string;
  duplicateOfId: string;
  isSuspicious: boolean;
  suspiciousReason: string;
  isPublic: boolean;
  reporterUid: string;
  reporterName: string;
  assignedAuthorityUid: string;
  assignedDepartment: string;
  photoPath: string;
  hasEvidenceMedia: boolean;
  hasResolutionMedia: boolean;
  supportCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ComplaintUpdate {
  id: string;
  complaintId: string;
  authorUid: string;
  authorName: string;
  authorRole: UserRole;
  status: ComplaintStatus;
  note: string;
  createdAt: string;
}

export interface ComplaintMedia {
  id: string;
  complaintId: string;
  uploaderUid: string;
  kind: 'evidence' | 'resolution';
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  dataUrl: string;
  createdAt: string;
}

export interface CitizenNotification {
  id: string;
  userId: string;
  complaintId: string;
  complaintTitle: string;
  status: ComplaintStatus;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface AiAnalysisResult {
  category: ComplaintCategory;
  suggestedPriority: ComplaintPriority;
  priorityReasoning: string;
  aiSummary: string;
  recommendedDepartment: string;
  isSuspicious: boolean;
  suspiciousReason: string;
}

export interface DuplicateCheckResult {
  isDuplicate: boolean;
  matchedComplaintId: string;
  matchedTitle: string;
  similarityScore: number;
  reasoning: string;
}
