import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  apiFetch,
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type { CitizenNotification, UserProfile, UserRole } from '../types/civic';

const BOOTSTRAPPED_ADMIN_EMAIL = 'officialbharatlux@gmail.com';

interface AuthContextValue {
  authReady: boolean;
  user: User | null;
  profile: UserProfile | null;
  notifications: CitizenNotification[];
  unreadCount: number;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  markNotificationRead: (notificationId: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function normalizeTimestamp(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

/**
 * React context provider managing Firebase Auth, Firestore user profiles, and live notifications.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [notifications, setNotifications] = useState<CitizenNotification[]>([]);
  const [authError, setAuthError] = useState<string | null>(null);

  const ensureAndLoadProfile = useCallback(async (firebaseUser: User) => {
    const uid = firebaseUser.uid;
    const email = (firebaseUser.email ?? '').toLowerCase();
    const displayName =
      firebaseUser.displayName?.trim().slice(0, 100) ||
      email.split('@')[0] ||
      'Citizen';

    const userRef = doc(db, 'users', uid);
    const privateRef = doc(db, 'users', uid, 'private', 'info');

    try {
      const snap = await getDoc(userRef);
      if (!snap.exists()) {
        const initialRole: UserRole =
          email === BOOTSTRAPPED_ADMIN_EMAIL && firebaseUser.emailVerified
            ? 'admin'
            : 'citizen';

        const batch = writeBatch(db);
        batch.set(userRef, {
          uid,
          displayName,
          role: initialRole,
          department:
            initialRole === 'admin' ? 'Civic Oversight & Administration' : '',
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(privateRef, {
          uid,
          email,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      }

      const freshSnap = await getDoc(userRef);
      const data = freshSnap.data();

      // Also verify session via backend RBAC endpoint
      let serverRole: UserRole | undefined;
      let serverDepartment = '';
      try {
        const session = await apiFetch<{
          role: UserRole;
          department: string;
        }>('/api/auth/session');
        serverRole = session.role;
        serverDepartment = session.department;
      } catch {
        // Fallback to Firestore profile if backend session check fails transiently
      }

      if (data) {
        setProfile({
          uid,
          displayName: String(data.displayName ?? displayName),
          role: serverRole ?? (data.role as UserRole) ?? 'citizen',
          department: serverDepartment || String(data.department ?? ''),
          active: Boolean(data.active ?? true),
          email,
          createdAt: normalizeTimestamp(data.createdAt),
          updatedAt: normalizeTimestamp(data.updatedAt),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `users/${uid}`);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthError(null);
      if (nextUser) {
        try {
          await ensureAndLoadProfile(nextUser);
        } catch (err) {
          setAuthError(
            err instanceof Error ? err.message : 'Failed to load user profile.'
          );
        }
      } else {
        setProfile(null);
        setNotifications([]);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, [ensureAndLoadProfile]);

  useEffect(() => {
    if (!authReady || !user?.uid) return;
    const notifPath = `users/${user.uid}/notifications`;
    const q = query(
      collection(db, notifPath),
      orderBy('createdAt', 'desc'),
      limit(25)
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: CitizenNotification[] = snapshot.docs.map((d) => {
          const raw = d.data();
          return {
            id: d.id,
            userId: String(raw.userId ?? user.uid),
            complaintId: String(raw.complaintId ?? ''),
            complaintTitle: String(raw.complaintTitle ?? 'Complaint Update'),
            status: raw.status,
            message: String(raw.message ?? ''),
            read: Boolean(raw.read),
            createdAt: normalizeTimestamp(raw.createdAt),
          };
        });
        setNotifications(items);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, notifPath);
      }
    );
    return unsubscribe;
  }, [authReady, user?.uid]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await signInWithPopup(auth, provider);
  }, []);

  const signOut = useCallback(async () => {
    await firebaseSignOut(auth);
    setProfile(null);
    setNotifications([]);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (auth.currentUser) {
      await ensureAndLoadProfile(auth.currentUser);
    }
  }, [ensureAndLoadProfile]);

  const markNotificationRead = useCallback(
    async (notificationId: string) => {
      if (!user?.uid) return;
      const path = `users/${user.uid}/notifications/${notificationId}`;
      try {
        await updateDoc(doc(db, path), { read: true });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user?.uid]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const contextValue = useMemo<AuthContextValue>(
    () => ({
      authReady,
      user,
      profile,
      notifications,
      unreadCount,
      authError,
      signInWithGoogle,
      signOut,
      refreshProfile,
      markNotificationRead,
    }),
    [
      authReady,
      user,
      profile,
      notifications,
      unreadCount,
      authError,
      signInWithGoogle,
      signOut,
      refreshProfile,
      markNotificationRead,
    ]
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
}

/**
 * Accesses the current CivicProof AI authentication and notification context.
 */
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}
