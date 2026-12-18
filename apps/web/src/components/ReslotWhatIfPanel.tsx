import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch, ApiError } from '../api/client.js';
import { useCan } from '../hooks/useCan.js';

interface ProposedMove {
  sku: string;
  from_bin: string;
  to_bin: string;
  qty: number;
  reason: string;
  effort_cost_sec: number;
  estimated_saving_sec: number;
  ratio: number;
}

interface ReslotRun {
  ref: string;
  status: string;
  strategy: string;
  proposed_moves: number;
  estimated_time_saving_sec: number;
  moves: ProposedMove[];
  simulated_at: string;
  approved_at?: string;
}

export const ReslotWhatIfPanel: React.FC = () => {
  const queryClient = useQueryClient();
  const canSimulate = useCan('reslot:simulate');
  const canApprove = useCan('reslot:approve');

  const [activeSimulation, setActiveSimulation] = useState<ReslotRun | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // List past re-slot runs
  const { data: runsData, isLoading: isLoadingRuns } = useQuery<{ items: ReslotRun[]; total: number }>({
    queryKey: ['reslot', 'runs'],
    queryFn: () => apiFetch('/api/reslot')
  });

  // Simulate mutation
  const simulateMutation = useMutation({
    mutationFn: () =>
      apiFetch<ReslotRun>('/api/reslot/simulate', {
        method: 'POST',
        body: JSON.stringify({ maxMoves: 10 })
      }),
    onSuccess: (data) => {
      setActiveSimulation(data);
      setSuccessBanner(`Simulation completed! Proposed ${data.proposed_moves} moves saving ~${Math.round(data.estimated_time_saving_sec)}s walking/ergonomics.`);
      setErrorMessage(null);
      queryClient.invalidateQueries({ queryKey: ['reslot', 'runs'] });
    },
    onError: (err: ApiError) => {
      setErrorMessage(err.message || 'Simulation failed');
    }
  });

  // Approve mutation
  const approveMutation = useMutation({
    mutationFn: (ref: string) =>
      apiFetch<{ ok: boolean; ref: string; status: string; tasks_created: number }>(`/api/reslot/${encodeURIComponent(ref)}/approve`, {
        method: 'POST'
      }),
    onSuccess: (data) => {
      setSuccessBanner(`Re-slotting approved! Created ${data.tasks_created} relocation floor tasks for operators.`);
      setErrorMessage(null);
      if (activeSimulation) {
        setActiveSimulation({ ...activeSimulation, status: 'APPROVED' });
      }
      queryClient.invalidateQueries({ queryKey: ['reslot', 'runs'] });
      queryClient.invalidateQueries({ queryKey: ['floorTasks'] });
    },
    onError: (err: ApiError) => {
      setErrorMessage(err.message || 'Approval failed');
    }
  });

  return (
    <div className="card" style={{ padding: '24px', backgroundColor: 'var(--bg-secondary)', borderRadius: '8px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '20px' }}>⚡ Re-slotting What-If Optimization</h2>
          <p className="text-muted" style={{ margin: '4px 0 0 0', fontSize: '13px' }}>
            Simulate moving fast-moving products to pick-faces, placing heavy stock on lower levels, and freeing prime capacity.
          </p>
        </div>

        <button
          className="btn btn-primary"
          onClick={() => simulateMutation.mutate()}
          disabled={!canSimulate || simulateMutation.isPending}
          data-testid="reslot-simulate-btn"
          style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
        >
          {simulateMutation.isPending ? 'Simulating...' : '🔍 Simulate Re-slotting'}
        </button>
      </div>

      {successBanner && (
        <div className="alert alert-success" style={{ marginBottom: '16px' }} data-testid="reslot-success-banner">
          {successBanner}
        </div>
      )}

      {errorMessage && (
        <div className="alert alert-danger" style={{ marginBottom: '16px' }}>
          {errorMessage}
        </div>
      )}

      {/* Active Simulation Result */}
      {activeSimulation && (
        <div className="card" style={{ padding: '20px', marginBottom: '24px', backgroundColor: 'var(--bg-primary)', border: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span className="badge" style={{ backgroundColor: '#3b82f6', color: '#fff', fontSize: '12px' }}>
                RUN {activeSimulation.ref}
              </span>
              <span
                className="badge"
                style={{
                  backgroundColor: activeSimulation.status === 'APPROVED' ? '#10b981' : '#f59e0b',
                  color: '#fff',
                  fontSize: '12px'
                }}
              >
                {activeSimulation.status}
              </span>
              <span style={{ fontSize: '14px', color: 'var(--text-muted)' }}>
                {activeSimulation.proposed_moves} moves proposed • ~{Math.round(activeSimulation.estimated_time_saving_sec)}s saved
              </span>
            </div>

            {activeSimulation.status === 'SIMULATED' && canApprove && (
              <button
                className="btn btn-success"
                onClick={() => approveMutation.mutate(activeSimulation.ref)}
                disabled={approveMutation.isPending}
                data-testid="reslot-approve-btn"
              >
                {approveMutation.isPending ? 'Approving...' : '✓ Approve & Queue Moves'}
              </button>
            )}
          </div>

          {activeSimulation.moves.length === 0 ? (
            <div className="text-muted" style={{ padding: '16px 0', textAlign: 'center' }}>
              Warehouse is currently well-slotted! No moves exceeded the benefit-to-effort threshold (ratio ≥ 2.0).
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', fontSize: '13px', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left' }}>
                    <th style={{ padding: '8px' }}>SKU</th>
                    <th style={{ padding: '8px' }}>From Bin</th>
                    <th style={{ padding: '8px' }}>To Bin</th>
                    <th style={{ padding: '8px' }}>Qty</th>
                    <th style={{ padding: '8px' }}>Optimization Rationale</th>
                    <th style={{ padding: '8px', textAlign: 'right' }}>Benefit / Effort</th>
                  </tr>
                </thead>
                <tbody>
                  {activeSimulation.moves.map((m, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '8px', fontWeight: 'bold' }}>{m.sku}</td>
                      <td style={{ padding: '8px' }}>
                        <span className="badge" style={{ backgroundColor: 'rgba(239, 68, 68, 0.15)', color: '#ef4444' }}>
                          {m.from_bin}
                        </span>
                      </td>
                      <td style={{ padding: '8px' }}>
                        <span className="badge" style={{ backgroundColor: 'rgba(16, 185, 129, 0.15)', color: '#10b981' }}>
                          {m.to_bin}
                        </span>
                      </td>
                      <td style={{ padding: '8px' }}>{m.qty}</td>
                      <td style={{ padding: '8px' }}>{m.reason}</td>
                      <td style={{ padding: '8px', textAlign: 'right', fontWeight: 'bold', color: '#10b981' }}>
                        {m.ratio.toFixed(1)}x
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Historical Re-slot Runs */}
      <div>
        <h3 style={{ margin: '0 0 12px 0', fontSize: '16px' }}>Past Re-slotting Runs</h3>
        {isLoadingRuns ? (
          <div>Loading runs...</div>
        ) : !runsData?.items || runsData.items.length === 0 ? (
          <div className="text-muted" style={{ fontSize: '13px' }}>No previous re-slotting runs recorded.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', fontSize: '13px', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left' }}>
                  <th style={{ padding: '6px 8px' }}>Ref</th>
                  <th style={{ padding: '6px 8px' }}>Date</th>
                  <th style={{ padding: '6px 8px' }}>Status</th>
                  <th style={{ padding: '6px 8px' }}>Moves</th>
                  <th style={{ padding: '6px 8px' }}>Estimated Savings</th>
                  <th style={{ padding: '6px 8px' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {runsData.items.map((run) => (
                  <tr key={run.ref} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '6px 8px', fontWeight: 'bold' }}>{run.ref}</td>
                    <td style={{ padding: '6px 8px' }}>{new Date(run.simulated_at).toLocaleString()}</td>
                    <td style={{ padding: '6px 8px' }}>
                      <span
                        className="badge"
                        style={{
                          backgroundColor: run.status === 'APPROVED' ? '#10b981' : run.status === 'SIMULATED' ? '#f59e0b' : '#6b7280',
                          color: '#fff',
                          fontSize: '11px'
                        }}
                      >
                        {run.status}
                      </span>
                    </td>
                    <td style={{ padding: '6px 8px' }}>{run.proposed_moves}</td>
                    <td style={{ padding: '6px 8px' }}>~{Math.round(run.estimated_time_saving_sec)}s</td>
                    <td style={{ padding: '6px 8px' }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => setActiveSimulation(run)}
                        style={{ padding: '2px 8px', fontSize: '11px' }}
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
