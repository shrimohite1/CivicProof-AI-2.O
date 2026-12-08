import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TopNav } from './components/TopNav';
import { PublicFeedPage } from './pages/PublicFeedPage';
import { ReportIssuePage } from './pages/ReportIssuePage';
import { MyReportsPage } from './pages/MyReportsPage';
import { ComplaintDetailPage } from './pages/ComplaintDetailPage';
import { AuthorityDashboardPage } from './pages/AuthorityDashboardPage';
import { AdminConsolePage } from './pages/AdminConsolePage';

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
            <TopNav />
            <div className="flex-1">
              <Routes>
                <Route path="/" element={<PublicFeedPage />} />
                <Route path="/report" element={<ReportIssuePage />} />
                <Route path="/my-reports" element={<MyReportsPage />} />
                <Route path="/complaints/:id" element={<ComplaintDetailPage />} />
                <Route path="/authority" element={<AuthorityDashboardPage />} />
                <Route path="/admin" element={<AdminConsolePage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </div>
            <footer className="border-t border-slate-200 bg-white mt-12">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
                <span>CivicProof AI · Public Civic Reporting & Verification</span>
                <span>Transparent municipal accountability ledger</span>
              </div>
            </footer>
          </div>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
