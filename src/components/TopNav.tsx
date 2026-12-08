import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Bell, LogIn, LogOut, Menu, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

/**
 * Sticky top navigation bar with role-aware links and notification drawer.
 */
export function TopNav() {
  const {
    user,
    profile,
    notifications,
    unreadCount,
    signInWithGoogle,
    signOut,
    markNotificationRead,
  } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSignIn = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `text-sm font-medium whitespace-nowrap shrink-0 pb-0.5 transition-colors border-b-2 ${
      isActive
        ? 'text-blue-700 border-blue-700'
        : 'text-slate-600 border-transparent hover:text-slate-900 hover:border-slate-300'
    }`;

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <Link
          to="/"
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          CivicProof AI
        </Link>

        {/* Zone 2: Concise single-line text navigation links */}
        <nav className="hidden md:flex items-center gap-6" aria-label="Primary">
          <NavLink to="/" end className={navLinkClass}>
            Public Feed
          </NavLink>
          <NavLink to="/report" className={navLinkClass}>
            Report Issue
          </NavLink>
          <NavLink to="/my-reports" className={navLinkClass}>
            My Reports
          </NavLink>
          {(profile?.role === 'authority' || profile?.role === 'admin') && (
            <NavLink to="/authority" className={navLinkClass}>
              Authority Desk
            </NavLink>
          )}
          {profile?.role === 'admin' && (
            <NavLink to="/admin" className={navLinkClass}>
              Admin Console
            </NavLink>
          )}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-3 shrink-0 relative">
          {!user ? (
            <button
              type="button"
              onClick={handleSignIn}
              disabled={signingIn}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{signingIn ? 'Signing In...' : 'Sign In'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setDrawerOpen((prev) => !prev)}
              aria-expanded={drawerOpen}
              aria-label="Open account and status updates menu"
              className="inline-flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="max-w-[140px] truncate">
                {profile?.displayName ?? user.displayName ?? 'Account'}
              </span>
              {unreadCount > 0 && (
                <span className="font-mono text-[11px] font-semibold text-blue-700">
                  ({unreadCount})
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            className="md:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg border border-slate-200"
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? (
              <X className="w-4 h-4" />
            ) : (
              <Menu className="w-4 h-4" />
            )}
          </button>

          {drawerOpen && user && (
            <div className="absolute right-0 top-12 w-80 bg-white border border-slate-200 rounded-xl shadow-lg p-4 space-y-4 z-40">
              <div className="border-b border-slate-100 pb-3">
                <p className="text-sm font-semibold text-slate-900 truncate">
                  {profile?.displayName ?? user.displayName}
                </p>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {user.email}
                </p>
                <p className="text-xs text-slate-600 mt-1.5 capitalize">
                  Role: <span className="font-medium text-slate-900">{profile?.role ?? 'citizen'}</span>
                  {profile?.department ? ` · ${profile.department}` : ''}
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                    <Bell className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    Status Updates
                  </span>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {unreadCount} unread
                  </span>
                </div>

                {notifications.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">
                    No complaint notifications yet.
                  </p>
                ) : (
                  <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">
                    {notifications.slice(0, 6).map((n) => (
                      <div
                        key={n.id}
                        className={`py-2 text-xs space-y-1 ${
                          n.read ? 'opacity-65' : ''
                        }`}
                      >
                        <Link
                          to={`/complaints/${n.complaintId}`}
                          onClick={() => {
                            void markNotificationRead(n.id);
                            setDrawerOpen(false);
                          }}
                          className="font-medium text-slate-900 hover:text-blue-700 block truncate"
                        >
                          {n.complaintTitle}
                        </Link>
                        <p className="text-slate-600 line-clamp-2">{n.message}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  void signOut();
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Nav Drawer */}
      {mobileMenuOpen && (
        <nav className="md:hidden border-t border-slate-200 bg-white px-4 py-3 flex flex-col gap-2">
          <Link
            to="/"
            onClick={() => setMobileMenuOpen(false)}
            className="py-2 text-sm font-medium text-slate-700 hover:text-blue-700"
          >
            Public Feed
          </Link>
          <Link
            to="/report"
            onClick={() => setMobileMenuOpen(false)}
            className="py-2 text-sm font-medium text-slate-700 hover:text-blue-700"
          >
            Report Issue
          </Link>
          <Link
            to="/my-reports"
            onClick={() => setMobileMenuOpen(false)}
            className="py-2 text-sm font-medium text-slate-700 hover:text-blue-700"
          >
            My Reports
          </Link>
          {(profile?.role === 'authority' || profile?.role === 'admin') && (
            <Link
              to="/authority"
              onClick={() => setMobileMenuOpen(false)}
              className="py-2 text-sm font-medium text-slate-700 hover:text-blue-700"
            >
              Authority Desk
            </Link>
          )}
          {profile?.role === 'admin' && (
            <Link
              to="/admin"
              onClick={() => setMobileMenuOpen(false)}
              className="py-2 text-sm font-medium text-slate-700 hover:text-blue-700"
            >
              Admin Console
            </Link>
          )}
        </nav>
      )}
    </header>
  );
}
