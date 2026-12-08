/**
 * Verification specification for CivicProof AI Firestore Security Rules.
 * Covers all 12 adversarial payloads from security_spec.md against the Eight Pillars.
 */

export interface DirtyDozenCase {
  id: string;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  actorRole: 'citizen' | 'unverified' | 'authority' | 'admin';
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  {
    id: 'DD-01',
    name: 'Self-Admin Escalation on User Profile Create',
    collectionPath: 'users/citizen_1',
    operation: 'create',
    actorRole: 'citizen',
    payload: {
      uid: 'citizen_1',
      displayName: 'Mallory',
      role: 'admin',
      department: '',
      active: true,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    name: 'Shadow Field Injection on Complaint Create',
    collectionPath: 'complaints/cmp_shadow_1',
    operation: 'create',
    actorRole: 'citizen',
    payload: {
      id: 'cmp_shadow_1',
      title: 'Broken curb near Oak Street',
      description: 'Large broken concrete section creating hazard for wheelchairs.',
      isVerifiedByMayor: true,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Spoofed Reporter UID on Complaint Create',
    collectionPath: 'complaints/cmp_spoof_1',
    operation: 'create',
    actorRole: 'citizen',
    payload: {
      id: 'cmp_spoof_1',
      reporterUid: 'other_citizen_uid',
      reporterName: 'Impersonator',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    name: 'Initial Status & Support Count Shortcut',
    collectionPath: 'complaints/cmp_shortcut_1',
    operation: 'create',
    actorRole: 'citizen',
    payload: {
      id: 'cmp_shortcut_1',
      status: 'Resolved',
      supportCount: 999,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    name: 'Unverified Email Token Write Attempt',
    collectionPath: 'complaints/cmp_unverified_1',
    operation: 'create',
    actorRole: 'unverified',
    payload: { id: 'cmp_unverified_1', title: 'Unverified report attempt' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    name: 'Invalid Document ID Character Injection',
    collectionPath: 'complaints/invalid$id!with*chars',
    operation: 'create',
    actorRole: 'citizen',
    payload: { id: 'invalid$id!with*chars' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'Backdated Client Timestamp Forgery',
    collectionPath: 'complaints/cmp_time_1',
    operation: 'create',
    actorRole: 'citizen',
    payload: { id: 'cmp_time_1', createdAt: '2020-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    name: 'Non-Atomic Vote Inflation Without Support Doc',
    collectionPath: 'complaints/cmp_1',
    operation: 'update',
    actorRole: 'citizen',
    payload: { supportCount: 50 },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    name: 'Citizen Unauthorized Status Mutation',
    collectionPath: 'complaints/cmp_1',
    operation: 'update',
    actorRole: 'citizen',
    payload: { status: 'In Progress', priority: 'Critical' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    name: 'Cross-User PII Read Attempt',
    collectionPath: 'users/other_user/private/info',
    operation: 'get',
    actorRole: 'citizen',
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    name: 'Authority Mutating Already Resolved Terminal Complaint',
    collectionPath: 'complaints/cmp_resolved_1',
    operation: 'update',
    actorRole: 'authority',
    payload: { status: 'In Progress' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    name: 'Citizen Uploading Authority Resolution Evidence',
    collectionPath: 'complaints/cmp_1/media/resolution_1',
    operation: 'create',
    actorRole: 'citizen',
    payload: {
      id: 'resolution_1',
      complaintId: 'cmp_1',
      kind: 'resolution',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
];
