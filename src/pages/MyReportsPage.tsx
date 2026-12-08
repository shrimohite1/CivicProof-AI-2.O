import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Check, Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { fetchUserComplaints } from '../lib/complaintsService';
import type { Complaint } from '../types/civic';
import { PriorityText, StatusLabel } from '../components/StatusIndicator';

/**
 * Citizen personal dashboard displaying submitted reports and live notifications.
 */
export function MyReportsPage() {
  const { user, notifications, markNotificationRead, signInWithGoogle } =
    useAuth();
  const [reports, setReports] = useState<Complaint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  useEffect(() => {
    if (!user?.uid) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    fetchUserComplaints(user.uid)
      .then((items) => {
        if (active) setReports(items);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to load your reports.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.uid]);

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-14">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Track Your Submitted Complaints
          </h1>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Sign in to view your submitted civic issues, municipal progress notes, and status update notifications.
          </p>
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="px-5 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
          >
            Sign In with Google
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            My Submitted Reports
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Monitor status transitions, authority progress notes, and verification proof on your reports.
          </p>
        </div>

        <Link
          to="/report"
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>New Report</span>
        </Link>
      </div>

      {error && (
        <div
          role="alert"
          aria-live="polite"
          className="bg-red-50 border border-red-200 text-red-800 text-sm px-4 py-3 rounded-lg"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Citizen Reports List */}
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Submitted Issues
            </h2>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {reports.length} total
            </span>
          </div>

          {loading ? (
            <div className="p-6 space-y-4">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-16 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : reports.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm text-slate-600">
                You have not submitted any civic complaints yet.
              </p>
              <Link
                to="/report"
                className="inline-block px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
              >
                Submit Your First Issue
              </Link>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {reports.map((report) => (
                <div
                  key={report.id}
                  className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-3">
                      <StatusLabel status={report.status} />
                      <PriorityText priority={report.priority} />
                    </div>
                    <Link
                      to={`/complaints/${report.id}`}
                      className="block font-display text-base font-semibold text-slate-900 hover:text-blue-700 truncate"
                    >
                      {report.title}
                    </Link>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>{report.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{report.location}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {report.supportCount} supporters
                      </span>
                    </div>
                  </div>

                  <Link
                    to={`/complaints/${report.id}`}
                    className="shrink-0 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap"
                  >
                    Inspect Timeline
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Real-Time Status Update Notifications */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 inline-flex items-center gap-2">
              <Bell className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <span>Status Updates</span>
            </h2>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {unreadCount} unread
            </span>
          </div>

          {notifications.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">
              Status notifications will appear here whenever a civic authority updates one of your reports.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[480px] overflow-y-auto">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className={`p-4 space-y-1.5 ${n.read ? 'bg-white' : 'bg-blue-50/40'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      to={`/complaints/${n.complaintId}`}
                      className="text-sm font-semibold text-slate-900 hover:text-blue-700 leading-snug"
                    >
                      {n.complaintTitle}
                    </Link>
                    {!n.read && (
                      <button
                        type="button"
                        onClick={() => void markNotificationRead(n.id)}
                        aria-label={`Mark update for ${n.complaintTitle} as read`}
                        title="Mark as read"
                        className="p-1 text-blue-700 hover:bg-blue-100 rounded cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-600">{n.message}</p>
                  <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {new Date(n.createdAt).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
