import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Lock, Upload } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/firebase';
import { fetchAllComplaintsForStaff } from '../lib/complaintsService';
import { compressImageFile, type CompressedImage } from '../lib/imageUtils';
import {
  COMPLAINT_PRIORITIES,
  COMPLAINT_STATUSES,
  MUNICIPAL_DEPARTMENTS,
  VALIDATION_LIMITS,
  type Complaint,
  type ComplaintPriority,
  type ComplaintStatus,
} from '../types/civic';
import { PriorityText, StatusLabel } from '../components/StatusIndicator';

/**
 * Municipal Authority dispatch console for status transitions and resolution proof.
 */
export function AuthorityDashboardPage() {
  const { user, profile } = useAuth();
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Action form state
  const [nextStatus, setNextStatus] = useState<ComplaintStatus>('Under Review');
  const [nextPriority, setNextPriority] = useState<ComplaintPriority>('Medium');
  const [assignedDepartment, setAssignedDepartment] = useState<string>(
    MUNICIPAL_DEPARTMENTS[0]
  );
  const [progressNote, setProgressNote] = useState('');
  const [resolutionPhoto, setResolutionPhoto] = useState<CompressedImage | null>(
    null
  );
  const [saving, setSaving] = useState(false);

  const isAuthorized =
    profile?.role === 'authority' || profile?.role === 'admin';

  const loadQueue = useCallback(async () => {
    if (!isAuthorized) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const items = await fetchAllComplaintsForStaff();
      setComplaints(items);
      if (items.length > 0 && !selectedId) {
        setSelectedId(items[0].id);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load authority operations queue.'
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthorized, selectedId]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const selectedComplaint = useMemo(
    () => complaints.find((c) => c.id === selectedId) ?? null,
    [complaints, selectedId]
  );

  useEffect(() => {
    if (!selectedComplaint) return;
    setNextStatus(selectedComplaint.status);
    setNextPriority(selectedComplaint.priority);
    setAssignedDepartment(
      selectedComplaint.assignedDepartment ||
        profile?.department ||
        MUNICIPAL_DEPARTMENTS[0]
    );
    setProgressNote('');
    setResolutionPhoto(null);
    setSuccessMsg(null);
  }, [selectedComplaint, profile?.department]);

  const filteredQueue = useMemo(() => {
    if (statusFilter === 'all') return complaints;
    return complaints.filter((c) => c.status === statusFilter);
  }, [complaints, statusFilter]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of complaints) {
      counts[c.status] = (counts[c.status] ?? 0) + 1;
    }
    return counts;
  }, [complaints]);

  const handleResolutionUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      setResolutionPhoto(compressed);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to process resolution image.'
      );
    }
  };

  const handleUpdateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedComplaint) return;
    if (progressNote.trim().length < VALIDATION_LIMITS.NOTE_MIN) {
      setError(
        `Please enter a progress note of at least ${VALIDATION_LIMITS.NOTE_MIN} characters.`
      );
      return;
    }

    setSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch<{ ok: boolean }>(
        `/api/complaints/${selectedComplaint.id}/status`,
        {
          method: 'POST',
          body: JSON.stringify({
            status: nextStatus,
            priority: nextPriority,
            assignedDepartment,
            note: progressNote.trim(),
            resolutionDataUrl: resolutionPhoto?.dataUrl ?? '',
            resolutionMimeType: resolutionPhoto?.mimeType ?? '',
          }),
        }
      );
      setSuccessMsg(
        `Updated "${selectedComplaint.title}" to ${nextStatus} and notified the citizen.`
      );
      setProgressNote('');
      setResolutionPhoto(null);
      await loadQueue();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to update complaint status.'
      );
    } finally {
      setSaving(false);
    }
  };

  if (!user || !isAuthorized) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-14">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <Lock className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
          <h1 className="font-display text-xl font-bold text-slate-900">
            Civic Authority Access Required
          </h1>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            This operations desk is restricted to verified Civic Authority and Administrator accounts.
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

  const isLockedForAuthority =
    profile?.role === 'authority' &&
    selectedComplaint !== null &&
    (selectedComplaint.status === 'Resolved' ||
      selectedComplaint.status === 'Rejected');

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Sidebar Navigation & Status Filters (240px+ equivalent on desktop) */}
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h1 className="font-display text-lg font-bold text-slate-900">
              Authority Desk
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {profile?.department || 'Municipal Field Operations'}
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-xs font-semibold text-slate-500 px-2 pb-1">
              Queue Filter
            </p>
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`w-full flex items-center justify-between px-3 py-2 text-xs font-medium rounded-lg cursor-pointer ${
                statusFilter === 'all'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span>All Assigned & Open</span>
              <span className="font-mono tabular-nums">{complaints.length}</span>
            </button>
            {COMPLAINT_STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`w-full flex items-center justify-between px-3 py-2 text-xs font-medium rounded-lg cursor-pointer ${
                  statusFilter === st
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span>{st}</span>
                <span className="font-mono tabular-nums">{statusCounts[st] ?? 0}</span>
              </button>
            ))}
          </div>
        </aside>

        {/* Main Operational Queue & Action Panel */}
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
          {successMsg && (
            <div
              role="status"
              aria-live="polite"
              className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-4 py-3 rounded-lg flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* High-Density Operations Table */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Active Dispatch Queue
              </h2>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {filteredQueue.length} records
              </span>
            </div>

            {loading ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-10 bg-slate-100 rounded animate-pulse"
                  />
                ))}
              </div>
            ) : filteredQueue.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No complaints in this status filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-2.5 px-4">Complaint</th>
                      <th className="py-2.5 px-4">Category</th>
                      <th className="py-2.5 px-4">Priority</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4 text-right">Votes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredQueue.map((item) => {
                      const isSelected = item.id === selectedId;
                      return (
                        <tr
                          key={item.id}
                          onClick={() => setSelectedId(item.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-2.5 px-4 max-w-[260px]">
                            <p className="font-medium text-slate-900 truncate">
                              {item.title}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
                              {item.location}
                            </p>
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                            {item.category}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <PriorityText priority={item.priority} />
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <StatusLabel status={item.status} />
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-xs font-semibold text-slate-700 tabular-nums">
                            {item.supportCount}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Selected Complaint Dispatch & Evidence Panel */}
          {selectedComplaint && (
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
                <div className="space-y-1">
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    {selectedComplaint.title}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {selectedComplaint.location} · Reported by{' '}
                    {selectedComplaint.reporterName}
                  </p>
                </div>
                <Link
                  to={`/complaints/${selectedComplaint.id}`}
                  className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100 whitespace-nowrap"
                >
                  Open Full Record
                </Link>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-sm text-slate-700 space-y-1">
                <p className="text-xs font-semibold text-slate-500">
                  AI Dispatch Brief
                </p>
                <p>{selectedComplaint.aiSummary}</p>
              </div>

              {isLockedForAuthority ? (
                <div className="bg-slate-100 border border-slate-200 rounded-lg p-4 text-sm text-slate-700 flex items-center gap-2.5">
                  <Lock className="w-4 h-4 shrink-0 text-slate-500" aria-hidden="true" />
                  <span>
                    This complaint is in terminal state ({selectedComplaint.status}) and locked from further field edits. Contact an Administrator to reopen if necessary.
                  </span>
                </div>
              ) : (
                <form onSubmit={handleUpdateSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="auth-status"
                        className="block text-xs font-medium text-slate-700"
                      >
                        Update Status
                      </label>
                      <select
                        id="auth-status"
                        value={nextStatus}
                        onChange={(e) =>
                          setNextStatus(e.target.value as ComplaintStatus)
                        }
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                      >
                        {COMPLAINT_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="auth-priority"
                        className="block text-xs font-medium text-slate-700"
                      >
                        Manage Priority
                      </label>
                      <select
                        id="auth-priority"
                        value={nextPriority}
                        onChange={(e) =>
                          setNextPriority(e.target.value as ComplaintPriority)
                        }
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                      >
                        {COMPLAINT_PRIORITIES.map((pr) => (
                          <option key={pr} value={pr}>
                            {pr}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="auth-dept"
                        className="block text-xs font-medium text-slate-700"
                      >
                        Assigned Unit
                      </label>
                      <select
                        id="auth-dept"
                        value={assignedDepartment}
                        onChange={(e) => setAssignedDepartment(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                      >
                        {MUNICIPAL_DEPARTMENTS.map((dept) => (
                          <option key={dept} value={dept}>
                            {dept}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-note"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Official Progress Note (Sent to Citizen)
                    </label>
                    <textarea
                      id="auth-note"
                      required
                      rows={3}
                      minLength={VALIDATION_LIMITS.NOTE_MIN}
                      maxLength={VALIDATION_LIMITS.NOTE_MAX}
                      value={progressNote}
                      onChange={(e) => setProgressNote(e.target.value)}
                      placeholder="Describe crew inspection findings, scheduled repair window, or verification of completion..."
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                  </div>

                  <div className="space-y-2">
                    <span className="block text-xs font-medium text-slate-700">
                      Resolution Evidence Photo (Optional, Recommended for Resolved)
                    </span>
                    <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer">
                      <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {resolutionPhoto
                          ? 'Replace Resolution Photo'
                          : 'Attach Resolution Photo'}
                      </span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => void handleResolutionUpload(e)}
                        className="sr-only"
                      />
                    </label>
                    {resolutionPhoto && (
                      <div className="mt-2 max-w-xs border border-slate-200 rounded-lg overflow-hidden">
                        <img
                          src={resolutionPhoto.dataUrl}
                          alt="Resolution evidence preview"
                          className="w-full h-36 object-cover"
                        />
                      </div>
                    )}
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="submit"
                      disabled={saving}
                      className="px-5 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {saving
                        ? 'Saving Update...'
                        : 'Save Status & Notify Citizen'}
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
