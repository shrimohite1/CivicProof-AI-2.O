import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  CheckCircle2,
  Lock,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import {
  apiFetch,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  fetchAllComplaintsForStaff,
  seedSampleCivicCases,
} from '../lib/complaintsService';
import {
  MUNICIPAL_DEPARTMENTS,
  type Complaint,
  type UserProfile,
  type UserRole,
} from '../types/civic';
import { PriorityText, StatusLabel } from '../components/StatusIndicator';

interface AnalyticsData {
  total: number;
  resolved: number;
  inProgress: number;
  submitted: number;
  suspicious: number;
  duplicates: number;
  totalSupports: number;
  resolutionRate: number;
  byCategory: Record<string, number>;
  byPriority: Record<string, number>;
}

/**
 * Administrator console for civic analytics, RBAC role assignments, and moderation.
 */
export function AdminConsolePage() {
  const { user, profile } = useAuth();
  const [activeTab, setActiveTab] = useState<
    'analytics' | 'users' | 'moderation'
  >('analytics');

  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  const isAdmin = profile?.role === 'admin';

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [stats, allComplaints, usersSnap] = await Promise.all([
        apiFetch<AnalyticsData>('/api/admin/analytics'),
        fetchAllComplaintsForStaff(),
        getDocs(query(collection(db, 'users'), limit(100))).catch((err) =>
          handleFirestoreError(err, OperationType.LIST, 'users')
        ),
      ]);

      setAnalytics(stats);
      setComplaints(allComplaints);
      setUsersList(
        usersSnap.docs.map((d) => {
          const raw = d.data();
          return {
            uid: d.id,
            displayName: String(raw.displayName ?? 'User'),
            role: raw.role as UserRole,
            department: String(raw.department ?? ''),
            active: Boolean(raw.active ?? true),
            createdAt: '',
            updatedAt: '',
          };
        })
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load admin console.'
      );
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  const handleRoleUpdate = async (
    targetUid: string,
    role: UserRole,
    department: string,
    active: boolean
  ) => {
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/users/${targetUid}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role, department, active }),
      });
      setFeedback(`Updated user ${targetUid} to ${role}.`);
      await loadAdminData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update user role.'
      );
    }
  };

  const handleModerate = async (
    complaintId: string,
    payload: Record<string, unknown>,
    message: string
  ) => {
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/complaints/${complaintId}/moderate`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setFeedback(message);
      await loadAdminData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Moderation update failed.'
      );
    }
  };

  const handleSeedSamples = async () => {
    if (!user || !profile) return;
    setSeeding(true);
    setError(null);
    setFeedback(null);
    try {
      const count = await seedSampleCivicCases(user.uid, profile.displayName);
      setFeedback(`Seeded ${count} sample civic complaints into Firestore.`);
      await loadAdminData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to seed sample complaints.'
      );
    } finally {
      setSeeding(false);
    }
  };

  const moderationQueue = useMemo(
    () =>
      complaints.filter(
        (c) =>
          c.isSuspicious ||
          c.duplicateOfId.length > 0 ||
          c.status === 'Rejected' ||
          !c.isPublic
      ),
    [complaints]
  );

  if (!user || !isAdmin) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-14">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <Lock className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
          <h1 className="font-display text-xl font-bold text-slate-900">
            Administrator Access Required
          </h1>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            System governance, user role management, and moderation controls are restricted to verified Administrators.
          </p>
          <Link
            to="/"
            className="inline-block px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800"
          >
            Return to Public Feed
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Admin Sidebar */}
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h1 className="font-display text-lg font-bold text-slate-900">
              Admin Console
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Governance, RBAC & Audit
            </p>
          </div>

          <nav className="space-y-1">
            <button
              type="button"
              onClick={() => setActiveTab('analytics')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg cursor-pointer ${
                activeTab === 'analytics'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <BarChart3 className="w-4 h-4" aria-hidden="true" />
              <span>Civic Analytics</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('users')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg cursor-pointer ${
                activeTab === 'users'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Users className="w-4 h-4" aria-hidden="true" />
              <span>Users & Authorities</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('moderation')}
              className={`w-full flex items-center justify-between px-3 py-2 text-xs font-medium rounded-lg cursor-pointer ${
                activeTab === 'moderation'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                <span>Moderation & Dupes</span>
              </span>
              <span className="font-mono tabular-nums">
                {moderationQueue.length}
              </span>
            </button>
          </nav>

          <div className="pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => void handleSeedSamples()}
              disabled={seeding}
              className="w-full px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {seeding ? 'Seeding...' : 'Seed 4 Sample Civic Cases'}
            </button>
          </div>
        </aside>

        {/* Main Content */}
        <div className="lg:col-span-9 space-y-6">
          {error && (
            <div
              role="alert"
              aria-live="polite"
              className="bg-red-50 border border-red-200 text-red-800 text-sm px-4 py-3 rounded-lg"
            >
              {error}
            </div>
          )}
          {feedback && (
            <div
              role="status"
              aria-live="polite"
              className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-4 py-3 rounded-lg flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{feedback}</span>
            </div>
          )}

          {loading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="h-24 bg-slate-100 rounded animate-pulse" />
              <div className="h-40 bg-slate-100 rounded animate-pulse" />
            </div>
          ) : activeTab === 'analytics' && analytics ? (
            <div className="space-y-6">
              <section className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500">Total Reports</p>
                  <p className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
                    {analytics.total}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500">Verified Resolved</p>
                  <p className="font-mono text-2xl font-semibold text-emerald-700 mt-1 tabular-nums">
                    {analytics.resolved} ({analytics.resolutionRate}%)
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500">Active In Progress</p>
                  <p className="font-mono text-2xl font-semibold text-amber-700 mt-1 tabular-nums">
                    {analytics.inProgress}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500">Suspicious Flagged</p>
                  <p className="font-mono text-2xl font-semibold text-red-700 mt-1 tabular-nums">
                    {analytics.suspicious}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500">Linked Duplicates</p>
                  <p className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
                    {analytics.duplicates}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500">Citizen Endorsements</p>
                  <p className="font-mono text-2xl font-semibold text-blue-700 mt-1 tabular-nums">
                    {analytics.totalSupports}
                  </p>
                </div>
              </section>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Distribution by Category
                  </h2>
                  <div className="space-y-3">
                    {Object.entries(analytics.byCategory).map(([cat, count]) => {
                      const pct =
                        analytics.total > 0
                          ? Math.round((count / analytics.total) * 100)
                          : 0;
                      return (
                        <div key={cat} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-slate-700">{cat}</span>
                            <span className="font-mono text-slate-600 tabular-nums">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-blue-700 rounded-full"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Distribution by Priority
                  </h2>
                  <div className="space-y-3">
                    {Object.entries(analytics.byPriority).map(([pri, count]) => {
                      const pct =
                        analytics.total > 0
                          ? Math.round((count / analytics.total) * 100)
                          : 0;
                      return (
                        <div key={pri} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-slate-700">{pri}</span>
                            <span className="font-mono text-slate-600 tabular-nums">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-slate-800 rounded-full"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            </div>
          ) : activeTab === 'users' ? (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  User & Authority Role Directory
                </h2>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  {usersList.length} accounts
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-2.5 px-4">User</th>
                      <th className="py-2.5 px-4">Role</th>
                      <th className="py-2.5 px-4">Department</th>
                      <th className="py-2.5 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {usersList.map((u) => (
                      <tr key={u.uid}>
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900">
                            {u.displayName}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {u.uid}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          <select
                            value={u.role}
                            aria-label={`Role for ${u.displayName}`}
                            onChange={(e) =>
                              void handleRoleUpdate(
                                u.uid,
                                e.target.value as UserRole,
                                u.department || MUNICIPAL_DEPARTMENTS[0],
                                u.active
                              )
                            }
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                          >
                            <option value="citizen">Citizen</option>
                            <option value="authority">Civic Authority</option>
                            <option value="admin">Administrator</option>
                          </select>
                        </td>
                        <td className="py-3 px-4">
                          <select
                            value={u.department}
                            aria-label={`Department for ${u.displayName}`}
                            onChange={(e) =>
                              void handleRoleUpdate(
                                u.uid,
                                u.role,
                                e.target.value,
                                u.active
                              )
                            }
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                          >
                            <option value="">None</option>
                            {MUNICIPAL_DEPARTMENTS.map((dept) => (
                              <option key={dept} value={dept}>
                                {dept}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            disabled={u.uid === user.uid}
                            onClick={() =>
                              void handleRoleUpdate(
                                u.uid,
                                u.role,
                                u.department,
                                !u.active
                              )
                            }
                            className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer disabled:opacity-50 ${
                              u.active
                                ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                : 'bg-red-50 text-red-700 hover:bg-red-100'
                            }`}
                          >
                            {u.active ? 'Active' : 'Suspended'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : (
            <section className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Suspicious Submissions & Duplicate Monitor
                  </h2>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {moderationQueue.length} flagged
                  </span>
                </div>

                {moderationQueue.length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500">
                    No suspicious or duplicate submissions currently require review.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {moderationQueue.map((c) => (
                      <div key={c.id} className="p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-3">
                            <StatusLabel status={c.status} />
                            <PriorityText priority={c.priority} />
                          </div>
                          <Link
                            to={`/complaints/${c.id}`}
                            className="text-xs font-medium text-blue-700 hover:underline"
                          >
                            Inspect Record
                          </Link>
                        </div>

                        <div>
                          <p className="font-semibold text-slate-900 text-sm">
                            {c.title}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {c.location} · Reporter: {c.reporterName}
                          </p>
                          {c.isSuspicious && (
                            <p className="text-xs text-red-700 mt-1">
                              AI Flag: {c.suspiciousReason}
                            </p>
                          )}
                          {c.duplicateOfId && (
                            <p className="text-xs text-amber-700 mt-1">
                              Marked duplicate of: {c.duplicateOfId}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {c.isSuspicious && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleModerate(
                                  c.id,
                                  {
                                    isSuspicious: false,
                                    suspiciousReason: '',
                                    isPublic: true,
                                  },
                                  `Cleared suspicious flag on "${c.title}".`
                                )
                              }
                              className="px-3 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 rounded-md hover:bg-emerald-100 cursor-pointer"
                            >
                              Approve & Publish
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              void handleModerate(
                                c.id,
                                {
                                  status: 'Rejected',
                                  isPublic: false,
                                },
                                `Rejected and archived "${c.title}".`
                              )
                            }
                            className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 rounded-md hover:bg-red-100 cursor-pointer"
                          >
                            Reject & Hide
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* All Complaints Quick Moderation Table */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200">
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    All Platform Complaints ({complaints.length})
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-2 px-4">Title</th>
                        <th className="py-2 px-4">Status</th>
                        <th className="py-2 px-4">Visibility</th>
                        <th className="py-2 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {complaints.map((c) => (
                        <tr key={c.id}>
                          <td className="py-2.5 px-4 max-w-[260px] truncate font-medium text-slate-900">
                            {c.title}
                          </td>
                          <td className="py-2.5 px-4">
                            <StatusLabel status={c.status} />
                          </td>
                          <td className="py-2.5 px-4 text-slate-600">
                            {c.isPublic && !c.isSuspicious
                              ? 'Public'
                              : 'Restricted'}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                void handleModerate(
                                  c.id,
                                  {
                                    isSuspicious: !c.isSuspicious,
                                    suspiciousReason: !c.isSuspicious
                                      ? 'Flagged by administrator review.'
                                      : '',
                                  },
                                  `Updated moderation status for "${c.title}".`
                                )
                              }
                              className="text-blue-700 hover:underline font-medium cursor-pointer"
                            >
                              {c.isSuspicious ? 'Clear Flag' : 'Flag Suspicious'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
