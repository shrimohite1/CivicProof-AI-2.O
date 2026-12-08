import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockApiFetch = vi.fn();

vi.mock('../src/lib/firebase', () => ({
  auth: { currentUser: { uid: 'uid_citizen_1' } },
  db: {},
  OperationType: { CREATE: 'create', LIST: 'list', GET: 'get', UPDATE: 'update', WRITE: 'write', DELETE: 'delete' },
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
  handleFirestoreError: vi.fn(),
}));

vi.mock('../src/lib/complaintsService', () => ({
  fetchPublicComplaints: vi.fn(async () => []),
  fetchComplaintMedia: vi.fn(async () => []),
  endorseComplaint: vi.fn(async () => undefined),
  seedSampleCivicCases: vi.fn(async () => 0),
}));

vi.mock('../src/context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({
    authReady: true,
    user: { uid: 'uid_citizen_1', displayName: 'Asha Citizen', email: 'asha@example.org' },
    profile: {
      uid: 'uid_citizen_1',
      displayName: 'Asha Citizen',
      role: 'citizen',
      department: '',
      active: true,
      createdAt: '',
      updatedAt: '',
    },
    notifications: [],
    unreadCount: 0,
    authError: null,
    signInWithGoogle: vi.fn(),
    signOut: vi.fn(),
    refreshProfile: vi.fn(),
    markNotificationRead: vi.fn(),
  }),
}));

import App from '../src/App';
import { ReportIssuePage } from '../src/pages/ReportIssuePage';

describe('CivicProof AI smoke & accessibility verification', () => {
  beforeEach(() => {
    mockApiFetch.mockReset();
  });

  it('renders skip-to-content link, single main landmark, header, and footer in App shell', async () => {
    render(<App />);
    const skipLink = screen.getByRole('link', { name: /skip to main content/i });
    expect(skipLink).toHaveAttribute('href', '#main-content');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText(/From Civic Complaints to Verified Action/i)).toBeInTheDocument();
    });
  });

  it('scrubs PII locally before AI triage and activates offline fallback when backend is unreachable', async () => {
    mockApiFetch.mockRejectedValueOnce(new Error('Offline demo mode'));
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <ReportIssuePage />
      </MemoryRouter>
    );

    await user.type(
      screen.getByLabelText(/Issue Title/i),
      'Deep pothole hazard outside Ward 4 clinic'
    );
    await user.type(
      screen.getByLabelText(/Street Address or Intersection/i),
      '412 Oak Avenue'
    );
    await user.type(
      screen.getByLabelText(/Detailed Description/i),
      'Deep asphalt pothole forcing buses to swerve; witness phone +91 98765 43210 and email citizen@example.com.'
    );

    await user.click(screen.getByRole('button', { name: /Analyze with Gemini AI/i }));

    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledTimes(1);
    });

    const [, fetchOpts] = mockApiFetch.mock.calls[0] as [string, { body: string }];
    expect(fetchOpts.body).toContain('[PHONE_1]');
    expect(fetchOpts.body).toContain('[EMAIL_1]');
    expect(fetchOpts.body).not.toContain('98765');
    expect(fetchOpts.body).not.toContain('citizen@example.com');

    await waitFor(() => {
      expect(screen.getByText(/Public Works & Roads/i)).toBeInTheDocument();
    });
  });
});
