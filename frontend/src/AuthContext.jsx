import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { getMe, staffLogin, staffLogout, consumeMagicLink } from './api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [staffUser, setStaffUser] = useState(null);
  const [staffLoading, setStaffLoading] = useState(true);
  const [clientUser, setClientUser] = useState(null);
  const [clientToken, setClientToken] = useState(null);

  const loadStaffSession = useCallback(async () => {
    try {
      const { data } = await getMe();
      setStaffUser(data);
    } catch {
      setStaffUser(null);
    } finally {
      setStaffLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStaffSession();
  }, [loadStaffSession]);

  const loginStaff = async (email, password) => {
    await staffLogin(email, password);
    await loadStaffSession();
  };

  const logoutStaff = async () => {
    await staffLogout();
    setStaffUser(null);
  };

  const loginWithMagicLink = async (token) => {
    const { data } = await consumeMagicLink(token);
    setClientUser(data);
    setClientToken(token);
    return data;
  };

  const logoutClient = () => {
    setClientUser(null);
    setClientToken(null);
  };

  const value = {
    staffUser,
    staffLoading,
    clientUser,
    clientToken,
    loginStaff,
    logoutStaff,
    loginWithMagicLink,
    logoutClient,
    refreshStaff: loadStaffSession,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}