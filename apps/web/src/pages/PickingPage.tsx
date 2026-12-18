import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../api/client.js';
import { useAuthStore } from '../stores/authStore.js';
import { MissionDto } from '@dark-storage/shared';
import { StatusBadge } from '../components/StatusBadge.js';

export const PickingPage: React.FC = () => {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [isClaiming, setIsClaiming] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);

  const isPicker = user?.role === 'PICKER';
  const isManager = user?.role === 'MANAGER';

  const { data, isLoading } = useQuery<{ missions: MissionDto[]; total: number; page: number; page_size: number }>({
    queryKey: ['missions', statusFilter, page],
    queryFn: () => {
      const params = new URLSearchParams();
      params.set('page', page.toString());
      params.set('page_size', '25');
      if (statusFilter) params.set('status', statusFilter);
      return apiFetch(`/api/missions?${params.toString()}`);
    },
    refetchInterval: 10000
  });

  const missions: MissionDto[] = data?.missions || [];
  const total = data?.total || 0;
  const totalPages = Math.max(1, Math.ceil(total / 25));

  const activeMission = missions.find((m: MissionDto) => m.status === 'ASSIGNED' || m.status === 'IN_PROGRESS');

  const handleClaimNext = async () => {
    setClaimError(null);
    if (activeMission) {
      navigate(`/picking/${activeMission.ref}`);
      return;
    }
    setIsClaiming(true);
    try {
      const res = await apiFetch<any>('/api/missions/claim-next', {
        method: 'POST'
      });
      const missionRef = res.missionRef || res.ref || res.mission_ref;
      queryClient.invalidateQueries({ queryKey: ['missions'] });
      if (missionRef) {
        navigate(`/picking/${missionRef}`);
      }
    } catch (err: any) {
      setClaimError(err?.message || 'Failed to claim next mission');
    } finally {
      setIsClaiming(false);
    }
  };

  return (
    <div className="m3-page">
      <div className="m3-page-header">
        <div>
          <h1>
            {isPicker ? 'My Picking Missions' : 'Picking Missions'}
          </h1>
          <p className="m3-subtitle">
            {isPicker
              ? 'View assigned picking missions and execute optimized pick routes'
              : 'Monitor warehouse picking routes, assignments, and mission progress'}
          </p>
        </div>

        {isManager && (
          <div style={{ width: '200px' }}>
            <select
              className="select"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Statuses</option>
              <option value="ASSIGNED">ASSIGNED</option>
              <option value="IN_PROGRESS">IN_PROGRESS</option>
              <option value="COMPLETED">COMPLETED</option>
              <option value="CANCELLED">CANCELLED</option>
            </select>
          </div>
        )}

        {isPicker && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px' }}>
            <button
              className="btn btn-primary"
              onClick={handleClaimNext}
              disabled={isClaiming}
              style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 18px', fontWeight: 600 }}
            >
              <span>⚡</span>
              <span>{isClaiming ? 'Claiming...' : 'Claim Next Mission'}</span>
            </button>
            {claimError && (
              <span style={{ color: 'var(--accent-danger)', fontSize: '12px' }}>
                {claimError}
              </span>
            )}
          </div>
        )}
      </div>

      {activeMission && isPicker && (
        <div
          style={{
            backgroundColor: '#064e3b',
            border: '2px solid #10b981',
            borderRadius: '8px',
            padding: '16px 20px',
            marginBottom: '20px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.2)'
          }}
        >
          <div>
            <span style={{ fontSize: '11px', color: '#a7f3d0', textTransform: 'uppercase', fontWeight: 800 }}>
              ⚡ CURRENT ACTIVE MISSION
            </span>
            <h2 style={{ margin: '4px 0 0', color: '#ffffff', fontSize: '1.25rem' }}>
              Mission: <strong style={{ color: '#f59e0b' }}>{activeMission.ref}</strong> (Order: {activeMission.order_ref})
            </h2>
            <div style={{ fontSize: '13px', color: '#d1fae5', marginTop: '4px' }}>
              Status: <strong>{activeMission.status}</strong> • Stops: <strong>{activeMission.progress.finished_stops} / {activeMission.progress.total_stops}</strong> • Route Distance: <strong>{activeMission.route.total_distance.toFixed(1)} u</strong>
            </div>
          </div>
          <button
            className="btn btn-primary"
            onClick={() => navigate(`/picking/${activeMission.ref}`)}
            style={{ padding: '10px 20px', fontWeight: 800, fontSize: '14px', backgroundColor: '#10b981', color: '#064e3b', border: 'none', cursor: 'pointer' }}
          >
            ▶ Continue Mission {activeMission.ref}
          </button>
        </div>
      )}

      {claimError && (
        <div style={{ padding: '12px 16px', backgroundColor: '#7f1d1d', border: '1px solid #ef4444', borderRadius: '6px', color: '#fecaca', marginBottom: '16px', fontSize: '13px' }}>
          <strong>Notice:</strong> {claimError}
        </div>
      )}

      {isLoading ? (
        <div className="card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
          Loading missions...
        </div>
      ) : missions.length === 0 ? (
        <div className="card" style={{ padding: '3.5rem', textAlign: 'center' }}>
          <p style={{ color: 'var(--text-secondary)', margin: '0 0 1.25rem', fontSize: '15px' }}>
            {isPicker ? 'No active picking missions assigned to you.' : 'No missions found.'}
          </p>
          {isPicker && (
            <div>
              <button
                className="btn btn-primary"
                onClick={handleClaimNext}
                disabled={isClaiming}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 20px', fontWeight: 600 }}
              >
                <span>⚡</span>
                <span>{isClaiming ? 'Claiming...' : 'Claim Next Available Mission'}</span>
              </button>
              {claimError && (
                <div style={{ color: 'var(--accent-danger)', fontSize: '13px', marginTop: '10px' }}>
                  {claimError}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>Mission Ref</th>
                <th>Order Ref</th>
                {!isPicker && <th>Picker</th>}
                <th>Algorithm</th>
                <th>Distance</th>
                <th>Stops</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {missions.map((m) => (
                <tr key={m.id} data-testid={`mission-row-${m.ref}`}>
                  <td>
                    <span style={{ fontWeight: 700, color: 'var(--accent-primary)', fontFamily: 'var(--font-mono)' }}>{m.ref}</span>
                  </td>
                  <td><span style={{ fontFamily: 'var(--font-mono)' }}>{m.order_ref}</span></td>
                  {!isPicker && <td style={{ fontWeight: 600 }}>{m.picker?.name || 'Unassigned'}</td>}
                  <td>
                    <span className="badge badge-info">{m.route.algorithm}</span>
                  </td>
                  <td style={{ fontFamily: 'var(--font-mono)' }}>{m.route.total_distance.toFixed(1)} u</td>
                  <td>
                    <span style={{ fontWeight: 600 }}>{m.progress.finished_stops}</span> / {m.progress.total_stops}
                  </td>
                  <td>
                    <StatusBadge status={m.status} />
                  </td>
                  <td>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => navigate(`/picking/${m.ref}`)}
                    >
                      View Mission
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {totalPages > 1 && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '16px 20px',
                borderTop: '1px solid var(--border-color)',
                backgroundColor: 'var(--bg-surface)'
              }}
            >
              <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                Page {page} of {totalPages} ({total} missions)
              </span>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                >
                  Previous
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
