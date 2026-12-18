import React, { useState, useEffect } from 'react';
import { CustomerAddressDto } from '@dark-storage/shared';
import { useAuthStore } from '../stores/authStore.js';
import { customerApiFetch } from '../api/client.js';

export const ProfilePage: React.FC = () => {
  const { customer } = useAuthStore();
  const [addresses, setAddresses] = useState<CustomerAddressDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // New address form state
  const [showAddForm, setShowAddForm] = useState(false);
  const [label, setLabel] = useState('Home');
  const [recipientName, setRecipientName] = useState(customer?.display_name || '');
  const [phone, setPhone] = useState(customer?.phone || '');
  const [addressLine1, setAddressLine1] = useState('');
  const [addressLine2, setAddressLine2] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [deliveryInstructions, setDeliveryInstructions] = useState('');

  const loadAddresses = async () => {
    setLoading(true);
    try {
      const res = await customerApiFetch<{ addresses: CustomerAddressDto[] }>('/api/customer/addresses');
      setAddresses(res.addresses || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load addresses');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAddresses();
  }, []);

  const handleCreateAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await customerApiFetch('/api/customer/addresses', {
        method: 'POST',
        body: JSON.stringify({
          label,
          recipient_name: recipientName,
          phone,
          address_line1: addressLine1,
          address_line2: addressLine2.trim() || undefined,
          city,
          state: stateName,
          postal_code: postalCode,
          is_default: isDefault,
          delivery_instructions: deliveryInstructions.trim() || undefined
        })
      });
      setSuccess('Address added successfully!');
      setShowAddForm(false);
      // Reset form
      setAddressLine1('');
      setAddressLine2('');
      setCity('');
      setStateName('');
      setPostalCode('');
      setDeliveryInstructions('');
      loadAddresses();
    } catch (err: any) {
      setError(err?.message || 'Failed to save address');
    }
  };

  const handleDeleteAddress = async (id: number) => {
    if (!confirm('Are you sure you want to remove this address?')) return;
    try {
      await customerApiFetch(`/api/customer/addresses/${id}`, { method: 'DELETE' });
      loadAddresses();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete address');
    }
  };

  return (
    <div style={{ maxWidth: '800px', margin: '0 auto' }}>
      <h1 style={{ fontSize: '1.75rem', fontWeight: 800, marginBottom: '1.5rem' }}>My Account & Addresses</h1>

      {error && <div className="alert alert-danger">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      <div className="card" style={{ marginBottom: '2rem' }}>
        <h2 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '1rem' }}>Personal Profile</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
          <div>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block' }}>Display Name</span>
            <span style={{ fontWeight: 600 }}>{customer?.display_name || 'Not provided'}</span>
          </div>
          <div>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block' }}>Email Address</span>
            <span style={{ fontWeight: 600 }}>{customer?.email}</span>
          </div>
          <div>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block' }}>Phone</span>
            <span style={{ fontWeight: 600 }}>{customer?.phone || 'Not provided'}</span>
          </div>
          <div>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block' }}>Account Status</span>
            <span className="badge badge-in-stock">{customer?.status || 'ACTIVE'}</span>
          </div>
        </div>
      </div>

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 700 }}>Saved Delivery Addresses</h2>
          <button
            onClick={() => setShowAddForm(!showAddForm)}
            className="btn btn-primary"
            style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }}
          >
            {showAddForm ? 'Cancel' : '+ Add New Address'}
          </button>
        </div>

        {showAddForm && (
          <form onSubmit={handleCreateAddress} style={{ background: '#f8fafc', padding: '1.5rem', borderRadius: 'var(--radius)', marginBottom: '1.5rem' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: '1rem' }}>New Delivery Address</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
              <div className="form-group">
                <label className="form-label">Address Label</label>
                <input type="text" className="form-input" required value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Home, Work, etc." />
              </div>
              <div className="form-group">
                <label className="form-label">Recipient Name</label>
                <input type="text" className="form-input" required value={recipientName} onChange={(e) => setRecipientName(e.target.value)} />
              </div>
              <div className="form-group">
                <label className="form-label">Phone Number</label>
                <input type="tel" className="form-input" required value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Address Line 1</label>
              <input type="text" className="form-input" required value={addressLine1} onChange={(e) => setAddressLine1(e.target.value)} placeholder="Flat / House No., Building Name, Street" />
            </div>

            <div className="form-group">
              <label className="form-label">Address Line 2 (Optional)</label>
              <input type="text" className="form-input" value={addressLine2} onChange={(e) => setAddressLine2(e.target.value)} placeholder="Landmark, Area" />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '1rem' }}>
              <div className="form-group">
                <label className="form-label">City</label>
                <input type="text" className="form-input" required value={city} onChange={(e) => setCity(e.target.value)} />
              </div>
              <div className="form-group">
                <label className="form-label">State</label>
                <input type="text" className="form-input" required value={stateName} onChange={(e) => setStateName(e.target.value)} />
              </div>
              <div className="form-group">
                <label className="form-label">PIN / Postal Code</label>
                <input type="text" className="form-input" required value={postalCode} onChange={(e) => setPostalCode(e.target.value)} />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Delivery Instructions (Optional)</label>
              <input type="text" className="form-input" value={deliveryInstructions} onChange={(e) => setDeliveryInstructions(e.target.value)} placeholder="Leave at door, ring doorbell twice, etc." />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1.25rem' }}>
              <input type="checkbox" id="defaultAddr" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
              <label htmlFor="defaultAddr" style={{ fontSize: '0.875rem' }}>Set as default delivery address</label>
            </div>

            <button type="submit" className="btn btn-primary">Save Address</button>
          </form>
        )}

        {loading ? (
          <p style={{ color: 'var(--text-muted)' }}>Loading addresses...</p>
        ) : addresses.length === 0 ? (
          <p style={{ color: 'var(--text-muted)' }}>No saved addresses. Please add an address to checkout quickly.</p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '1rem' }}>
            {addresses.map((addr) => (
              <div key={addr.id} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: '1rem', background: '#ffffff', position: 'relative' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.95rem' }}>{addr.label}</span>
                  {Boolean(addr.is_default) && <span className="badge badge-in-stock">Default</span>}
                </div>
                <p style={{ fontSize: '0.85rem', fontWeight: 600 }}>{addr.recipient_name} ({addr.phone})</p>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                  {addr.address_line1}
                  {addr.address_line2 && `, ${addr.address_line2}`}
                </p>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                  {addr.city}, {addr.state} - {addr.postal_code}
                </p>
                {addr.delivery_instructions && (
                  <p style={{ fontSize: '0.75rem', fontStyle: 'italic', marginTop: '0.5rem', color: '#64748b' }}>
                    Note: {addr.delivery_instructions}
                  </p>
                )}
                <div style={{ marginTop: '0.75rem', textAlign: 'right' }}>
                  <button onClick={() => handleDeleteAddress(addr.id)} className="btn btn-outline" style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem', color: 'var(--danger)' }}>
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
