import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { customerApiFetch } from '../api/client.js';

export interface CustomerOrderSummary {
  customerOrderRef: string;
  orderRef: string;
  totalPaise: number;
  itemCount: number;
  status: string;
  statusLabel: string;
  createdAt: string;
}

export const OrdersPage: React.FC = () => {
  const [orders, setOrders] = useState<CustomerOrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadOrders() {
      setLoading(true);
      setError(null);
      try {
        const res = await customerApiFetch<{ orders: CustomerOrderSummary[] }>('/api/customer/orders');
        setOrders(res.orders || []);
      } catch (err: any) {
        setError(err?.message || 'Failed to load order history');
      } finally {
        setLoading(false);
      }
    }
    loadOrders();
  }, []);

  const formatPrice = (paise: number) => `₹${(paise / 100).toFixed(2)}`;
  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString();
    } catch {
      return iso;
    }
  };

  const getStatusBadgeClass = (status: string) => {
    switch (status) {
      case 'DISPATCHED':
      case 'PACKED':
        return 'badge-in-stock';
      case 'CANCELLED':
        return 'badge-unavailable';
      default:
        return 'badge-low-stock';
    }
  };

  return (
    <div style={{ maxWidth: '800px', margin: '0 auto' }}>
      <h1 style={{ fontSize: '1.75rem', fontWeight: 800, marginBottom: '1.5rem' }}>My Order History</h1>

      {error && <div className="alert alert-danger">{error}</div>}

      {loading ? (
        <p style={{ color: 'var(--text-muted)' }}>Loading orders...</p>
      ) : orders.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '3rem' }}>
          <span style={{ fontSize: '3rem', display: 'block', marginBottom: '1rem' }}>📦</span>
          <h3 style={{ marginBottom: '0.5rem' }}>No orders placed yet</h3>
          <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem' }}>
            When you place an order, live fulfillment status will appear here.
          </p>
          <Link to="/" className="btn btn-primary">
            Start Shopping
          </Link>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {orders.map((order) => (
            <Link
              key={order.customerOrderRef}
              to={`/orders/${order.customerOrderRef}`}
              className="card"
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', textDecoration: 'none', transition: 'border-color 0.15s ease' }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.35rem' }}>
                  <span style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--primary)' }}>
                    #{order.customerOrderRef}
                  </span>
                  <span className={`badge ${getStatusBadgeClass(order.status)}`}>
                    {order.statusLabel || order.status}
                  </span>
                </div>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                  Placed on {formatDate(order.createdAt)} • {order.itemCount} items
                </p>
              </div>

              <div style={{ textAlign: 'right' }}>
                <span style={{ fontWeight: 700, fontSize: '1.1rem', display: 'block' }}>
                  {formatPrice(order.totalPaise)}
                </span>
                <span style={{ fontSize: '0.8rem', color: 'var(--primary)', fontWeight: 500 }}>
                  Track order →
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
};
