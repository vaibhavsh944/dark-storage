import React, { useState, useEffect } from 'react';
import { CustomerItemRequestDto } from '@dark-storage/shared';
import { apiFetch } from '../api/client.js';
import { useAuthStore } from '../stores/authStore.js';
import { useCan } from '../hooks/useCan.js';

export const CustomerRequestsPage: React.FC = () => {
  const { user } = useAuthStore();
  const canReview = useCan('customerrequest:review');
  const canLinkSupply = useCan('customerrequest:link_supply');

  const [requests, setRequests] = useState<CustomerItemRequestDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>('ALL');

  // Review modal state
  const [selectedReq, setSelectedReq] = useState<CustomerItemRequestDto | null>(null);
  const [modalMode, setModalMode] = useState<'REVIEW' | 'LINK_PO' | 'LINK_TASK' | null>(null);
  const [reviewAction, setReviewAction] = useState<'APPROVE' | 'REJECT'>('APPROVE');
  const [reviewPath, setReviewPath] = useState<'RESERVE_REPLENISHMENT' | 'PURCHASE_ORDER'>('RESERVE_REPLENISHMENT');
  const [decisionNote, setDecisionNote] = useState('');
  const [linkRefInput, setLinkRefInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadRequests = async () => {
    setLoading(true);
    setError(null);
    try {
      const url = filterStatus !== 'ALL'
        ? `/api/internal/customer-item-requests?status=${filterStatus}`
        : '/api/internal/customer-item-requests';
      const res = await apiFetch<{ requests: CustomerItemRequestDto[] }>(url);
      setRequests(res.requests || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load customer requests');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRequests();
  }, [filterStatus]);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReq) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/internal/customer-item-requests/${selectedReq.requestRef}/review`, {
        method: 'POST',
        body: JSON.stringify({
          action: reviewAction,
          decisionNote: decisionNote.trim() || undefined,
          path: reviewAction === 'APPROVE' ? reviewPath : undefined
        })
      });
      setSelectedReq(null);
      setModalMode(null);
      loadRequests();
    } catch (err: any) {
      alert(err?.message || 'Action failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLinkSupplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReq || !linkRefInput.trim()) return;
    setSubmitting(true);
    try {
      if (modalMode === 'LINK_PO') {
        await apiFetch(`/api/internal/customer-item-requests/${selectedReq.requestRef}/link-po`, {
          method: 'POST',
          body: JSON.stringify({ poRef: linkRefInput.trim(), note: decisionNote.trim() || undefined })
        });
      } else if (modalMode === 'LINK_TASK') {
        await apiFetch(`/api/internal/customer-item-requests/${selectedReq.requestRef}/link-replenishment`, {
          method: 'POST',
          body: JSON.stringify({ floorTaskRef: linkRefInput.trim(), note: decisionNote.trim() || undefined })
        });
      }
      setSelectedReq(null);
      setModalMode(null);
      loadRequests();
    } catch (err: any) {
      alert(err?.message || 'Linking failed');
    } finally {
      setSubmitting(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'RESTOCKED':
        return <span className="badge badge-success">RESTOCKED</span>;
      case 'APPROVED':
      case 'REPLENISHMENT_QUEUED':
        return <span className="badge badge-warning">{status}</span>;
      case 'WAITING_FOR_SUPPLY':
        return <span className="badge badge-info">WAITING FOR PO</span>;
      case 'REJECTED':
      case 'CLOSED':
        return <span className="badge badge-secondary">{status}</span>;
      default:
        return <span className="badge badge-primary">{status}</span>;
    }
  };

  return (
    <div style={{ padding: '1.5rem', maxWidth: '1200px', margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 800 }}>Customer Demand & Restock Queue</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
            Authoritative out-of-stock customer demand signals and new product suggestions.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          {['ALL', 'SUBMITTED', 'APPROVED', 'REPLENISHMENT_QUEUED', 'RESTOCKED', 'REJECTED'].map((s) => (
            <button
              key={s}
              onClick={() => setFilterStatus(s)}
              className={filterStatus === s ? 'btn btn-primary' : 'btn btn-secondary'}
              style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem' }}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="alert alert-danger" style={{ marginBottom: '1rem' }}>{error}</div>}

      <div className="table-container">
        <table className="table">
          <thead>
            <tr>
              <th>Request Ref</th>
              <th>Customer</th>
              <th>Item / SKU</th>
              <th>Requested Qty</th>
              <th>Status</th>
              <th>Customer Note</th>
              <th>Created</th>
              {canReview && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
                  Loading demand requests...
                </td>
              </tr>
            ) : requests.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
                  No customer demand requests in this status.
                </td>
              </tr>
            ) : (
              requests.map((r) => (
                <tr key={r.requestRef}>
                  <td style={{ fontWeight: 700, fontFamily: 'var(--font-mono)' }}>{r.requestRef}</td>
                  <td>{r.customerName || `Customer #${r.customerId}`}</td>
                  <td>
                    {r.sku ? (
                      <div>
                        <strong>{r.productName || r.sku}</strong>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>SKU: {r.sku}</div>
                      </div>
                    ) : (
                      <div>
                        <strong>💡 {r.requestedName}</strong>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{r.details || 'New Product Suggestion'}</div>
                      </div>
                    )}
                  </td>
                  <td>{r.requestedQty} units</td>
                  <td>{getStatusBadge(r.status)}</td>
                  <td style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', maxWidth: '200px' }}>
                    {r.customerNote || '—'}
                  </td>
                  <td style={{ fontSize: '0.8rem' }}>{new Date(r.createdAt).toLocaleDateString()}</td>
                  {canReview && (
                    <td>
                      <div style={{ display: 'flex', gap: '0.4rem' }}>
                        {r.status === 'SUBMITTED' && (
                          <button
                            onClick={() => {
                              setSelectedReq(r);
                              setModalMode('REVIEW');
                              setDecisionNote('');
                            }}
                            className="btn btn-primary"
                            style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }}
                          >
                            Review
                          </button>
                        )}
                        {canLinkSupply && ['APPROVED', 'SUBMITTED'].includes(r.status) && (
                          <>
                            <button
                              onClick={() => {
                                setSelectedReq(r);
                                setModalMode('LINK_TASK');
                                setLinkRefInput('');
                                setDecisionNote('');
                              }}
                              className="btn btn-secondary"
                              style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }}
                              title="Link to reserve replenishment task"
                            >
                              + Task
                            </button>
                            <button
                              onClick={() => {
                                setSelectedReq(r);
                                setModalMode('LINK_PO');
                                setLinkRefInput('');
                                setDecisionNote('');
                              }}
                              className="btn btn-secondary"
                              style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }}
                              title="Link to supplier PO"
                            >
                              + PO
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Review Modal */}
      {selectedReq && modalMode === 'REVIEW' && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
          <div style={{ background: 'white', padding: '2rem', borderRadius: '8px', maxWidth: '480px', width: '90%' }}>
            <h3 style={{ marginBottom: '1rem', fontWeight: 700 }}>Review Demand Request: {selectedReq.requestRef}</h3>
            <p style={{ fontSize: '0.875rem', marginBottom: '1rem' }}>
              Product: <strong>{selectedReq.productName || selectedReq.requestedName}</strong> ({selectedReq.requestedQty} units requested)
            </p>

            <form onSubmit={handleReviewSubmit}>
              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.35rem' }}>Decision</label>
                <div style={{ display: 'flex', gap: '1rem' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
                    <input type="radio" name="action" checked={reviewAction === 'APPROVE'} onChange={() => setReviewAction('APPROVE')} />
                    <span>Approve</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
                    <input type="radio" name="action" checked={reviewAction === 'REJECT'} onChange={() => setReviewAction('REJECT')} />
                    <span>Reject</span>
                  </label>
                </div>
              </div>

              {reviewAction === 'APPROVE' && (
                <div style={{ marginBottom: '1rem' }}>
                  <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.35rem' }}>Replenishment Route</label>
                  <select
                    className="select"
                    value={reviewPath}
                    onChange={(e: any) => setReviewPath(e.target.value)}
                    style={{ width: '100%' }}
                  >
                    <option value="RESERVE_REPLENISHMENT">Internal Reserve Replenishment (Floor Task)</option>
                    <option value="PURCHASE_ORDER">Supplier Procurement (Purchase Order)</option>
                  </select>
                </div>
              )}

              <div style={{ marginBottom: '1.25rem' }}>
                <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.35rem' }}>Decision Note</label>
                <textarea
                  className="input-field"
                  rows={2}
                  style={{ width: '100%' }}
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  placeholder="e.g. Approved for bulk pick replenishment"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" onClick={() => setModalMode(null)} className="btn btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={submitting} className="btn btn-primary">
                  {submitting ? 'Saving...' : 'Confirm Decision'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Link Supply Modal */}
      {selectedReq && (modalMode === 'LINK_PO' || modalMode === 'LINK_TASK') && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
          <div style={{ background: 'white', padding: '2rem', borderRadius: '8px', maxWidth: '480px', width: '90%' }}>
            <h3 style={{ marginBottom: '1rem', fontWeight: 700 }}>
              {modalMode === 'LINK_PO' ? 'Link Purchase Order' : 'Link Floor Replenishment Task'}
            </h3>
            <p style={{ fontSize: '0.875rem', marginBottom: '1rem' }}>
              Request: <strong>{selectedReq.requestRef}</strong> ({selectedReq.productName || selectedReq.sku})
            </p>

            <form onSubmit={handleLinkSupplySubmit}>
              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.35rem' }}>
                  {modalMode === 'LINK_PO' ? 'Purchase Order Reference (e.g. PO-0001)' : 'Floor Task Reference (e.g. FT-0001)'}
                </label>
                <input
                  type="text"
                  required
                  className="input-field"
                  style={{ width: '100%' }}
                  value={linkRefInput}
                  onChange={(e) => setLinkRefInput(e.target.value)}
                  placeholder={modalMode === 'LINK_PO' ? 'PO-0001' : 'FT-0001'}
                />
              </div>

              <div style={{ marginBottom: '1.25rem' }}>
                <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.35rem' }}>Optional Note</label>
                <textarea
                  className="input-field"
                  rows={2}
                  style={{ width: '100%' }}
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  placeholder="e.g. 20 cases scheduled on this task"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" onClick={() => setModalMode(null)} className="btn btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={submitting} className="btn btn-primary">
                  {submitting ? 'Linking...' : 'Save Link'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
