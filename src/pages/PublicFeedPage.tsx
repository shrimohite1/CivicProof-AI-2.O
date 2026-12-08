import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Search,
  ThumbsUp,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  endorseComplaint,
  fetchComplaintMedia,
  fetchPublicComplaints,
  seedSampleCivicCases,
} from '../lib/complaintsService';
import {
  COMPLAINT_CATEGORIES,
  type Complaint,
  type ComplaintPriority,
} from '../types/civic';
import { PriorityText, StatusLabel } from '../components/StatusIndicator';
import { ComplaintImage } from '../components/ComplaintImage';

const HERO_IMAGE = '/src/assets/images/hero_civic_infrastructure_1796710525860.jpg';

const PRIORITY_WEIGHT: Record<ComplaintPriority, number> = {
  Critical: 4,
  High: 3,
  Medium: 2,
  Low: 1,
};

/**
 * Public Civic Accountability Feed displaying live reports, KPI summary, and endorsements.
 */
export function PublicFeedPage() {
  const { authReady, user, profile, signInWithGoogle } = useAuth();
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [mediaMap, setMediaMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<
    'all' | 'open' | 'in_progress' | 'resolved'
  >('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'supported' | 'priority'>('newest');
  const [supportingId, setSupportingId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  const formatErrorMessage = (err: unknown, fallback: string) => {
    if (!(err instanceof Error)) return fallback;
    try {
      const parsed = JSON.parse(err.message) as {
        error?: string;
        path?: string;
      };
      if (parsed?.error) {
        return `Database access error on ${parsed.path ?? 'complaints'}: ${parsed.error} Ensure firestore.rules is deployed to your Firebase project.`;
      }
    } catch {
      // ignore non-JSON errors
    }
    return err.message;
  };

  const loadFeed = useCallback(async () => {
    if (!authReady) return;
    if (!user) {
      setComplaints([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const items = await fetchPublicComplaints();
      setComplaints(items);

      // Load uploaded citizen evidence thumbnails for items with hasEvidenceMedia
      const itemsNeedingMedia = items.filter(
        (c) => c.hasEvidenceMedia && !c.photoPath
      );
      if (itemsNeedingMedia.length > 0) {
        const entries = await Promise.all(
          itemsNeedingMedia.slice(0, 12).map(async (c) => {
            try {
              const media = await fetchComplaintMedia(c.id);
              const evidence = media.find((m) => m.kind === 'evidence');
              return [c.id, evidence?.dataUrl ?? ''] as const;
            } catch {
              return [c.id, ''] as const;
            }
          })
        );
        const nextMap: Record<string, string> = {};
        for (const [id, url] of entries) {
          if (url) nextMap[id] = url;
        }
        setMediaMap(nextMap);
      }
    } catch (err) {
      setError(formatErrorMessage(err, 'Unable to load public complaints.'));
    } finally {
      setLoading(false);
    }
  }, [authReady, user]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  const kpis = useMemo(() => {
    const total = complaints.length;
    const resolved = complaints.filter((c) => c.status === 'Resolved').length;
    const active = complaints.filter(
      (c) => c.status !== 'Resolved' && c.status !== 'Rejected'
    ).length;
    const totalSupports = complaints.reduce((acc, c) => acc + c.supportCount, 0);
    const rate = total > 0 ? Math.round((resolved / total) * 100) : 0;
    return { active, resolved, totalSupports, rate };
  }, [complaints]);

  const filteredComplaints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = complaints.filter((c) => {
      if (statusFilter === 'open') {
        if (c.status !== 'Submitted' && c.status !== 'Under Review') return false;
      } else if (statusFilter === 'in_progress') {
        if (c.status !== 'Assigned' && c.status !== 'In Progress') return false;
      } else if (statusFilter === 'resolved') {
        if (c.status !== 'Resolved') return false;
      }

      if (categoryFilter !== 'all' && c.category !== categoryFilter) {
        return false;
      }

      if (q) {
        const hay = `${c.title} ${c.location} ${c.ward} ${c.category} ${c.aiSummary}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return filtered.sort((a, b) => {
      if (sortBy === 'supported') return b.supportCount - a.supportCount;
      if (sortBy === 'priority') {
        return PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [complaints, statusFilter, categoryFilter, searchQuery, sortBy]);

  const handleSupport = async (complaint: Complaint) => {
    setFeedback(null);
    if (!user) {
      await signInWithGoogle();
      return;
    }
    setSupportingId(complaint.id);
    try {
      await endorseComplaint(complaint.id, user.uid);
      setComplaints((prev) =>
        prev.map((item) =>
          item.id === complaint.id
            ? { ...item, supportCount: item.supportCount + 1 }
            : item
        )
      );
      setFeedback(`Added your support to "${complaint.title}".`);
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'Could not record support.'
      );
    } finally {
      setSupportingId(null);
    }
  };

  const handleSeed = async () => {
    if (!user || !profile) return;
    setSeeding(true);
    setFeedback(null);
    try {
      const count = await seedSampleCivicCases(user.uid, profile.displayName);
      setFeedback(`Loaded ${count} verified sample civic cases.`);
      await loadFeed();
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'Unable to seed sample complaints.'
      );
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-10">
      {/* Hero Split Section */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-6 p-6 sm:p-10 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <p className="text-xs font-medium text-blue-700">
                Public Civic Accountability Ledger
              </p>
              <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance leading-tight">
                From Civic Complaints to Verified Action
              </h1>
              <p className="text-base text-slate-600 max-w-xl leading-relaxed">
                Report neighborhood infrastructure issues with photographic evidence. AI triage classifies severity, prevents duplicate tickets, and tracks municipal resolution through verified completion.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                to="/report"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap"
              >
                <span>Report an Issue</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
              <a
                href="#public-ledger"
                className="inline-flex items-center px-5 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap"
              >
                Browse Active Ledger
              </a>
            </div>
          </div>

          <div className="lg:col-span-6 min-h-[260px] lg:min-h-[360px]">
            <ComplaintImage
              src={HERO_IMAGE}
              alt="Modern resurfaced municipal avenue and pedestrian crosswalk"
              category="Civic Infrastructure"
              className="w-full h-full lg:h-full object-cover"
            />
          </div>
        </div>

        {/* Full-Width 4-Column KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-slate-200 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 bg-slate-50/70">
          <div className="p-5">
            <p className="text-xs text-slate-500">Active Open Issues</p>
            <p className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
              {kpis.active}
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs text-slate-500">Verified Resolved</p>
            <p className="font-mono text-2xl font-semibold text-emerald-700 mt-1 tabular-nums">
              {kpis.resolved}
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs text-slate-500">Citizen Endorsements</p>
            <p className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
              {kpis.totalSupports}
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs text-slate-500">Verified Resolution Rate</p>
            <p className="font-mono text-2xl font-semibold text-blue-700 mt-1 tabular-nums">
              {kpis.rate}%
            </p>
          </div>
        </div>
      </section>

      {/* Public Ledger & Filters */}
      <section id="public-ledger" className="space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900">
              Public Complaint Registry
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Endorse active reports in your neighborhood to elevate municipal dispatch priority.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Segmented Filter Tabs */}
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['all', 'All Reports'],
                  ['open', 'Submitted'],
                  ['in_progress', 'In Progress'],
                  ['resolved', 'Resolved'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === key
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Search & Secondary Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-6 relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              id="public-feed-search"
              type="search"
              aria-label="Search public complaints"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by street, ward, keyword, or issue summary..."
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            />
          </div>

          <div className="sm:col-span-3">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            >
              <option value="all">All Categories</option>
              {COMPLAINT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3">
            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as 'newest' | 'supported' | 'priority')
              }
              aria-label="Sort complaints"
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            >
              <option value="newest">Newest Reported</option>
              <option value="supported">Most Supported</option>
              <option value="priority">Highest Priority</option>
            </select>
          </div>
        </div>

        {feedback && (
          <div
            role="status"
            aria-live="polite"
            className="bg-blue-50 border border-blue-200 text-blue-900 text-sm px-4 py-3 rounded-lg"
          >
            {feedback}
          </div>
        )}

        {error && (
          <div
            role="alert"
            aria-live="polite"
            className="bg-red-50 border border-red-200 text-red-800 text-sm px-4 py-3 rounded-lg"
          >
            {error}
          </div>
        )}

        {/* Sign-in Gate or Loading Skeletons or Feed */}
        {!authReady || loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden animate-pulse"
              >
                <div className="h-44 bg-slate-200" />
                <div className="p-5 space-y-3">
                  <div className="h-4 bg-slate-200 rounded w-3/4" />
                  <div className="h-3 bg-slate-100 rounded w-1/2" />
                  <div className="h-12 bg-slate-100 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : !user ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-10 space-y-6">
            <div className="max-w-xl space-y-2">
              <h3 className="font-display text-xl font-bold text-slate-900">
                Sign In to Access the Live Civic Ledger
              </h3>
              <p className="text-sm text-slate-600">
                Authenticate with Google to browse verified neighborhood reports, endorse priority issues, submit new complaints with Gemini AI triage, and track municipal resolution.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                <p className="text-xs font-semibold text-slate-900">
                  01. Report with Evidence
                </p>
                <p className="text-xs text-slate-600">
                  Attach street photos and location details in seconds.
                </p>
              </div>
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                <p className="text-xs font-semibold text-slate-900">
                  02. Gemini AI Triage
                </p>
                <p className="text-xs text-slate-600">
                  Automatic categorization, priority scoring, and duplicate checks.
                </p>
              </div>
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                <p className="text-xs font-semibold text-slate-900">
                  03. Verified Resolution
                </p>
                <p className="text-xs text-slate-600">
                  Follow progress notes and authority completion photos.
                </p>
              </div>
            </div>
            <div>
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="px-5 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
              >
                Sign In with Google
              </button>
            </div>
          </div>
        ) : filteredComplaints.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
            <h3 className="font-display text-lg font-semibold text-slate-900">
              No Civic Reports Match Your View
            </h3>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              {complaints.length === 0
                ? 'The public ledger currently has no active complaints. Submit the first verified civic report for your neighborhood.'
                : 'Try adjusting your search keywords, category, or status filter.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/report"
                className="px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
              >
                Submit a Complaint
              </Link>
              {profile?.role === 'admin' && complaints.length === 0 && (
                <button
                  type="button"
                  onClick={handleSeed}
                  disabled={seeding}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  {seeding ? 'Loading Sample Cases...' : 'Seed 4 Sample Civic Cases'}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredComplaints.map((complaint) => {
              const imgSrc =
                complaint.photoPath || mediaMap[complaint.id] || '';
              const dateLabel = new Date(complaint.createdAt).toLocaleDateString(
                undefined,
                { month: 'short', day: 'numeric', year: 'numeric' }
              );
              const isTerminal =
                complaint.status === 'Resolved' ||
                complaint.status === 'Rejected';

              return (
                <article
                  key={complaint.id}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between transition-colors hover:border-slate-300"
                >
                  <div>
                    <Link to={`/complaints/${complaint.id}`} className="block">
                      <ComplaintImage
                        src={imgSrc}
                        alt={complaint.title}
                        category={complaint.category}
                        className="w-full h-44 object-cover"
                      />
                    </Link>

                    <div className="p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <StatusLabel status={complaint.status} />
                        <PriorityText priority={complaint.priority} />
                      </div>

                      <Link
                        to={`/complaints/${complaint.id}`}
                        className="block font-display text-base font-semibold text-slate-900 hover:text-blue-700 transition-colors leading-snug"
                      >
                        {complaint.title}
                      </Link>

                      {/* Zero-Pill Unboxed Metadata */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                        <span>{complaint.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate max-w-[180px]">
                          {complaint.location}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{dateLabel}</span>
                      </div>

                      <p className="text-sm text-slate-600 line-clamp-3">
                        {complaint.aiSummary || complaint.description}
                      </p>
                    </div>
                  </div>

                  <div className="px-5 py-3.5 border-t border-slate-100 flex items-center justify-between gap-3 bg-slate-50/50">
                    <button
                      type="button"
                      disabled={isTerminal || supportingId === complaint.id}
                      onClick={() => void handleSupport(complaint)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:border-blue-700 hover:text-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <ThumbsUp className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Support</span>
                      <span className="font-mono tabular-nums font-semibold">
                        {complaint.supportCount}
                      </span>
                    </button>

                    <Link
                      to={`/complaints/${complaint.id}`}
                      className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                    >
                      View Audit Trail
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
