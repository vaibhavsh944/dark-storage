import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { customerApiFetch } from '../api/client.js';

export interface OrderDetailDto {
  customerOrderRef: string;
  orderRef: string;
  status: string;
  statusLabel: string;
  createdAt: string;
  items: Array<{
    sku: string;
    name: string;
    qty: number;
    unitPricePaise: number;
    lineTotalPaise: number;
  }>;
  totalPaise: number;
  deliveryAddress: {
    recipientName: string;
    phone: string;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    postalCode: string;
    deliveryInstructions?: string;
  };
  timeline: Array<{
    step: string;
    label: string;
    completed: boolean;
    current: boolean;
    timestamp?: string;
  }>;
  canCancel: boolean;
}

export const OrderDetailPage: React.FC = () => {
  const { ref } = useParams<{ ref: string }>();
  const [order, setOrder] = useState<OrderDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const loadOrder = async () => {
    if (!ref) return;
    try {
      const res = await customerApiFetch<{ order: OrderDetailDto }>(`/api/customer/orders/${ref}`);
      setOrder(res.order);
    } catch (err: any) {
      setError(err?.message || 'Failed to load order details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrder();
    const interval = setInterval(loadOrder, 5000); // Polling for order progress updates
    return () => clearInterval(interval);
  }, [ref]);

  const handleCancel = async () => {
    if (!confirm('Are you sure you want to cancel this order?')) return;
    setCancelling(true);
    setActionMsg(null);
    try {
      await customerApiFetch(`/api/customer/orders/${ref}/cancel`, { method: 'POST' });
      setActionMsg('Order has been cancelled successfully.');
      loadOrder();
    } catch (err: any) {
      setError(err?.message || 'Failed to cancel order.');
    } finally {
      setCancelling(false);
    }
  };

  const formatPrice = (paise: number) => `₹${(paise / 100).toFixed(2)}`;

  if (loading) {
    return <div style={{ textAlign: 'center', padding: '3rem' }}>Loading order tracking...</div>;
  }

  if (error || !order) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '3rem' }}>
        <h2>Order Not Found</h2>
        <p style={{ color: 'var(--text-muted)', margin: '1rem 0' }}>{error}</p>
        <Link to="/orders" className="btn btn-primary">Back to Orders</Link>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '850px', margin: '0 auto' }}>
      <div style={{ marginBottom: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Link to="/orders" style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
          ← Back to all orders
        </Link>
        <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
          Order #{order.customerOrderRef}
        </span>
      </div>

      {actionMsg && <div className="alert alert-success">{actionMsg}</div>}
      {error && <div className="alert alert-danger">{error}</div>}

      <div className="card" style={{ marginBottom: '2rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', borderBottom: '1px solid var(--border)', paddingBottom: '1rem' }}>
          <div>
            <h1 style={{ fontSize: '1.5rem', fontWeight: 800 }}>Order Tracking</h1>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              Placed on {new Date(order.createdAt).toLocaleString()}
            </p>
          </div>
          <div>
            <span className="badge badge-in-stock" style={{ fontSize: '0.9rem', padding: '0.35rem 0.85rem' }}>
              {order.statusLabel}
            </span>
          </div>
        </div>

        {/* Fulfillment Timeline */}
        <div style={{ padding: '0.5rem 1rem' }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: '1rem' }}>Live Fulfillment Progress</h3>
          <div className="timeline">
            {order.timeline?.map((step) => (
              <div
                key={step.step}
                className={`timeline-step ${step.completed ? 'completed' : ''} ${step.current ? 'active' : ''}`}
              >
                <div className="timeline-dot" />
                <div className="timeline-title">{step.label}</div>
                {step.timestamp && (
                  <div className="timeline-desc">{new Date(step.timestamp).toLocaleTimeString()}</div>
                )}
              </div>
            ))}
          </div>
        </div>

        {order.canCancel && (
          <div style={{ borderTop: '1px solid var(--border)', paddingTop: '1rem', marginTop: '1rem', display: 'flex', justifyContent: 'flex-end' }}>
            <button
              onClick={handleCancel}
              disabled={cancelling}
              className="btn btn-outline"
              style={{ color: 'var(--danger)', borderColor: '#fca5a5' }}
            >
              {cancelling ? 'Cancelling...' : 'Cancel Order'}
            </button>
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem' }}>
        {/* Order Items */}
        <div className="card">
          <h3 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '1rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' }}>
            Items Ordered
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {order.items.map((item) => (
              <div key={item.sku} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>{item.name}</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Qty: {item.qty} × {formatPrice(item.unitPricePaise)}
                  </div>
                </div>
                <div style={{ fontWeight: 700 }}>{formatPrice(item.lineTotalPaise)}</div>
              </div>
            ))}
          </div>

          <div style={{ borderTop: '1px solid var(--border)', marginTop: '1rem', paddingTop: '0.75rem', display: 'flex', justifyContent: 'space-between', fontWeight: 800 }}>
            <span>Total Paid</span>
            <span style={{ color: 'var(--primary)' }}>{formatPrice(order.totalPaise)}</span>
          </div>
        </div>

        {/* Delivery Address */}
        <div className="card">
          <h3 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '1rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' }}>
            Delivery Details
          </h3>
          <p style={{ fontWeight: 600 }}>{order.deliveryAddress?.recipientName}</p>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            Phone: {order.deliveryAddress?.phone}
          </p>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>
            {order.deliveryAddress?.addressLine1}
            {order.deliveryAddress?.addressLine2 && `, ${order.deliveryAddress.addressLine2}`}
          </p>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            {order.deliveryAddress?.city}, {order.deliveryAddress?.state} - {order.deliveryAddress?.postalCode}
          </p>
          {order.deliveryAddress?.deliveryInstructions && (
            <p style={{ fontSize: '0.8rem', fontStyle: 'italic', marginTop: '0.75rem', background: '#f8fafc', padding: '0.5rem', borderRadius: '4px' }}>
              Instructions: {order.deliveryAddress.deliveryInstructions}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
