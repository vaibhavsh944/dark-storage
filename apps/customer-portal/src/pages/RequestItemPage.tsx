import React, { useState, useEffect } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore.js';
import { customerApiFetch } from '../api/client.js';

export interface CustomerItemRequestDto {
  requestRef: string;
  sku?: string | null;
  requestedName?: string | null;
  details?: string | null;
  requestedQty: number;
  customerNote?: string | null;
  status: string;
  statusLabel?: string;
  createdAt: string;
}

export const RequestItemPage: React.FC = () => {
  const { customer } = useAuthStore();
  const [searchParams] = useSearchParams();
  const prefillSku = searchParams.get('sku') || '';

  const [mode, setMode] = useState<'EXISTING' | 'SUGGEST'>(prefillSku ? 'EXISTING' : 'EXISTING');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [selectedItem, setSelectedItem] = useState<any | null>(null);

  // Form fields
  const [sku, setSku] = useState(prefillSku);
  const [requestedName, setRequestedName] = useState('');
  const [details, setDetails] = useState('');
  const [requestedQty, setRequestedQty] = useState(1);
  const [customerNote, setCustomerNote] = useState('');

  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [myRequests, setMyRequests] = useState<CustomerItemRequestDto[]>([]);

  // Search requestable items
  useEffect(() => {
    if (!searchQuery.trim() || mode !== 'EXISTING') return;
    const timer = setTimeout(async () => {
      try {
        const res = await customerApiFetch<{ items: any[] }>(
          `/api/storefront/requestable-items?q=${encodeURIComponent(searchQuery)}`
        );
        setSearchResults(res.items || []);
      } catch {
        setSearchResults([]);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery, mode]);

  // Load existing customer requests if authenticated
  const loadMyRequests = async () => {
    if (!customer) return;
    try {
      const res = await customerApiFetch<{ requests: CustomerItemRequestDto[] }>(
        '/api/customer/item-requests'
      );
      setMyRequests(res.requests || []);
    } catch {
      // not yet created or non-fatal
    }
  };

  useEffect(() => {
    loadMyRequests();
  }, [customer]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) {
      setError('Please sign in to submit a restock or item request.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      if (mode === 'EXISTING') {
        const targetSku = selectedItem?.sku || sku;
        if (!targetSku) {
          throw new Error('Please select an item to request.');
        }

        await customerApiFetch('/api/customer/item-requests', {
          method: 'POST',
          body: JSON.stringify({
            sku: targetSku,
            requestedQty: Number(requestedQty),
            customerNote: customerNote.trim() || undefined
          })
        });
      } else {
        if (!requestedName.trim()) {
          throw new Error('Please enter the product name you would like to suggest.');
        }

        await customerApiFetch('/api/customer/item-requests/suggest', {
          method: 'POST',
          body: JSON.stringify({
            name: requestedName.trim(),
            description: details.trim() || undefined,
            requestedQty: Number(requestedQty),
            customerNote: customerNote.trim() || undefined
          })
        });
      }

      setSuccess('Your request has been submitted to warehouse management! We will review demand and update the status.');
      // Reset form
      setSelectedItem(null);
      setSku('');
      setRequestedName('');
      setDetails('');
      setCustomerNote('');
      setRequestedQty(1);
      loadMyRequests();
    } catch (err: any) {
      setError(err?.message || 'Failed to submit request');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: '850px', margin: '0 auto' }}>
      <div style={{ marginBottom: '2rem' }}>
        <h1 style={{ fontSize: '1.75rem', fontWeight: 800, marginBottom: '0.5rem' }}>
          Request an Item or Restock
        </h1>
        <p style={{ color: 'var(--text-muted)' }}>
          Can't find what you need or noticed an item is out of stock? Submit a request so our warehouse team can prioritize replenishment or procurement.
        </p>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      <div className="card" style={{ marginBottom: '2.5rem' }}>
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.5rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.75rem' }}>
          <button
            onClick={() => setMode('EXISTING')}
            className={mode === 'EXISTING' ? 'btn btn-primary' : 'btn btn-outline'}
            style={{ fontSize: '0.9rem' }}
          >
            Request Out-of-Stock Item
          </button>
          <button
            onClick={() => setMode('SUGGEST')}
            className={mode === 'SUGGEST' ? 'btn btn-primary' : 'btn btn-outline'}
            style={{ fontSize: '0.9rem' }}
          >
            Suggest a New Product
          </button>
        </div>

        {!customer ? (
          <div style={{ textAlign: 'center', padding: '1.5rem', background: '#f8fafc', borderRadius: 'var(--radius)' }}>
            <p style={{ marginBottom: '0.75rem' }}>Please sign in to submit item requests.</p>
            <Link to="/login" state={{ from: { pathname: '/request-item' } }} className="btn btn-primary">
              Sign In to Continue
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            {mode === 'EXISTING' ? (
              <div>
                <div className="form-group">
                  <label className="form-label">Search unavailable / out-of-stock items</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Search by product name..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>

                {searchResults.length > 0 && (
                  <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius)', maxHeight: '180px', overflowY: 'auto', marginBottom: '1rem', background: 'white' }}>
                    {searchResults.map((item) => (
                      <div
                        key={item.sku}
                        onClick={() => {
                          setSelectedItem(item);
                          setSku(item.sku);
                          setSearchResults([]);
                        }}
                        style={{ padding: '0.6rem 0.85rem', cursor: 'pointer', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between' }}
                      >
                        <span style={{ fontWeight: 600 }}>{item.name}</span>
                        <span className="badge badge-unavailable">{item.availability_status}</span>
                      </div>
                    ))}
                  </div>
                )}

                {selectedItem ? (
                  <div style={{ padding: '0.75rem 1rem', background: '#eff6ff', borderRadius: 'var(--radius)', marginBottom: '1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 700 }}>{selectedItem.name}</div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>SKU: {selectedItem.sku}</div>
                    </div>
                    <button type="button" onClick={() => setSelectedItem(null)} style={{ fontSize: '0.8rem', color: 'var(--primary)' }}>
                      Change item
                    </button>
                  </div>
                ) : (
                  prefillSku && (
                    <div style={{ padding: '0.5rem 0.75rem', background: '#f8fafc', borderRadius: 'var(--radius)', marginBottom: '1rem', fontSize: '0.85rem' }}>
                      Selected SKU: <strong>{prefillSku}</strong>
                    </div>
                  )
                )}
              </div>
            ) : (
              <div>
                <div className="form-group">
                  <label className="form-label">Product Name & Brand</label>
                  <input
                    type="text"
                    className="form-input"
                    required
                    value={requestedName}
                    onChange={(e) => setRequestedName(e.target.value)}
                    placeholder="e.g. Organic Almond Butter 250g"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Specifications / Preferred Category</label>
                  <input
                    type="text"
                    className="form-input"
                    value={details}
                    onChange={(e) => setDetails(e.target.value)}
                    placeholder="e.g. Dairy & Eggs, or Pack of 6"
                  />
                </div>
              </div>
            )}

            <div className="form-group">
              <label className="form-label">Desired Quantity Needed</label>
              <input
                type="number"
                min={1}
                max={50}
                className="form-input"
                style={{ maxWidth: '120px' }}
                value={requestedQty}
                onChange={(e) => setRequestedQty(Math.max(1, parseInt(e.target.value) || 1))}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Additional Note (Optional)</label>
              <textarea
                className="form-textarea"
                rows={2}
                value={customerNote}
                onChange={(e) => setCustomerNote(e.target.value)}
                placeholder="e.g. Need by this weekend for family dinner"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="btn btn-primary"
              style={{ padding: '0.65rem 1.75rem' }}
            >
              {submitting ? 'Submitting Request...' : 'Submit Request'}
            </button>
          </form>
        )}
      </div>

      {customer && (
        <div>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '1rem' }}>
            My Submitted Item Requests
          </h2>

          {myRequests.length === 0 ? (
            <p style={{ color: 'var(--text-muted)' }}>You haven't submitted any restock requests yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {myRequests.map((req) => (
                <div key={req.requestRef} className="card" style={{ padding: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.25rem' }}>
                      <span style={{ fontWeight: 700 }}>{req.requestedName || req.sku}</span>
                      <span className="badge badge-low-stock">{req.status}</span>
                    </div>
                    <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      Requested: {req.requestedQty} units • Ref: #{req.requestRef}
                    </p>
                    {req.customerNote && (
                      <p style={{ fontSize: '0.75rem', fontStyle: 'italic', marginTop: '0.25rem' }}>
                        Note: {req.customerNote}
                      </p>
                    )}
                  </div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {new Date(req.createdAt).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
