import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  Complaint,
  ComplaintMedia,
  ComplaintUpdate,
} from '../types/civic';

function toIsoString(value: unknown): string {
  if (!value) return new Date().toISOString();
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

/**
 * Maps a raw Firestore document snapshot into a typed Complaint record.
 */
export function mapComplaintDoc(
  id: string,
  raw: Record<string, unknown>
): Complaint {
  return {
    id,
    title: String(raw.title ?? ''),
    description: String(raw.description ?? ''),
    category: raw.category as Complaint['category'],
    location: String(raw.location ?? ''),
    ward: String(raw.ward ?? ''),
    status: raw.status as Complaint['status'],
    priority: raw.priority as Complaint['priority'],
    aiCategory: String(raw.aiCategory ?? raw.category ?? ''),
    aiPriority: (raw.aiPriority ?? raw.priority ?? 'Medium') as Complaint['priority'],
    aiSummary: String(raw.aiSummary ?? ''),
    aiReasoning: String(raw.aiReasoning ?? ''),
    duplicateOfId: String(raw.duplicateOfId ?? ''),
    isSuspicious: Boolean(raw.isSuspicious),
    suspiciousReason: String(raw.suspiciousReason ?? ''),
    isPublic: Boolean(raw.isPublic ?? true),
    reporterUid: String(raw.reporterUid ?? ''),
    reporterName: String(raw.reporterName ?? 'Citizen'),
    assignedAuthorityUid: String(raw.assignedAuthorityUid ?? ''),
    assignedDepartment: String(raw.assignedDepartment ?? ''),
    photoPath: String(raw.photoPath ?? ''),
    hasEvidenceMedia: Boolean(raw.hasEvidenceMedia),
    hasResolutionMedia: Boolean(raw.hasResolutionMedia),
    supportCount: Number(raw.supportCount ?? 0),
    createdAt: toIsoString(raw.createdAt),
    updatedAt: toIsoString(raw.updatedAt),
  };
}

/**
 * Fetches verified public civic complaints visible on the community ledger.
 */
export async function fetchPublicComplaints(): Promise<Complaint[]> {
  const path = 'complaints';
  try {
    const q = query(
      collection(db, path),
      where('isPublic', '==', true),
      where('isSuspicious', '==', false),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapComplaintDoc(d.id, d.data()))
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Fetches all complaints ordered newest-first for Authority and Admin consoles.
 */
export async function fetchAllComplaintsForStaff(): Promise<Complaint[]> {
  const path = 'complaints';
  try {
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapComplaintDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Fetches all complaints submitted by a specific citizen UID.
 */
export async function fetchUserComplaints(uid: string): Promise<Complaint[]> {
  const path = 'complaints';
  try {
    const q = query(
      collection(db, path),
      where('reporterUid', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapComplaintDoc(d.id, d.data()))
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Fetches a single complaint record by document ID.
 */
export async function fetchComplaintById(
  complaintId: string
): Promise<Complaint | null> {
  const path = `complaints/${complaintId}`;
  try {
    const snap = await getDoc(doc(db, 'complaints', complaintId));
    if (!snap.exists()) return null;
    return mapComplaintDoc(snap.id, snap.data());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchComplaintUpdates(
  complaintId: string
): Promise<ComplaintUpdate[]> {
  const path = `complaints/${complaintId}/updates`;
  try {
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'asc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const raw = d.data();
      return {
        id: d.id,
        complaintId: String(raw.complaintId ?? complaintId),
        authorUid: String(raw.authorUid ?? ''),
        authorName: String(raw.authorName ?? 'Staff'),
        authorRole: raw.authorRole as ComplaintUpdate['authorRole'],
        status: raw.status as ComplaintUpdate['status'],
        note: String(raw.note ?? ''),
        createdAt: toIsoString(raw.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchComplaintMedia(
  complaintId: string
): Promise<ComplaintMedia[]> {
  const path = `complaints/${complaintId}/media`;
  try {
    const q = query(collection(db, path), limit(10));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const raw = d.data();
      return {
        id: d.id,
        complaintId: String(raw.complaintId ?? complaintId),
        uploaderUid: String(raw.uploaderUid ?? ''),
        kind: raw.kind as ComplaintMedia['kind'],
        mimeType: raw.mimeType as ComplaintMedia['mimeType'],
        dataUrl: String(raw.dataUrl ?? ''),
        createdAt: toIsoString(raw.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function hasUserSupported(
  complaintId: string,
  uid: string
): Promise<boolean> {
  const path = `complaints/${complaintId}/supports/${uid}`;
  try {
    const snap = await getDoc(doc(db, path));
    return snap.exists();
  } catch {
    return false;
  }
}

/**
 * Atomically records a single citizen support endorsement on an active complaint.
 */
export async function endorseComplaint(
  complaintId: string,
  uid: string
): Promise<void> {
  const supportPath = `complaints/${complaintId}/supports/${uid}`;
  try {
    const existing = await getDoc(doc(db, supportPath));
    if (existing.exists()) {
      throw new Error('You have already supported this issue.');
    }

    const batch = writeBatch(db);
    batch.set(doc(db, supportPath), {
      uid,
      complaintId,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'complaints', complaintId), {
      supportCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'You have already supported this issue.'
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, supportPath);
  }
}

export async function seedSampleCivicCases(
  adminUid: string,
  adminName: string
): Promise<number> {
  const samples = [
    {
      id: 'cmp_sample_oak_pothole',
      title: 'Deep asphalt crater along northbound curb on Oak Avenue',
      description:
        'A 2-foot wide sunken pothole has formed beside the storm drain near 412 Oak Avenue. Commuter buses and cyclists are forced to swerve into oncoming traffic during peak morning hours.',
      category: 'Potholes & Roads',
      location: '412 Oak Avenue, Northbound Curb Lane',
      ward: 'Ward 4 · Midtown Transit',
      status: 'In Progress',
      priority: 'High',
      aiCategory: 'Potholes & Roads',
      aiPriority: 'High',
      aiSummary:
        'Severe arterial lane pothole forcing cyclist and bus lane encroachment near 412 Oak Avenue; work crew dispatched for cold-patch stabilization.',
      aiReasoning:
        'High priority due to active transit corridor obstruction and cyclist collision hazard.',
      duplicateOfId: '',
      isSuspicious: false,
      suspiciousReason: '',
      isPublic: true,
      reporterUid: adminUid,
      reporterName: adminName,
      assignedAuthorityUid: adminUid,
      assignedDepartment: 'Public Works & Roads',
      photoPath: '/src/assets/images/sample_road_pothole_1796710524652.jpg',
      hasEvidenceMedia: false,
      hasResolutionMedia: false,
      supportCount: 27,
      initialNote:
        'Dispatched District 4 asphalt repair crew; safety cone barrier placed pending hot-mix resurfacing.',
    },
    {
      id: 'cmp_sample_shaftesbury_lamp',
      title: 'Outage of three consecutive pedestrian streetlights near Civic Plaza',
      description:
        'Three cast-iron pedestrian lamp posts along the west walkway have remained dark since Tuesday evening, leaving the transit crosswalk unlit after sunset.',
      category: 'Broken Streetlights',
      location: 'West Civic Plaza Walkway & 5th Crosswalk',
      ward: 'Ward 1 · Downtown Core',
      status: 'Assigned',
      priority: 'High',
      aiCategory: 'Broken Streetlights',
      aiPriority: 'High',
      aiSummary:
        'Multi-fixture pedestrian lighting outage creating low-visibility crosswalk conditions along West Civic Plaza.',
      aiReasoning:
        'High priority because three consecutive fixtures are out at a high-footfall evening crossing.',
      duplicateOfId: '',
      isSuspicious: false,
      suspiciousReason: '',
      isPublic: true,
      reporterUid: adminUid,
      reporterName: adminName,
      assignedAuthorityUid: adminUid,
      assignedDepartment: 'Electrical & Streetlighting',
      photoPath: '/src/assets/images/sample_streetlight_repair_1796710526283.jpg',
      hasEvidenceMedia: false,
      hasResolutionMedia: false,
      supportCount: 19,
      initialNote:
        'Assigned to Municipal Electrical Unit for underground relay and ballast inspection.',
    },
    {
      id: 'cmp_sample_parkway_resurfaced',
      title: 'Accessible curb ramp reconstruction & crosswalk repainting at 5th & Oak',
      description:
        'Broken tactile curb paving and faded crosswalk striping made wheelchair crossing unsafe at the 5th Avenue & Oak Street intersection.',
      category: 'Public Infrastructure',
      location: '5th Avenue & Oak Street Intersection',
      ward: 'Ward 4 · Midtown Transit',
      status: 'Resolved',
      priority: 'Medium',
      aiCategory: 'Public Infrastructure',
      aiPriority: 'Medium',
      aiSummary:
        'Curb ramp tactile surface and high-visibility crosswalk markings restored and verified by Public Works inspectors.',
      aiReasoning:
        'Medium priority accessibility compliance repair affecting pedestrian crossing safety.',
      duplicateOfId: '',
      isSuspicious: false,
      suspiciousReason: '',
      isPublic: true,
      reporterUid: adminUid,
      reporterName: adminName,
      assignedAuthorityUid: adminUid,
      assignedDepartment: 'Public Works & Roads',
      photoPath: '/src/assets/images/sample_resolved_parkway_1796710526477.jpg',
      hasEvidenceMedia: false,
      hasResolutionMedia: false,
      supportCount: 42,
      initialNote:
        'Verified completion: concrete tactile ramp poured, cured, and thermoplastic zebra stripes repainted.',
    },
    {
      id: 'cmp_sample_water_main',
      title: 'Persistent pressurized water seepage from sidewalk meter vault',
      description:
        'Clean water has been steadily pooling out of a sunken utility vault on Cedar Street for 18 hours, creating slippery algae buildup across the pedestrian sidewalk.',
      category: 'Water Leakage',
      location: '118 Cedar Street, East Sidewalk',
      ward: 'Ward 2 · Riverfront',
      status: 'Submitted',
      priority: 'Critical',
      aiCategory: 'Water Leakage',
      aiPriority: 'Critical',
      aiSummary:
        'Continuous pressurized main/meter vault leak causing water loss and pedestrian slip hazard on Cedar Street.',
      aiReasoning:
        'Critical priority due to ongoing municipal water loss and potential sub-grade sidewalk undermining.',
      duplicateOfId: '',
      isSuspicious: false,
      suspiciousReason: '',
      isPublic: true,
      reporterUid: adminUid,
      reporterName: adminName,
      assignedAuthorityUid: '',
      assignedDepartment: '',
      photoPath: '',
      hasEvidenceMedia: false,
      hasResolutionMedia: false,
      supportCount: 11,
      initialNote: 'Complaint registered and queued for Water & Utilities triage.',
    },
  ];

  const batch = writeBatch(db);
  for (const item of samples) {
    const { initialNote, ...docFields } = item;
    batch.set(doc(db, 'complaints', item.id), {
      ...docFields,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const updId = `upd_${item.id}`;
    batch.set(doc(db, 'complaints', item.id, 'updates', updId), {
      id: updId,
      complaintId: item.id,
      authorUid: adminUid,
      authorName: adminName,
      authorRole: 'admin',
      status: item.status,
      note: initialNote,
      createdAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return samples.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'complaints');
  }
}
