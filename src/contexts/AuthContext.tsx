import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCustomToken,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth } from '../lib/firebase';
import {
  callBootstrapSuperAdmin,
  callLoginWithUserId,
  fetchFamily,
  fetchUserProfile,
} from '../services/firestoreService';
import type { Family, UserProfile } from '../types';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  family: Family | null;
  loading: boolean;
  needsOnboarding: boolean;
  authError: string | null;
  clearAuthError: () => void;
  loginWithUserId: (userId: string, password: string) => Promise<void>;
  bootstrapAdmin: (payload: {
    familyName: string;
    familyCode: string;
    userId: string;
    displayName: string;
    password: string;
  }) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [family, setFamily] = useState<Family | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadProfileAndFamily = useCallback(async (user: User | null) => {
    if (!user) {
      setProfile(null);
      setFamily(null);
      setNeedsOnboarding(false);
      setLoading(false);
      return;
    }

    try {
      const userProfile = await fetchUserProfile(user.uid);
      if (!userProfile) {
        setProfile(null);
        setFamily(null);
        setNeedsOnboarding(true);
        setLoading(false);
        return;
      }

      if (userProfile.status !== 'AKTIF') {
        await signOut(auth);
        setProfile(null);
        setFamily(null);
        setNeedsOnboarding(false);
        setAuthError('Akaun anda tidak aktif. Sila hubungi pentadbir keluarga anda.');
        setLoading(false);
        return;
      }

      const fam = await fetchFamily(userProfile.familyId);
      setProfile(userProfile);
      setFamily(fam);
      setNeedsOnboarding(false);
    } catch (err) {
      console.error('Ralat memuatkan profil pengguna:', err);
      setAuthError('Gagal memuatkan profil pengguna daripada pangkalan data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setLoading(true);
      loadProfileAndFamily(user);
    });
    return () => unsub();
  }, [loadProfileAndFamily]);

  const loginWithUserId = async (userId: string, password: string) => {
    setAuthError(null);
    const { customToken } = await callLoginWithUserId(userId, password);
    await signInWithCustomToken(auth, customToken);
  };

  const bootstrapAdmin = async (payload: {
    familyName: string;
    familyCode: string;
    userId: string;
    displayName: string;
    password: string;
  }) => {
    setAuthError(null);
    const { customToken } = await callBootstrapSuperAdmin(payload);
    await signInWithCustomToken(auth, customToken);
  };

  const loginWithGoogle = async () => {
    setAuthError(null);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await signInWithPopup(auth, provider);
  };

  const logout = async () => {
    await signOut(auth);
    setProfile(null);
    setFamily(null);
    setNeedsOnboarding(false);
  };

  const refreshProfile = async () => {
    if (firebaseUser) {
      setLoading(true);
      await loadProfileAndFamily(firebaseUser);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        family,
        loading,
        needsOnboarding,
        authError,
        clearAuthError: () => setAuthError(null),
        loginWithUserId,
        bootstrapAdmin,
        loginWithGoogle,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth mesti digunakan di dalam AuthProvider.');
  }
  return ctx;
}
