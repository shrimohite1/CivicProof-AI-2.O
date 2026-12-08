import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  CopyCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import {
  apiFetch,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { endorseComplaint } from '../lib/complaintsService';
import { compressImageFile, type CompressedImage } from '../lib/imageUtils';
import { sanitizePii } from '../utils/piiSanitizer';
import {
  classifyComplaintOffline,
  detectDuplicatesOffline,
} from '../utils/civicTriage';
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_PRIORITIES,
  VALIDATION_LIMITS,
  type AiAnalysisResult,
  type ComplaintCategory,
  type ComplaintPriority,
  type DuplicateCheckResult,
} from '../types/civic';

interface DraftFields {
  title: string;
  location: string;
  description: string;
}

function validateComplaintDraft(draft: DraftFields): string | null {
  const t = draft.title.trim();
  const l = draft.location.trim();
  const d = draft.description.trim();
  if (t.length < VALIDATION_LIMITS.TITLE_MIN || t.length > VALIDATION_LIMITS.TITLE_MAX) {
    return `Title must be between ${VALIDATION_LIMITS.TITLE_MIN} and ${VALIDATION_LIMITS.TITLE_MAX} characters.`;
  }
  if (l.length < VALIDATION_LIMITS.LOCATION_MIN || l.length > VALIDATION_LIMITS.LOCATION_MAX) {
    return `Location must be between ${VALIDATION_LIMITS.LOCATION_MIN} and ${VALIDATION_LIMITS.LOCATION_MAX} characters.`;
  }
  if (d.length < VALIDATION_LIMITS.DESCRIPTION_MIN || d.length > VALIDATION_LIMITS.DESCRIPTION_MAX) {
    return `Description must be between ${VALIDATION_LIMITS.DESCRIPTION_MIN} and ${VALIDATION_LIMITS.DESCRIPTION_MAX} characters.`;
  }
  return null;
}

/**
 * Citizen complaint submission page with client-side PII masking, Gemini AI triage, and duplicate detection.
 */
