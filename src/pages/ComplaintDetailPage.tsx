import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, ShieldAlert, ThumbsUp } from 'lucide-react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  endorseComplaint,
  fetchComplaintById,
  fetchComplaintMedia,
  fetchComplaintUpdates,
  hasUserSupported,
} from '../lib/complaintsService';
import type {
  Complaint,
  ComplaintMedia,
  ComplaintUpdate,
} from '../types/civic';
import { VALIDATION_LIMITS } from '../types/civic';
import { sanitizePii } from '../utils/piiSanitizer';
import { PriorityText, StatusLabel } from '../components/StatusIndicator';
import { ComplaintImage } from '../components/ComplaintImage';

/**
 * Detailed complaint inspection view with evidence, resolution proof, and timeline.
 */
export function ComplaintDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { authReady, user, profile, signInWithGoogle } = useAuth();

  const [complaint, setComplaint] = useState<Complaint | null>(null);
  const [updates, setUpdates] = useState<ComplaintUpdate[]>([]);
  const [media, setMedia] = useState<ComplaintMedia[]>([]);
  const [alreadySupported, setAlreadySupported] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [supporting, setSupporting] = useState(false);

  const [followUpNote, setFollowUpNote] = useState('');
  const [postingNote, setPostingNote] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!id || !authReady) return;
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [docData, updateList, mediaList] = await Promise.all([
        fetchComplaintById(id),
        fetchComplaintUpdates(id),
        fetchComplaintMedia(id),
      ]);
      setComplaint(docData);
      setUpdates(updateList);
      setMedia(mediaList);
      if (user?.uid && docData) {
        const supported = await hasUserSupported(id, user.uid);
        setAlreadySupported(supported);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load complaint record.'
      );
    } finally {
      setLoading(false);
    }
  }, [id, authReady, user]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleSupport = async () => {
    if (!complaint) return;
    if (!user) {
      await signInWithGoogle();
      return;
    }
    setSupporting(true);
    setError(null);
    try {
      await endorseComplaint(complaint.id, user.uid);
      setAlreadySupported(true);
      setComplaint((prev) =>
        prev ? { ...prev, supportCount: prev.supportCount + 1 } : prev
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to add endorsement.'
      );
    } finally {
      setSupporting(false);
    }
  };

  const handleCitizenNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!complaint || !user || !profile) return;
    const trimmed = sanitizePii(followUpNote, VALIDATION_LIMITS.NOTE_MAX);
    if (trimmed.length < VALIDATION_LIMITS.NOTE_MIN) {
      setError(
        `Note must be between ${VALIDATION_LIMITS.NOTE_MIN} and ${VALIDATION_LIMITS.NOTE_MAX} characters.`
      );
      return;
    }

    setPostingNote(true);
    setError(null);
    const updatesPath = `complaints/${complaint.id}/updates`;
    try {
      const updateId = `upd_${crypto.randomUUID()}`;
      await addDoc(collection(db, updatesPath), {
        id: updateId,
        complaintId: complaint.id,
        authorUid: user.uid,
        authorName: profile.displayName.slice(0, 100),
        authorRole: 'citizen',
        status: complaint.status,
        note: trimmed,
        createdAt: serverTimestamp(),
      });
      setFollowUpNote('');
      await loadDetail();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, updatesPath);
    } finally {
      setPostingNote(false);
    }
  };

  if (!authReady || loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-4">
        <div className="h-8 w-48 bg-slate-200 rounded animate-pulse" />
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-14">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <h1 className="font-display text-xl font-bold text-slate-900">
            Sign In to View Full Complaint Audit Trail
          </h1>
          <p className="text-sm text-slate-600">
            Please sign in with Google to inspect evidence photos, municipal progress logs, and support this report.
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

  if (!complaint) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-14">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <h1 className="font-display text-xl font-bold text-slate-900">
            Complaint Record Not Found
          </h1>
          <p className="text-sm text-slate-600">
            The requested report does not exist or is restricted for moderation.
          </p>
          <Link
            to="/"
            className="inline-block px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800"
          >
            Back to Public Feed
          </Link>
        </div>
      </div>
    );
  }

  const evidenceMedia = media.find((m) => m.kind === 'evidence');
  const resolutionMedia = media.find((m) => m.kind === 'resolution');
  const initialPhoto = complaint.photoPath || evidenceMedia?.dataUrl || '';
  const isTerminal =
    complaint.status === 'Resolved' || complaint.status === 'Rejected';
  const isReporter = user?.uid === complaint.reporterUid;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back to Public Feed</span>
        </Link>

        <span className="font-mono text-xs text-slate-500">
          ID: {complaint.id}
        </span>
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

      {complaint.isSuspicious && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 text-sm px-4 py-3 rounded-lg flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">Flagged for Moderation Review</p>
            <p className="text-xs mt-0.5">{complaint.suspiciousReason}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Record Column */}
        <div className="lg:col-span-8 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4">
                <StatusLabel status={complaint.status} />
                <PriorityText priority={complaint.priority} />
              </div>

              <button
                type="button"
                disabled={isTerminal || alreadySupported || supporting}
                onClick={() => void handleSupport()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-55 rounded-lg transition-colors cursor-pointer"
              >
                <ThumbsUp className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {alreadySupported ? 'Supported' : 'Support Issue'}
                </span>
                <span className="font-mono font-semibold tabular-nums">
                  {complaint.supportCount}
                </span>
              </button>
            </div>

            <div className="space-y-2">
              <h1 className="font-display text-2xl font-bold text-slate-900 leading-snug">
                {complaint.title}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>{complaint.category}</span>
                <span aria-hidden="true">·</span>
                <span>{complaint.location}</span>
                {complaint.ward && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{complaint.ward}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>Reported by {complaint.reporterName}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {new Date(complaint.createdAt).toLocaleDateString()}
                </span>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 space-y-2">
              <h2 className="text-xs font-semibold text-slate-500">
                Citizen Report Details
              </h2>
              <p className="text-sm text-slate-800 whitespace-pre-line leading-relaxed">
                {complaint.description}
              </p>
            </div>

            {/* Photographic Evidence & Resolution Proof */}
            <div
              className={`grid gap-4 pt-2 ${
                resolutionMedia ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
              }`}
            >
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-slate-500">
                  Reported Evidence
                </p>
                <ComplaintImage
                  src={initialPhoto}
                  alt={`Evidence for ${complaint.title}`}
                  category={complaint.category}
                  className="w-full h-64 object-cover rounded-lg border border-slate-200"
                />
              </div>

              {resolutionMedia && (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-emerald-700 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Verified Resolution Proof</span>
                  </p>
                  <ComplaintImage
                    src={resolutionMedia.dataUrl}
                    alt={`Resolution proof for ${complaint.title}`}
                    category="Verified Resolution"
                    className="w-full h-64 object-cover rounded-lg border border-emerald-200"
                  />
                </div>
              )}
            </div>
          </section>

          {/* Verification Audit Timeline */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Verification & Progress Timeline
              </h2>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {updates.length} entries
              </span>
            </div>

            {updates.length === 0 ? (
              <p className="text-sm text-slate-500">
                No audit updates logged yet.
              </p>
            ) : (
              <ol className="divide-y divide-slate-100">
                {updates.map((upd) => (
                  <li key={upd.id} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs">
                        <StatusLabel status={upd.status} />
                        <span className="text-slate-400" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-medium text-slate-800">
                          {upd.authorName}
                        </span>
                        <span className="text-slate-500 capitalize">
                          ({upd.authorRole})
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {new Date(upd.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-sm text-slate-700">{upd.note}</p>
                  </li>
                ))}
              </ol>
            )}

            {isReporter && !isTerminal && (
              <form
                onSubmit={handleCitizenNote}
                className="pt-4 border-t border-slate-100 space-y-3"
              >
                <label
                  htmlFor="citizen-followup"
                  className="block text-xs font-medium text-slate-700"
                >
                  Add Additional Context Note
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="citizen-followup"
                    type="text"
                    value={followUpNote}
                    onChange={(e) => setFollowUpNote(e.target.value)}
                    placeholder="Share an update on site conditions..."
                    maxLength={VALIDATION_LIMITS.NOTE_MAX}
                    className="flex-1 px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  />
                  <button
                    type="submit"
                    disabled={postingNote}
                    className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                  >
                    {postingNote ? 'Posting...' : 'Post Note'}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>

        {/* Right: AI Assessment & Assignment Metadata */}
        <aside className="lg:col-span-4 space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              AI Triage & Dispatch Summary
            </h2>

            <div className="space-y-3 text-sm">
              <div>
                <p className="text-xs text-slate-500">Executive Summary</p>
                <p className="text-slate-800 mt-1">{complaint.aiSummary}</p>
              </div>

              <div className="pt-3 border-t border-slate-100">
                <p className="text-xs text-slate-500">Priority Rationale</p>
                <p className="text-slate-700 mt-1">{complaint.aiReasoning}</p>
              </div>

              <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-slate-500">AI Category</p>
                  <p className="font-medium text-slate-900 mt-0.5">
                    {complaint.aiCategory}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">AI Priority</p>
                  <p className="font-medium text-slate-900 mt-0.5">
                    {complaint.aiPriority}
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100">
                <p className="text-xs text-slate-500">Assigned Municipal Unit</p>
                <p className="font-medium text-slate-900 mt-0.5">
                  {complaint.assignedDepartment || 'Pending Authority Assignment'}
                </p>
              </div>

              {complaint.duplicateOfId && (
                <div className="pt-3 border-t border-slate-100">
                  <p className="text-xs text-slate-500">Linked Primary Issue</p>
                  <Link
                    to={`/complaints/${complaint.duplicateOfId}`}
                    className="font-mono text-xs text-blue-700 hover:underline mt-0.5 block"
                  >
                    {complaint.duplicateOfId}
                  </Link>
                </div>
              )}
            </div>
          </div>

          {(profile?.role === 'authority' || profile?.role === 'admin') && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Authority Action
              </h2>
              <p className="text-xs text-slate-600">
                Manage status transitions, priority, or upload resolution evidence in the Authority Desk.
              </p>
              <Link
                to="/authority"
                className="block text-center px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
              >
                Open Authority Desk
              </Link>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
