import { create } from 'zustand';
import { CustomerProfileDto } from '@dark-storage/shared';
import { customerApiFetch } from '../api/client.js';

interface AuthState {
  customer: CustomerProfileDto | null;
  sessionToken: string | null;
  isLoading: boolean;
  error: string | null;
  setSession: (customer: CustomerProfileDto, token: string) => void;
  clearSession: () => void;
  initialize: () => Promise<void>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  customer: null,
  sessionToken: localStorage.getItem('customer_session_token'),
  isLoading: true,
  error: null,

  setSession: (customer, token) => {
    localStorage.setItem('customer_session_token', token);
    set({ customer, sessionToken: token, error: null, isLoading: false });
  },

  clearSession: () => {
    localStorage.removeItem('customer_session_token');
    set({ customer: null, sessionToken: null, error: null, isLoading: false });
  },

  initialize: async () => {
    const token = localStorage.getItem('customer_session_token');
    if (!token) {
      set({ customer: null, sessionToken: null, isLoading: false });
      return;
    }

    try {
      const res = await customerApiFetch<{ customer: CustomerProfileDto }>('/api/customer/auth/me');
      set({ customer: res.customer, sessionToken: token, isLoading: false });
    } catch {
      localStorage.removeItem('customer_session_token');
      set({ customer: null, sessionToken: null, isLoading: false });
    }
  },

  logout: async () => {
    try {
      await customerApiFetch('/api/customer/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on logout
    } finally {
      get().clearSession();
    }
  }
}));
