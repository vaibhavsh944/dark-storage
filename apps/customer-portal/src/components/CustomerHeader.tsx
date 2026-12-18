import React from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore.js';
import { useCartStore } from '../stores/cartStore.js';

export const CustomerHeader: React.FC = () => {
  const { customer, logout } = useAuthStore();
  const totalCartItems = useCartStore((s) => s.getTotalItems());
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <header className="portal-header">
      <nav className="portal-nav">
        <Link to="/" className="brand-link">
          <span>DarkStore</span>
          <span className="brand-badge">Storefront</span>
        </Link>

        <div className="nav-links">
          <NavLink
            to="/"
            className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}
            end
          >
            Shop
          </NavLink>
          <NavLink
            to="/request-item"
            className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}
          >
            Request Item
          </NavLink>
          {customer && (
            <NavLink
              to="/orders"
              className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}
            >
              My Orders
            </NavLink>
          )}
        </div>

        <div className="nav-actions">
          <Link to="/cart" className="cart-btn" title="View Cart">
            <span>🛒</span>
            <span>Cart</span>
            {totalCartItems > 0 && <span className="cart-badge">{totalCartItems}</span>}
          </Link>

          {customer ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <Link to="/profile" className="btn btn-secondary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem' }}>
                👤 {customer.display_name || customer.email}
              </Link>
              <button
                onClick={handleLogout}
                className="btn btn-outline"
                style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem' }}
              >
                Sign Out
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <Link to="/login" className="btn btn-outline" style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem' }}>
                Sign In
              </Link>
              <Link to="/register" className="btn btn-primary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem' }}>
                Register
              </Link>
            </div>
          )}
        </div>
      </nav>
    </header>
  );
};
