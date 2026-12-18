import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CustomerAddressDto } from '@dark-storage/shared';
import { useCartStore } from '../stores/cartStore.js';
import { useAuthStore } from '../stores/authStore.js';
import { customerApiFetch } from '../api/client.js';

export const CartPage: React.FC = () => {
  const { items, updateQty, removeItem, clearCart, getTotalPricePaise } = useCartStore();
  const { customer } = useAuthStore();
  const navigate = useNavigate();

  const [addresses, setAddresses] = useState<CustomerAddressDto[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>('');
  const [deliveryInstructions, setDeliveryInstructions] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (customer) {
      customerApiFetch<{ addresses: CustomerAddressDto[] }>('/api/customer/addresses')
        .then((res) => {
          const list = res.addresses || [];
          setAddresses(list);
          const def = list.find((a) => a.is_default) || list[0];
          if (def) setSelectedAddressId(String(def.id));
        })
        .catch(() => {});
    }
  }, [customer]);

  const formatPrice = (paise: number) => `₹${(paise / 100).toFixed(2)}`;

  const handleCheckout = async () => {
    if (!customer) {
      navigate('/login', { state: { from: { pathname: '/cart' } } });
      return;
    }

    if (!selectedAddressId) {
      setError('Please select or add a delivery address to complete checkout.');
      return;
    }

    if (items.length === 0) {
      setError('Your cart is empty.');
      return;
    }

    setLoading(true);
    setError(null);

    const idempotencyKey = `cust-chk-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

    try {
      const payload = {
        addressId: Number(selectedAddressId),
        items: items.map((i) => ({ sku: i.sku, qty: i.qty })),
        deliveryInstructions: deliveryInstructions.trim() || undefined
      };

      const res = await customerApiFetch<{ orderRef: string; customerOrderRef: string }>(
        '/api/customer/orders',
        {
          method: 'POST',
          body: JSON.stringify(payload),
          idempotencyKey
        }
      );

      clearCart();
      navigate(`/orders/${res.customerOrderRef || res.orderRef}`);
    } catch (err: any) {
      setError(err?.message || 'Checkout failed. Stock availability or prices may have changed.');
    } finally {
      setLoading(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '3.5rem 1.5rem', maxWidth: '600px', margin: '2rem auto' }}>
        <span style={{ fontSize: '3.5rem', display: 'block', marginBottom: '1rem' }}>🛒</span>
        <h2 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '0.5rem' }}>Your shopping cart is empty</h2>
        <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem' }}>
          Explore our wide selection of fresh items and essentials delivered straight to your door.
        </p>
        <Link to="/" className="btn btn-primary">
          Start Shopping
        </Link>
      </div>
    );
  }

  const subtotalPaise = getTotalPricePaise();
  const deliveryFeePaise = 0; // Free delivery
  const totalPaise = subtotalPaise + deliveryFeePaise;

  return (
    <div style={{ maxWidth: '1000px', margin: '0 auto' }}>
      <h1 style={{ fontSize: '1.75rem', fontWeight: 800, marginBottom: '1.5rem' }}>Shopping Cart & Checkout</h1>

      {error && <div className="alert alert-danger">{error}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '2rem', alignItems: 'start' }}>
        {/* Cart items list */}
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.75rem' }}>
            <h2 style={{ fontSize: '1.15rem', fontWeight: 700 }}>Items ({items.length})</h2>
            <button onClick={clearCart} className="btn btn-outline" style={{ padding: '0.2rem 0.5rem', fontSize: '0.8rem' }}>
              Clear Cart
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {items.map((item) => (
              <div key={item.sku} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', paddingBottom: '1rem', borderBottom: '1px solid #f1f5f9' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <div style={{ width: '50px', height: '50px', background: '#f8fafc', borderRadius: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {item.imageUrl ? <img src={item.imageUrl} alt={item.name} style={{ maxWidth: '100%', maxHeight: '100%' }} /> : '📦'}
                  </div>
                  <div>
                    <h4 style={{ fontSize: '0.95rem', fontWeight: 600 }}>{item.name}</h4>
                    <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                      {formatPrice(item.retailPricePaise)} each
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', border: '1px solid var(--border)', borderRadius: '4px' }}>
                    <button
                      onClick={() => updateQty(item.sku, item.qty - 1)}
                      style={{ padding: '0.2rem 0.6rem', fontWeight: 600 }}
                    >
                      -
                    </button>
                    <span style={{ minWidth: '24px', textAlign: 'center', fontSize: '0.85rem', fontWeight: 600 }}>
                      {item.qty}
                    </span>
                    <button
                      onClick={() => updateQty(item.sku, item.qty + 1)}
                      style={{ padding: '0.2rem 0.6rem', fontWeight: 600 }}
                    >
                      +
                    </button>
                  </div>

                  <span style={{ fontWeight: 700, minWidth: '70px', textAlign: 'right' }}>
                    {formatPrice(item.retailPricePaise * item.qty)}
                  </span>

                  <button
                    onClick={() => removeItem(item.sku)}
                    style={{ color: '#94a3b8', fontSize: '1.1rem', padding: '0.2rem' }}
                    title="Remove item"
                  >
                    ×
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Checkout panel */}
        <div className="card">
          <h2 style={{ fontSize: '1.15rem', fontWeight: 700, marginBottom: '1rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.75rem' }}>
            Delivery & Payment
          </h2>

          {!customer ? (
            <div style={{ padding: '1rem', background: '#f8fafc', borderRadius: 'var(--radius)', marginBottom: '1.25rem' }}>
              <p style={{ fontSize: '0.875rem', marginBottom: '0.75rem' }}>
                Please sign in to choose delivery address and place order.
              </p>
              <Link to="/login" state={{ from: { pathname: '/cart' } }} className="btn btn-primary" style={{ width: '100%' }}>
                Sign In to Checkout
              </Link>
            </div>
          ) : (
            <div style={{ marginBottom: '1.25rem' }}>
              <label className="form-label">Select Delivery Address</label>
              {addresses.length === 0 ? (
                <div style={{ marginBottom: '1rem' }}>
                  <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                    No delivery addresses found.
                  </p>
                  <Link to="/profile" className="btn btn-outline" style={{ fontSize: '0.85rem', width: '100%' }}>
                    + Add New Address in Profile
                  </Link>
                </div>
              ) : (
                <div className="form-group">
                  <select
                    className="form-select"
                    value={selectedAddressId}
                    onChange={(e) => setSelectedAddressId(e.target.value)}
                  >
                    {addresses.map((a) => (
                      <option key={a.id} value={String(a.id)}>
                        {a.label}: {a.recipient_name}, {a.address_line1}, {a.city} ({a.postal_code})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="form-group">
                <label className="form-label">Delivery Instructions (Optional)</label>
                <textarea
                  className="form-textarea"
                  rows={2}
                  value={deliveryInstructions}
                  onChange={(e) => setDeliveryInstructions(e.target.value)}
                  placeholder="Drop with security guard, do not ring bell, etc."
                />
              </div>
            </div>
          )}

          <div style={{ borderTop: '1px solid var(--border)', paddingTop: '1rem', marginBottom: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', fontSize: '0.9rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>Items Subtotal</span>
              <span>{formatPrice(subtotalPaise)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.75rem', fontSize: '0.9rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>Delivery Fee</span>
              <span style={{ color: 'var(--success)', fontWeight: 600 }}>FREE</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1.15rem', fontWeight: 800, borderTop: '1px dashed var(--border)', paddingTop: '0.75rem' }}>
              <span>Order Total</span>
              <span style={{ color: 'var(--primary)' }}>{formatPrice(totalPaise)}</span>
            </div>
          </div>

          <button
            onClick={handleCheckout}
            disabled={loading || !customer || addresses.length === 0}
            className="btn btn-primary"
            style={{ width: '100%', padding: '0.75rem', fontSize: '1rem' }}
          >
            {loading ? 'Processing Order...' : 'Place Order'}
          </button>

          <p style={{ textAlign: 'center', fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.75rem' }}>
            Authoritative dark-store inventory reservation at confirmation.
          </p>
        </div>
      </div>
    </div>
  );
};
