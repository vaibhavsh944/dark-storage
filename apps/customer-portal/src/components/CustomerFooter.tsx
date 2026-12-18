import React from 'react';

export const CustomerFooter: React.FC = () => {
  return (
    <footer className="portal-footer">
      <p>© {new Date().getFullYear()} DarkStore Online. All rights reserved.</p>
      <p style={{ marginTop: '0.25rem', fontSize: '0.8rem', color: '#94a3b8' }}>
        Authoritative WMS stock reservation & real-time dark store fulfillment.
      </p>
    </footer>
  );
};
