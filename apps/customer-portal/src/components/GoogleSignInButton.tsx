import React, { useEffect, useRef } from 'react';

interface Props {
  onSuccess: (credential: string) => void;
  onError?: (err: Error) => void;
}

declare global {
  interface Window {
    google?: any;
  }
}

export const GoogleSignInButton: React.FC<Props> = ({ onSuccess, onError }) => {
  const buttonRef = useRef<HTMLDivElement>(null);
  const rawClientId = (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID || '';
  const isConfigured = Boolean(
    rawClientId &&
    rawClientId !== 'dummy-google-client-id' &&
    !rawClientId.includes('your-google-oauth-client-id')
  );

  useEffect(() => {
    if (isConfigured && window.google?.accounts?.id && buttonRef.current) {
      try {
        window.google.accounts.id.initialize({
          client_id: rawClientId,
          callback: (response: any) => {
            if (response.credential) {
              onSuccess(response.credential);
            } else if (onError) {
              onError(new Error('No credential returned from Google'));
            }
          }
        });

        window.google.accounts.id.renderButton(buttonRef.current, {
          theme: 'outline',
          size: 'large',
          width: '100%',
          text: 'signin_with'
        });
      } catch (err: any) {
        if (onError) onError(err);
      }
    }
  }, [isConfigured, rawClientId, onSuccess, onError]);

  if (!isConfigured) {
    return (
      <div
        style={{
          padding: '10px 14px',
          background: '#f8fafc',
          border: '1px dashed #cbd5e1',
          borderRadius: '8px',
          fontSize: '0.8rem',
          color: '#64748b',
          textAlign: 'center',
          lineHeight: 1.4
        }}
      >
        <span style={{ fontWeight: 600, display: 'block', marginBottom: '2px', color: '#475569' }}>
          🔒 Google OAuth (Unconfigured)
        </span>
        To enable Google Sign-In, set <code>VITE_GOOGLE_CLIENT_ID</code> in <code>.env</code>.
        Use email/password or the 1-click Demo Customer button below!
      </div>
    );
  }

  return (
    <div style={{ width: '100%' }}>
      <div ref={buttonRef} style={{ width: '100%', minHeight: '40px' }} />
    </div>
  );
};