export function ReportIssuePage() {
  const navigate = useNavigate();
  const { user, profile, signInWithGoogle } = useAuth();

  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [ward, setWard] = useState('');
  const [category, setCategory] = useState<ComplaintCategory>('Potholes & Roads');
  const [priority, setPriority] = useState<ComplaintPriority>('Medium');
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState<CompressedImage | null>(null);

  const [aiResult, setAiResult] = useState<AiAnalysisResult | null>(null);
  const [duplicateResult, setDuplicateResult] =
    useState<DuplicateCheckResult | null>(null);

  const [analyzing, setAnalyzing] = useState(false);
  const [checkingDupes, setCheckingDupes] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [supportingMatch, setSupportingMatch] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      setPhoto(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process image.');
    }
  };

  const validateFields = (): string | null =>
    validateComplaintDraft({ title, location, description });

  const runAiAnalysis = async (): Promise<AiAnalysisResult | null> => {
    const validationErr = validateFields();
    if (validationErr) {
      setError(validationErr);
      return null;
    }
    setError(null);
    setAnalyzing(true);
    const cleanTitle = sanitizePii(title, VALIDATION_LIMITS.TITLE_MAX);
    const cleanDesc = sanitizePii(description, VALIDATION_LIMITS.DESCRIPTION_MAX);
    const cleanLoc = sanitizePii(location, VALIDATION_LIMITS.LOCATION_MAX);
    try {
      const result = await apiFetch<AiAnalysisResult>(
        '/api/ai/analyze-complaint',
        {
          method: 'POST',
          body: JSON.stringify({
            title: cleanTitle,
            description: cleanDesc,
            location: cleanLoc,
            imageBase64: photo?.dataUrl ?? '',
            imageMimeType: photo?.mimeType ?? '',
          }),
        }
      );
      setAiResult(result);
      setCategory(result.category);
      setPriority(result.suggestedPriority);
      return result;
    } catch {
      const fallback = classifyComplaintOffline({
        title: cleanTitle,
        description: cleanDesc,
        location: cleanLoc,
      });
      setAiResult(fallback);
      setCategory(fallback.category);
      setPriority(fallback.suggestedPriority);
      return fallback;
    } finally {
      setAnalyzing(false);
    }
  };

  const runDuplicateCheck = async () => {
    const validationErr = validateFields();
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setError(null);
    setCheckingDupes(true);
    const cleanTitle = sanitizePii(title, VALIDATION_LIMITS.TITLE_MAX);
    const cleanDesc = sanitizePii(description, VALIDATION_LIMITS.DESCRIPTION_MAX);
    const cleanLoc = sanitizePii(location, VALIDATION_LIMITS.LOCATION_MAX);
    try {
      const result = await apiFetch<DuplicateCheckResult>(
        '/api/ai/check-duplicates',
        {
          method: 'POST',
          body: JSON.stringify({
            title: cleanTitle,
            description: cleanDesc,
            location: cleanLoc,
            category,
          }),
        }
      );
      setDuplicateResult(result);
    } catch {
      setDuplicateResult(
        detectDuplicatesOffline(
          { title: cleanTitle, description: cleanDesc, location: cleanLoc, category },
          []
        )
      );
    } finally {
      setCheckingDupes(false);
    }
  };

  const handleSupportMatched = async () => {
    if (!user || !duplicateResult?.matchedComplaintId) return;
    setSupportingMatch(true);
    setError(null);
    try {
      await endorseComplaint(duplicateResult.matchedComplaintId, user.uid);
      navigate(`/complaints/${duplicateResult.matchedComplaintId}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not endorse the existing complaint.'
      );
    } finally {
      setSupportingMatch(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !profile) {
      await signInWithGoogle();
      return;
    }

    const validationErr = validateFields();
    if (validationErr) {
      setError(validationErr);
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      const triage = aiResult ?? (await runAiAnalysis());
      const complaintId = `cmp_${crypto.randomUUID()}`;
      const updateId = `upd_${crypto.randomUUID()}`;
      const mediaId = `evd_${crypto.randomUUID()}`;
      const cleanTitle = sanitizePii(title, VALIDATION_LIMITS.TITLE_MAX);
      const cleanDesc = sanitizePii(description, VALIDATION_LIMITS.DESCRIPTION_MAX);
      const cleanLoc = sanitizePii(location, VALIDATION_LIMITS.LOCATION_MAX);

      const batch = writeBatch(db);
      batch.set(doc(db, 'complaints', complaintId), {
        id: complaintId,
        title: cleanTitle,
        description: cleanDesc,
        category,
        location: cleanLoc,
        ward: ward.trim().slice(0, VALIDATION_LIMITS.WARD_MAX),
        status: 'Submitted',
        priority,
        aiCategory: triage?.category ?? category,
        aiPriority: triage?.suggestedPriority ?? priority,
        aiSummary: (
          triage?.aiSummary || `${category} reported at ${cleanLoc}: ${cleanTitle}`
        ).slice(0, 500),
        aiReasoning: (
          triage?.priorityReasoning ||
          `Classified as ${priority} priority by citizen report triage.`
        ).slice(0, 500),
        duplicateOfId: duplicateResult?.isDuplicate
          ? duplicateResult.matchedComplaintId
          : '',
        isSuspicious: Boolean(triage?.isSuspicious),
        suspiciousReason: triage?.isSuspicious
          ? triage.suspiciousReason.slice(0, 300)
          : '',
        isPublic: true,
        reporterUid: user.uid,
        reporterName: profile.displayName.slice(0, 100),
        assignedAuthorityUid: '',
        assignedDepartment: '',
        photoPath: '',
        hasEvidenceMedia: Boolean(photo),
        hasResolutionMedia: false,
        supportCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (photo) {
        batch.set(doc(db, 'complaints', complaintId, 'media', mediaId), {
          id: mediaId,
          complaintId,
          uploaderUid: user.uid,
          kind: 'evidence',
          mimeType: photo.mimeType,
          dataUrl: photo.dataUrl,
          createdAt: serverTimestamp(),
        });
      }

      batch.set(doc(db, 'complaints', complaintId, 'updates', updateId), {
        id: updateId,
        complaintId,
        authorUid: user.uid,
        authorName: profile.displayName.slice(0, 100),
        authorRole: 'citizen',
        status: 'Submitted',
        note: 'Initial civic complaint submitted with AI triage summary.',
        createdAt: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (fsErr) {
        handleFirestoreError(
          fsErr,
          OperationType.CREATE,
          `complaints/${complaintId}`
        );
      }

      navigate(`/complaints/${complaintId}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to submit complaint.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-14">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Sign In to Submit a Verified Civic Report
          </h1>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Verified citizen authentication prevents spam, protects public accountability, and delivers real-time resolution updates to your account.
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
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
          Report a Civic Issue
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Provide location details and evidence. Gemini AI classifies the issue, estimates safety priority, and checks for existing nearby reports.
        </p>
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
        {/* Left: Structured Complaint Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div className="space-y-1.5">
            <label
              htmlFor="complaint-title"
              className="block text-sm font-medium text-slate-800"
            >
              Issue Title
            </label>
            <input
              id="complaint-title"
              type="text"
              required
              minLength={VALIDATION_LIMITS.TITLE_MIN}
              maxLength={VALIDATION_LIMITS.TITLE_MAX}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Collapsed storm drain grate at 3rd Ave crosswalk"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="complaint-location"
                className="block text-sm font-medium text-slate-800"
              >
                Street Address or Intersection
              </label>
              <input
                id="complaint-location"
                type="text"
                required
                minLength={VALIDATION_LIMITS.LOCATION_MIN}
                maxLength={VALIDATION_LIMITS.LOCATION_MAX}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g., 412 Oak Avenue & 5th St"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="complaint-ward"
                className="block text-sm font-medium text-slate-800"
              >
                Neighborhood / Ward (Optional)
              </label>
              <input
                id="complaint-ward"
                type="text"
                maxLength={VALIDATION_LIMITS.WARD_MAX}
                value={ward}
                onChange={(e) => setWard(e.target.value)}
                placeholder="e.g., Ward 4 · Midtown"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="complaint-category"
                className="block text-sm font-medium text-slate-800"
              >
                Category
              </label>
              <select
                id="complaint-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ComplaintCategory)}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              >
                {COMPLAINT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="complaint-priority"
                className="block text-sm font-medium text-slate-800"
              >
                Urgency / Priority
              </label>
              <select
                id="complaint-priority"
                value={priority}
                onChange={(e) =>
                  setPriority(e.target.value as ComplaintPriority)
                }
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              >
                {COMPLAINT_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="complaint-description"
              className="block text-sm font-medium text-slate-800"
            >
              Detailed Description
            </label>
            <textarea
              id="complaint-description"
              required
              rows={4}
              minLength={VALIDATION_LIMITS.DESCRIPTION_MIN}
              maxLength={VALIDATION_LIMITS.DESCRIPTION_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the physical condition, safety hazard, how long it has persisted, and who is affected..."
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            />
          </div>

          <div className="space-y-2">
            <span className="block text-sm font-medium text-slate-800">
              Supporting Photograph (Optional)
            </span>
            <label className="flex items-center justify-center gap-2 border border-dashed border-slate-300 rounded-lg p-4 text-sm text-slate-600 hover:border-blue-700 hover:text-blue-700 transition-colors cursor-pointer">
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>
                {photo ? 'Replace uploaded photograph' : 'Upload JPEG, PNG, or WebP evidence'}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => void handlePhotoChange(e)}
                className="sr-only"
              />
            </label>
            {photo && (
              <div className="relative border border-slate-200 rounded-lg overflow-hidden">
                <img
                  src={photo.dataUrl}
                  alt="Citizen uploaded complaint evidence preview"
                  className="w-full max-h-56 object-cover"
                />
                <button
                  type="button"
                  onClick={() => setPhoto(null)}
                  className="absolute top-2 right-2 px-2.5 py-1 text-xs font-medium bg-white/90 text-slate-800 border border-slate-200 rounded-md hover:bg-white cursor-pointer"
                >
                  Remove
                </button>
              </div>
            )}
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void runAiAnalysis()}
                disabled={analyzing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                <span>{analyzing ? 'Analyzing...' : 'Analyze with Gemini AI'}</span>
              </button>

              <button
                type="button"
                onClick={() => void runDuplicateCheck()}
                disabled={checkingDupes}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <CopyCheck className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                <span>
                  {checkingDupes ? 'Checking...' : 'Check for Duplicates'}
                </span>
              </button>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {submitting ? 'Submitting Report...' : 'Submit Verified Report'}
            </button>
          </div>
        </form>

        {/* Right: AI Triage & Duplicate Detection Assistant */}
        <aside className="lg:col-span-5 space-y-5" aria-live="polite">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Gemini AI Triage Preview
              </h2>
              <span className="text-xs text-slate-500">
                Auto-runs on submit
              </span>
            </div>

            {!aiResult ? (
              <p className="text-sm text-slate-600">
                Enter your issue title, location, and description (plus an optional photo), then click <span className="font-medium text-slate-900">Analyze with Gemini AI</span> to preview classification, priority assessment, and dispatch summary.
              </p>
            ) : (
              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <p className="text-xs text-slate-500">Classified Category</p>
                    <p className="font-medium text-slate-900 mt-0.5">
                      {aiResult.category}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Suggested Priority</p>
                    <p className="font-medium text-slate-900 mt-0.5">
                      {aiResult.suggestedPriority}
                    </p>
                  </div>
                </div>

                <div>
                  <p className="text-xs text-slate-500">Executive Dispatch Summary</p>
                  <p className="text-slate-800 mt-1">{aiResult.aiSummary}</p>
                </div>

                <div>
                  <p className="text-xs text-slate-500">Priority Rationale</p>
                  <p className="text-slate-700 mt-1">
                    {aiResult.priorityReasoning}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-slate-500">Recommended Unit</p>
                  <p className="font-medium text-slate-900 mt-0.5">
                    {aiResult.recommendedDepartment}
                  </p>
                </div>

                {aiResult.isSuspicious && (
                  <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <p className="font-semibold">Flagged for Quality Review</p>
                      <p className="mt-0.5">{aiResult.suspiciousReason}</p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Duplicate Report Check
            </h2>

            {!duplicateResult ? (
              <p className="text-sm text-slate-600">
                Verify whether another neighbor has already reported this issue so community endorsements consolidate behind a single tracked ticket.
              </p>
            ) : duplicateResult.isDuplicate ? (
              <div className="space-y-3">
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-amber-900">
                    <span>Existing Active Match Found</span>
                    <span className="font-mono tabular-nums">
                      {duplicateResult.similarityScore}% match
                    </span>
                  </div>
                  <p className="text-sm font-medium text-slate-900">
                    {duplicateResult.matchedTitle}
                  </p>
                  <p className="text-xs text-slate-700">
                    {duplicateResult.reasoning}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={supportingMatch}
                    onClick={() => void handleSupportMatched()}
                    className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
                  >
                    {supportingMatch
                      ? 'Supporting...'
                      : 'Support Existing Report Instead'}
                  </button>
                  <Link
                    to={`/complaints/${duplicateResult.matchedComplaintId}`}
                    className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors"
                  >
                    Inspect Match
                  </Link>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-2 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-3.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-medium">No Duplicate Active Reports Found</p>
                  <p className="text-xs text-emerald-700 mt-0.5">
                    {duplicateResult.reasoning}
                  </p>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
