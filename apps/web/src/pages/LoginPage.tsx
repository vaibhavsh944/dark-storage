import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch, ApiError } from '../api/client.js';
import { useAuthStore } from '../stores/authStore.js';
import { AuthResponse } from '@dark-storage/shared';
import { getRoleWorkspace } from '../components/RequirePerm.js';

export const LoginPage: React.FC = () => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const { login } = useAuthStore();
  const navigate = useNavigate();
  const isDemo = import.meta.env.VITE_DEMO_MODE === 'true' || import.meta.env.DEV;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUsername = username.trim();
    const cleanPassword = password.trim();
    if (!cleanUsername || !cleanPassword) {
      setError('Username and password are required');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const resp = await apiFetch<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: cleanUsername, password: cleanPassword })
      });
      login(resp.token, resp.user);
      navigate(getRoleWorkspace(resp.user.role));
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'UNAUTHENTICATED') {
          setError('Wrong username or password');
        } else {
          setError(err.message);
        }
      } else {
        setError('Login failed. Please check connection.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleQuickLogin = async (user: string) => {
    setLoading(true);
    setError(null);

    try {
      const resp = await apiFetch<AuthResponse>('/api/auth/dev-switch', {
        method: 'POST',
        body: JSON.stringify({ username: user })
      });
      login(resp.token, resp.user);
      navigate(getRoleWorkspace(resp.user.role));
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Quick login failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', minHeight: '100vh', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div className="card" style={{ width: '100%', maxWidth: '420px', padding: '36px 32px' }}>
        <div style={{ textAlign: 'center', marginBottom: '24px' }}>
          <div style={{ display: 'inline-flex', marginBottom: '12px' }}>
            <span className="header-brand-icon" style={{ width: '48px', height: '48px', fontSize: '20px', borderRadius: '16px' }}>DS</span>
          </div>
          <h2 style={{ fontSize: '1.45rem', fontWeight: 800 }}>Dark Storage WMS</h2>
          <p className="m3-subtitle" style={{ fontSize: '0.88rem' }}>Warehouse Operations & Inventory Control</p>
        </div>

        {/* 4 Quick Role Login Buttons (Demo Mode Only) */}
        {isDemo && (
          <>
            <div style={{ marginBottom: '20px' }}>
              <p style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', textAlign: 'center', marginBottom: '10px', fontWeight: 700 }}>
                Quick 1-Click Role Login
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '9px 12px', fontSize: '13px', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                  onClick={() => handleQuickLogin('manager1')}
                  disabled={loading}
                  data-testid="role-login-manager"
                >
                  <span>👔</span> Manager
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '9px 12px', fontSize: '13px', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                  onClick={() => handleQuickLogin('operator1')}
                  disabled={loading}
                  data-testid="role-login-operator"
                >
                  <span>⚙️</span> Operator
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '9px 12px', fontSize: '13px', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                  onClick={() => handleQuickLogin('picker1')}
                  disabled={loading}
                  data-testid="role-login-picker"
                >
                  <span>📦</span> Picker
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '9px 12px', fontSize: '13px', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                  onClick={() => handleQuickLogin('staff1')}
                  disabled={loading}
                  data-testid="role-login-staff"
                >
                  <span>📋</span> Staff
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', margin: '16px 0 20px' }}>
              <div style={{ flex: 1, height: '1px', backgroundColor: 'var(--border-color)' }} />
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>or sign in manually</span>
              <div style={{ flex: 1, height: '1px', backgroundColor: 'var(--border-color)' }} />
            </div>
          </>
        )}

        {error && (
          <div
            data-testid="login-error"
            className="banner banner-error"
            style={{ marginBottom: '18px', textAlign: 'center', padding: '10px 14px' }}
          >
            {error}
          </div>
        )}
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label" htmlFor="username">Username</label>
            <input
              id="username"
              data-testid="login-username"
              type="text"
              className="input-field"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={loading}
              autoFocus
            />
          </div>
          <div className="form-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="form-label" htmlFor="password">Password</label>
              <button
                type="button"
                style={{ background: 'none', border: 'none', color: 'var(--text-muted, #71717a)', fontSize: '11px', cursor: 'pointer', padding: 0 }}
                onClick={() => setShowPassword(!showPassword)}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            <input
              id="password"
              data-testid="login-password"
              type={showPassword ? 'text' : 'password'}
              className="input-field"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={loading}
            />
          </div>
          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: '100%', marginTop: '14px', height: '44px' }}
            disabled={loading}
            data-testid="login-submit"
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <div style={{ marginTop: '20px', padding: '12px', background: 'rgba(255, 255, 255, 0.05)', borderRadius: '8px', border: '1px solid var(--border-color)', fontSize: '12px' }}>
          <div style={{ fontWeight: 600, marginBottom: '4px', color: 'var(--text-primary)' }}>🔑 Default Credentials</div>
          <div style={{ color: 'var(--text-secondary)' }}>Users: <code>manager1</code>, <code>operator1</code>, <code>picker1</code>, <code>staff1</code></div>
          <div style={{ color: 'var(--text-secondary)' }}>Password: <code>Warehouse#2026</code></div>
          <button
            type="button"
            style={{ marginTop: '6px', background: 'none', border: 'none', color: '#3b82f6', cursor: 'pointer', fontSize: '11px', padding: 0, textDecoration: 'underline' }}
            onClick={() => {
              setUsername('manager1');
              setPassword('Warehouse#2026');
            }}
          >
            Fill Manager (manager1)
          </button>
        </div>
      </div>
    </div>
  );
};
