import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { CustomerProfileDto } from '@dark-storage/shared';
import { customerApiFetch } from '../api/client.js';
import { useAuthStore } from '../stores/authStore.js';
import { GoogleSignInButton } from '../components/GoogleSignInButton.js';

export const LoginPage: React.FC = () => {
  const [email, setEmail] = useState('demo@example.com');
  const [password, setPassword] = useState('Password#123');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setSession = useAuthStore((s) => s.setSession);
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as any)?.from?.pathname || '/';

  const handleLocalLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const cleanEmail = email.trim();
      const normalizedEmail = cleanEmail.includes('@') ? cleanEmail : `${cleanEmail}@example.com`;
      const res = await customerApiFetch<{ customer: CustomerProfileDto; sessionToken?: string; token?: string }>(
        '/api/customer/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ email: normalizedEmail, password })
        }
      );
      const token = res.token || res.sessionToken;
      if (!token) throw new Error('No session token received');
      setSession(res.customer, token);
      navigate(from, { replace: true });
    } catch (err: any) {
      setError(err?.message || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSuccess = async (idToken: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await customerApiFetch<{ customer: CustomerProfileDto; sessionToken?: string; token?: string }>(
        '/api/customer/auth/google',
        {
          method: 'POST',
          body: JSON.stringify({ credential: idToken })
        }
      );
      const token = res.token || res.sessionToken;
      if (!token) throw new Error('No session token received');
      setSession(res.customer, token);
      navigate(from, { replace: true });
    } catch (err: any) {
      setError(err?.message || 'Google sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ maxWidth: '440px', margin: '2rem auto' }}>
      <div className="card" style={{ padding: '2rem' }}>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '0.5rem', textAlign: 'center' }}>
          Customer Sign In
        </h1>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', textAlign: 'center', marginBottom: '1.25rem' }}>
          Sign in to place orders, track live deliveries and manage addresses.
        </p>

        <div style={{ padding: '10px 14px', backgroundColor: '#f0fdf4', border: '1px solid #86efac', borderRadius: '6px', marginBottom: '1.25rem', fontSize: '12px', color: '#166534', textAlign: 'center' }}>
          <strong>💡 Demo Customer Login:</strong> <code>demo@example.com</code> / <code>Password#123</code> (or use 1-Click button below)
        </div>

        {error && <div className="alert alert-danger">{error}</div>}

        <form onSubmit={handleLocalLogin}>
          <div className="form-group">
            <label className="form-label">Email Address</label>
            <input
              type="email"
              className="form-input"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </div>

          <div className="form-group">
            <label className="form-label">Password</label>
            <input
              type="password"
              className="form-input"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={loading}
            style={{ width: '100%', marginBottom: '0.75rem' }}
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            disabled={loading}
            style={{
              width: '100%',
              marginBottom: '1.25rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              fontWeight: 600,
              background: '#f1f5f9'
            }}
            onClick={async () => {
              setEmail('demo@example.com');
              setPassword('Password#123');
              setLoading(true);
              setError(null);
              try {
                const res = await customerApiFetch<{ customer: CustomerProfileDto; sessionToken?: string; token?: string }>(
                  '/api/customer/auth/login',
                  {
                    method: 'POST',
                    body: JSON.stringify({ email: 'demo@example.com', password: 'Password#123' })
                  }
                );
                const token = res.token || res.sessionToken;
                if (!token) throw new Error('No session token received');
                setSession(res.customer, token);
                navigate(from, { replace: true });
              } catch (err: any) {
                setError(err?.message || 'Demo login failed');
              } finally {
                setLoading(false);
              }
            }}
          >
            ⚡ 1-Click Demo Customer Sign In
          </button>
        </form>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', margin: '1.25rem 0' }}>
          <div style={{ flex: 1, height: '1px', background: 'var(--border)' }} />
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>or</span>
          <div style={{ flex: 1, height: '1px', background: 'var(--border)' }} />
        </div>

        <GoogleSignInButton
          onSuccess={handleGoogleSuccess}
          onError={(err) => setError(err.message)}
        />

        <div style={{ textAlign: 'center', marginTop: '1.5rem', fontSize: '0.875rem', color: 'var(--text-muted)' }}>
          Don't have an account?{' '}
          <Link to="/register" style={{ color: 'var(--primary)', fontWeight: 600 }}>
            Create one here
          </Link>
        </div>
      </div>
    </div>
  );
};
