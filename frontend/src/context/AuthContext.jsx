import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { apiRequest, getStoredToken, setStoredToken } from '../services/api.js';
import { requestFcmToken, listenFcmForeground } from '../services/firebase.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [busPass, setBusPass] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [toastAlert, setToastAlert] = useState(null);

  const refreshSession = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setProfile(null);
      setBusPass(null);
      setLoading(false);
      return;
    }

    try {
      const data = await apiRequest('/auth/me');
      setUser(data.user);
      setProfile(data.profile || null);
      setBusPass(data.busPass || null);
    } catch {
      setStoredToken(null);
      setUser(null);
      setProfile(null);
      setBusPass(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Register FCM token & foreground message listener when authenticated
  useEffect(() => {
    if (!user) return undefined;
    let unsubscribe = () => {};

    (async () => {
      const fcmToken = await requestFcmToken();
      if (fcmToken) {
        apiRequest('/auth/preferences', {
          method: 'PATCH',
          body: { fcmToken },
        }).catch(() => {});
      }
      unsubscribe = await listenFcmForeground((payload) => {
        setToastAlert({
          title: payload?.notification?.title || 'CampusRide Alert',
          message: payload?.notification?.body || '',
        });
      });
    })();

    return () => unsubscribe();
  }, [user]);

  const login = async (email, password, expectedRole = undefined) => {
    const data = await apiRequest('/auth/login', {
      method: 'POST',
      body: { email, password, ...(expectedRole ? { expectedRole } : {}) },
    });
    setStoredToken(data.token);
    setUser(data.user);
    setProfile(data.profile || null);
    setBusPass(data.busPass || null);
    return data;
  };

  const requestDriverAccess = async (formData) => {
    return apiRequest('/auth/driver-request', {
      method: 'POST',
      body: formData,
    });
  };

  const registerStudent = async (formData) => {
    const data = await apiRequest('/auth/register', {
      method: 'POST',
      body: formData,
    });
    setStoredToken(data.token);
    setUser(data.user);
    setProfile(data.profile || null);
    setBusPass(data.busPass || null);
    return data;
  };

  const logout = () => {
    setStoredToken(null);
    setUser(null);
    setProfile(null);
    setBusPass(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        busPass,
        loading,
        isOnline,
        toastAlert,
        setToastAlert,
        login,
        registerStudent,
        requestDriverAccess,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
