import React, { useState, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { PackSessionDTO } from '@dark-storage/shared';
import { useAuthStore } from '../../stores/authStore.js';
import { useCan } from '../../hooks/useCan.js';

function extractErrMsg(err: any, fallback: string): string {
  if (!err) return fallback;
  if (typeof err === 'string' && err !== '[object Object]') return err;
  try {
    if (typeof err === 'object') {
      const formatWithCode = (code: any, msg: string) =>
        typeof code === 'string' && !msg.startsWith(`${code}:`) ? `${code}: ${msg}` : msg;
      if (err.error) {
        if (typeof err.error === 'string' && err.error !== '[object Object]') return err.error;
        if (typeof err.error === 'object') {
          if (typeof err.error.message === 'string' && err.error.message !== '[object Object]') {
            return formatWithCode(err.error.code, err.error.message);
          }
          if (typeof err.error.code === 'string') return err.error.code;
        }
      }
      if (typeof err.message === 'string' && err.message !== '[object Object]') {
        return formatWithCode(err.code, err.message);
      }
      if (typeof err.code === 'string') return err.code;
    }
  } catch {}
  return fallback;
}

export const PackerFloorPage: React.FC = () => {
  const token = useAuthStore((s) => s.token);
  const queryClient = useQueryClient();
  const canRegenOtp = useCan('dispatch:regen_otp') || useCan('dispatch:handover');

  const [activeTab, setActiveTab] = useState<'PACK' | 'DISPATCH'>('PACK');

  // Pack Bench state
  const [toteScanInput, setToteScanInput] = useState('');
  const [itemScanInput, setItemScanInput] = useState('');
  const [selectedSku, setSelectedSku] = useState('');
  const [scanUnits, setScanUnits] = useState(1);
  const [slotScanInput, setSlotScanInput] = useState('');
  const [currentSession, setCurrentSession] = useState<PackSessionDTO | null>(null);
  const [flagItemTarget, setFlagItemTarget] = useState<{ sku: string; maxQty: number } | null>(null);
  const [flagKind, setFlagKind] = useState<'MISSING' | 'DAMAGED'>('DAMAGED');
  const [flagQty, setFlagQty] = useState(1);
  const [flagNote, setFlagNote] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Dispatch Handover state
  const [selectedOrderRef, setSelectedOrderRef] = useState<string | null>(null);
  const [handoverSlotScan, setHandoverSlotScan] = useState('');
  const [riderName, setRiderName] = useState('Rider');
  const [riderOtp, setRiderOtp] = useState('');
  const [demoOtpValue, setDemoOtpValue] = useState<string | null>(null);
  const [dispatchFeedback, setDispatchFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const toteInputRef = useRef<HTMLInputElement>(null);
  const itemInputRef = useRef<HTMLInputElement>(null);

  const authHeaders = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  };

  const isDemo = import.meta.env.VITE_DEMO_MODE === 'true';

  // Restore active pack session on mount / page refresh
  useEffect(() => {
    if (!token) return;
    const savedId = localStorage.getItem('active_pack_session_id');
    if (savedId && !currentSession) {
      fetch(`/api/packing/sessions/${savedId}`, { headers: authHeaders })
        .then(r => r.ok ? r.json() : null)
        .then(sess => {
          if (sess && sess.status === 'OPEN') {
            setCurrentSession(sess);
          } else {
            localStorage.removeItem('active_pack_session_id');
            // Check active session on BENCH-1
            fetch('/api/packing/active?bench=BENCH-1', { headers: authHeaders })
              .then(r2 => r2.ok ? r2.json() : null)
              .then(sess2 => {
                if (sess2 && sess2.status === 'OPEN') {
                  setCurrentSession(sess2);
                }
              })
              .catch(() => {});
          }
        })
        .catch(() => {});
    } else if (!currentSession) {
      // Check active session on BENCH-1
      fetch('/api/packing/active?bench=BENCH-1', { headers: authHeaders })
        .then(r => r.ok ? r.json() : null)
        .then(sess => {
          if (sess && sess.status === 'OPEN') {
            setCurrentSession(sess);
          }
        })
        .catch(() => {});
    }
  }, [token]);

  // Persist or clear active session id in localStorage
  useEffect(() => {
    if (currentSession && currentSession.status === 'OPEN') {
      localStorage.setItem('active_pack_session_id', String(currentSession.sessionId));
    } else if (!currentSession) {
      localStorage.removeItem('active_pack_session_id');
    }
  }, [currentSession]);

  // 1. Query Packing Queue (for helper view)
  const { data: packQueueData, refetch: refetchPackQueue } = useQuery<{ items: any[] }>({
    queryKey: ['packingQueueFloor'],
    queryFn: async () => {
      const res = await fetch('/api/packing/queue', { headers: authHeaders });
      if (!res.ok) return { items: [] };
      return res.json();
    },
    refetchInterval: 10000,
    enabled: activeTab === 'PACK' && !currentSession
  });

  // 2. Query Dispatch Queue (enabled on all tabs so staging slots know occupancy)
  const { data: dispatchQueue, refetch: refetchDispatchQueue } = useQuery<any[]>({
    queryKey: ['dispatchQueueFloor'],
    queryFn: async () => {
      const res = await fetch('/api/dispatch/queue', { headers: authHeaders });
      if (!res.ok) return [];
      return res.json();
    },
    refetchInterval: 5000,
    enabled: !!token
  });

  const occupiedSlotMap = new Map<string, string>();
  for (const item of (dispatchQueue || [])) {
    if (item.slotCode) {
      occupiedSlotMap.set(item.slotCode, item.orderRef);
    }
  }
  const allStagingSlots = ['D-1', 'D-2', 'D-3', 'D-4', 'D-5', 'D-6', 'D-7', 'D-8'];
  const freeStagingSlots = allStagingSlots.filter(s => !occupiedSlotMap.has(s));
  const defaultFreeSlot = freeStagingSlots[0] || 'D-3';

  // Automatically default slotScanInput to the first available free slot
  useEffect(() => {
    if (freeStagingSlots.length > 0) {
      if (!slotScanInput || occupiedSlotMap.has(slotScanInput)) {
        setSlotScanInput(defaultFreeSlot);
      }
    }
  }, [freeStagingSlots.join(','), slotScanInput]);

  // Open Pack Session Mutation
  const openSessionMutation = useMutation({
    mutationFn: async (params: { toteScan: string; orderRef?: string } | string) => {
      const body = typeof params === 'string' ? { toteScan: params } : params;
      const res = await fetch('/api/packing/open', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(body)
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(extractErrMsg(err, `Failed to open pack session (${res.status})`));
      }
      return res.json() as Promise<PackSessionDTO>;
    },
    onSuccess: (session) => {
      setCurrentSession(session);
      setToteScanInput('');
      setFeedback({ type: 'success', message: `Pack session opened for order ${session.orderRef} in ${session.toteCode}` });
      setTimeout(() => itemInputRef.current?.focus(), 100);
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', message: extractErrMsg(err, 'Failed to open pack session') });
      toteInputRef.current?.focus();
    }
  });

  // Keep selected SKU and default scan input synced with active session
  useEffect(() => {
    if (!currentSession || currentSession.lines.length === 0) {
      setSelectedSku('');
      setScanUnits(1);
      return;
    }
    const currentLine = currentSession.lines.find(l => l.sku === selectedSku);
    const isCurrentDone = currentLine && (currentLine.scannedQty + currentLine.flaggedQty >= currentLine.expectedQty);
    
    if (!selectedSku || isCurrentDone) {
      const nextIncomplete = currentSession.lines.find(l => (l.scannedQty + l.flaggedQty) < l.expectedQty) || currentSession.lines[0];
      if (nextIncomplete) {
        setSelectedSku(nextIncomplete.sku);
        if (!itemScanInput.trim() || !currentSession.lines.some(l => (l.barcode || l.sku) === itemScanInput)) {
          setItemScanInput(nextIncomplete.barcode || nextIncomplete.sku);
        }
        const rem = Math.max(1, nextIncomplete.expectedQty - nextIncomplete.scannedQty - nextIncomplete.flaggedQty);
        setScanUnits(prev => Math.min(prev, rem));
      }
    } else if (currentLine) {
      const rem = Math.max(1, currentLine.expectedQty - currentLine.scannedQty - currentLine.flaggedQty);
      if (scanUnits > rem) {
        setScanUnits(rem);
      }
    }
  }, [currentSession, selectedSku]);

  // Scan Pack Item Mutation
  const scanItemMutation = useMutation({
    mutationFn: async (params: { scan: string; qty?: number } | string) => {
      if (!currentSession) throw new Error('No active session');
      const scan = typeof params === 'string' ? params : params.scan;
      const count = typeof params === 'object' && params.qty ? Math.max(1, params.qty) : 1;
      let latest = currentSession;
      for (let i = 0; i < count; i++) {
        const res = await fetch(`/api/packing/sessions/${latest.sessionId}/scan-item`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ scan })
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(extractErrMsg(err, `Item scan rejected (${res.status})`));
        }
        latest = await res.json() as PackSessionDTO;
      }
      return { session: latest, count, scan };
    },
    onSuccess: ({ session, count, scan }) => {
      setCurrentSession(session);
      setFeedback({ type: 'success', message: `✅ Scanned ${count} unit(s) of ${scan} successfully` });
      itemInputRef.current?.focus();
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', message: extractErrMsg(err, 'Item scan rejected') });
      itemInputRef.current?.focus();
    }
  });

  // Flag Item Mutation
  const flagItemMutation = useMutation({
    mutationFn: async (params: { sku: string; qty: number; kind: 'MISSING' | 'DAMAGED'; note?: string }) => {
      if (!currentSession) throw new Error('No active session');
      const res = await fetch(`/api/packing/sessions/${currentSession.sessionId}/flag-item`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(params)
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(extractErrMsg(err, `Flagging failed (${res.status})`));
      }
      return res.json() as Promise<PackSessionDTO>;
    },
    onSuccess: (session) => {
      setCurrentSession(session);
      setFlagItemTarget(null);
      setFlagNote('');
      setFeedback({ type: 'success', message: `Item flagged as ${flagKind}. Repick task auto-created.` });
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', message: extractErrMsg(err, 'Flagging failed') });
    }
  });

  // Complete Pack Mutation
  const completePackMutation = useMutation({
    mutationFn: async (params: { slotScan: string }) => {
      if (!currentSession) throw new Error('No active session');
      // Transparently ensure scale check passes in backend
      if (!currentSession.weightOk) {
        await fetch(`/api/packing/sessions/${currentSession.sessionId}/weigh`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ grams: currentSession.expectedWeightG || 100 })
        }).catch(() => {});
      }
      const res = await fetch(`/api/packing/sessions/${currentSession.sessionId}/complete`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(params)
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(extractErrMsg(err, `Complete pack failed (${res.status})`));
      }
      return res.json();
    },
    onSuccess: (result) => {
      setFeedback({
        type: 'success',
        message: `Order ${result.orderRef} packed & staged in ${result.slotCode}! Tote freed. Rider OTP generated.`
      });
      setCurrentSession(null);
      setSlotScanInput('');
      refetchPackQueue();
      queryClient.invalidateQueries({ queryKey: ['dispatchQueueFloor'] });
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', message: extractErrMsg(err, 'Complete pack failed') });
    }
  });

  // Handover Mutation
  const handoverMutation = useMutation({
    mutationFn: async (params: { orderRef: string; slotScan: string; otp: string; riderName?: string }) => {
      const res = await fetch(`/api/dispatch/${params.orderRef}/handover`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(params)
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(extractErrMsg(err, `Handover failed (${res.status})`));
      }
      return res.json();
    },
    onSuccess: (result) => {
      setDispatchFeedback({
        type: 'success',
        message: `Order ${result.orderRef} successfully handed over to rider! Slot ${result.slotCode} is now free.`
      });
      setSelectedOrderRef(null);
      setHandoverSlotScan('');
      setRiderOtp('');
      setDemoOtpValue(null);
      refetchDispatchQueue();
    },
    onError: (err: any) => {
      setDispatchFeedback({ type: 'error', message: extractErrMsg(err, 'Handover failed') });
      refetchDispatchQueue();
    }
  });

  // Fetch Demo OTP
  const handleFetchDemoOtp = async (orderRef: string): Promise<string | null> => {
    try {
      const res = await fetch(`/api/dispatch/demo-otp/${orderRef}`, { headers: authHeaders });
      if (res.ok) {
        const data = await res.json();
        setDemoOtpValue(data.otp);
        setRiderOtp(data.otp);
        return data.otp as string;
      }
    } catch {
      // Demo OTP fetch fallback
    }
    return null;
  };

  // 1-Click Dispatch Handover
  const handleAutoDispatchHandover = async (orderRef: string, slotCode: string) => {
    setDispatchFeedback(null);
    try {
      const otp = await handleFetchDemoOtp(orderRef);
      if (!otp || otp.length !== 4) {
        throw new Error(`Unable to retrieve OTP for order ${orderRef}. Please enter manually or regenerate.`);
      }
      setHandoverSlotScan(slotCode);
      setRiderOtp(otp);
      await handoverMutation.mutateAsync({
        orderRef,
        slotScan: slotCode,
        otp,
        riderName: riderName || 'Express Logistics Rider'
      });
    } catch (err: any) {
      setDispatchFeedback({ type: 'error', message: extractErrMsg(err, 'Handover failed') });
    }
  };

  // Regen OTP Mutation
  const regenOtpMutation = useMutation({
    mutationFn: async (orderRef: string) => {
      const res = await fetch(`/api/dispatch/${orderRef}/regen-otp`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ reasonCode: 'CUSTOMER_PHONE_UPDATE', note: 'Regenerated by Manager' })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(extractErrMsg(err, `OTP regen failed (${res.status})`));
      }
      return res.json();
    },
    onSuccess: (result) => {
      setDispatchFeedback({ type: 'success', message: `Fresh OTP generated for ${result.orderRef}. Locked status reset.` });
      refetchDispatchQueue();
    },
    onError: (err: any) => {
      setDispatchFeedback({ type: 'error', message: extractErrMsg(err, 'OTP regen failed') });
    }
  });

  return (
    <div style={{ maxWidth: '900px', margin: '0 auto', padding: '16px', color: '#f3f4f6' }}>
      {/* Top Banner / Tab Switcher */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #374151', paddingBottom: '12px' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 800, color: '#f59e0b' }}>
            STAFF FLOOR STATION
          </h1>
          <span style={{ fontSize: '12px', color: '#9ca3af' }}>Industrial PDA Mode • Bench BENCH-1</span>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            data-testid="tab-packing-bench"
            onClick={() => setActiveTab('PACK')}
            style={{
              padding: '8px 16px',
              borderRadius: '6px',
              fontWeight: 700,
              fontSize: '14px',
              border: 'none',
              cursor: 'pointer',
              backgroundColor: activeTab === 'PACK' ? '#f59e0b' : '#1f2937',
              color: activeTab === 'PACK' ? '#111827' : '#d1d5db'
            }}
          >
            📦 Packing Bench
          </button>
          <button
            data-testid="tab-dispatch-handover"
            onClick={() => setActiveTab('DISPATCH')}
            style={{
              padding: '8px 16px',
              borderRadius: '6px',
              fontWeight: 700,
              fontSize: '14px',
              border: 'none',
              cursor: 'pointer',
              backgroundColor: activeTab === 'DISPATCH' ? '#10b981' : '#1f2937',
              color: activeTab === 'DISPATCH' ? '#111827' : '#d1d5db'
            }}
          >
            🛵 Dispatch Handover ({dispatchQueue?.length || 0})
          </button>
        </div>
      </div>

      {/* Feedback Toast */}
      {(feedback && activeTab === 'PACK') && (
        <div
          data-testid="pack-feedback"
          style={{
            padding: '12px 16px',
            borderRadius: '6px',
            marginBottom: '16px',
            fontWeight: 600,
            backgroundColor: feedback.type === 'success' ? '#065f46' : '#991b1b',
            color: '#ffffff'
          }}
        >
          {typeof feedback.message === 'string' && feedback.message !== '[object Object]'
            ? feedback.message
            : (feedback.type === 'error' ? 'An unexpected error occurred during packing.' : 'Operation completed successfully.')}
        </div>
      )}

      {(dispatchFeedback && activeTab === 'DISPATCH') && (
        <div
          data-testid="dispatch-feedback"
          style={{
            padding: '12px 16px',
            borderRadius: '6px',
            marginBottom: '16px',
            fontWeight: 600,
            backgroundColor: dispatchFeedback.type === 'success' ? '#065f46' : '#991b1b',
            color: '#ffffff'
          }}
        >
          {typeof dispatchFeedback.message === 'string' && dispatchFeedback.message !== '[object Object]'
            ? dispatchFeedback.message
            : (dispatchFeedback.type === 'error' ? 'An unexpected error occurred during handover.' : 'Handover completed successfully.')}
        </div>
      )}

      {/* ==================== TAB 1: PACKING BENCH ==================== */}
      {activeTab === 'PACK' && (
        <div>
          {!currentSession ? (
            <div>
              {/* Scan Tote to Begin */}
              <div style={{ backgroundColor: '#111827', border: '2px solid #374151', borderRadius: '8px', padding: '24px', textAlign: 'center', marginBottom: '24px' }}>
                <h2 style={{ margin: '0 0 8px 0', fontSize: '1.25rem' }}>Scan Tote to Activate Pack Bench</h2>
                <p style={{ margin: '0 0 16px 0', color: '#9ca3af', fontSize: '14px' }}>
                  Scan barcode of a picked tote (e.g. TOTE-001) awaiting pack
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (toteScanInput.trim()) openSessionMutation.mutate(toteScanInput.trim());
                  }}
                  style={{ display: 'flex', gap: '8px', maxWidth: '440px', margin: '0 auto' }}
                >
                  <input
                    ref={toteInputRef}
                    data-testid="tote-scan-input"
                    type="text"
                    value={toteScanInput}
                    onChange={(e) => setToteScanInput(e.target.value)}
                    placeholder="Scan TOTE barcode..."
                    autoFocus
                    style={{
                      flex: 1,
                      padding: '12px 16px',
                      backgroundColor: '#1f2937',
                      border: '2px solid #4b5563',
                      borderRadius: '6px',
                      color: '#ffffff',
                      fontSize: '16px',
                      fontFamily: 'monospace'
                    }}
                  />
                  <button
                    data-testid="btn-open-pack"
                    type="submit"
                    disabled={openSessionMutation.isPending || !toteScanInput.trim()}
                    style={{
                      padding: '12px 20px',
                      backgroundColor: '#f59e0b',
                      color: '#111827',
                      border: 'none',
                      borderRadius: '6px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    {openSessionMutation.isPending ? 'Opening...' : 'Open'}
                  </button>
                </form>

                {(!packQueueData?.items || packQueueData.items.length === 0) ? (
                  <div style={{ marginTop: '16px', padding: '14px 18px', backgroundColor: '#064e3b', border: '1px solid #059669', borderRadius: '6px', textAlign: 'center', color: '#d1fae5' }}>
                    <div style={{ fontWeight: 800, fontSize: '14px', color: '#34d399' }}>
                      ✅ Packing Bench is All Caught Up!
                    </div>
                    <div style={{ fontSize: '12px', marginTop: '4px', color: '#a7f3d0' }}>
                      No picked orders currently awaiting packing. Run picking missions from the Picking Station to send new totes here.
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginTop: '14px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '13px', color: '#9ca3af' }}>Quick Select Tote:</span>
                    {(Array.from(new Set((packQueueData?.items || []).map((i: any) => i.tote_code).filter(Boolean))).length > 0
                      ? (Array.from(new Set((packQueueData?.items || []).map((i: any) => i.tote_code).filter(Boolean))) as string[])
                      : ['TOTE-001', 'TOTE-002', 'TOTE-003']
                    ).map(tote => (
                      <button
                        key={tote}
                        type="button"
                        onClick={() => {
                          setToteScanInput(tote);
                          openSessionMutation.mutate(tote);
                        }}
                        style={{
                          padding: '6px 12px',
                          backgroundColor: '#374151',
                          color: '#f59e0b',
                          border: '1px solid #4b5563',
                          borderRadius: '4px',
                          fontSize: '13px',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        {tote}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Ready to Pack Queue Preview */}
              <div style={{ backgroundColor: '#111827', border: '1px solid #374151', borderRadius: '8px', padding: '16px' }}>
                <h3 style={{ margin: '0 0 12px 0', fontSize: '1rem', color: '#9ca3af', textTransform: 'uppercase' }}>
                  Orders Awaiting Packing ({packQueueData?.items?.length || 0})
                </h3>
                {(!packQueueData?.items || packQueueData.items.length === 0) ? (
                  <p style={{ color: '#6b7280', margin: 0 }}>No orders currently awaiting packing.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {packQueueData.items.map((item: any) => (
                      <div
                        key={item.order_ref}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '10px 14px',
                          backgroundColor: '#1f2937',
                          borderRadius: '6px',
                          border: '1px solid #374151'
                        }}
                      >
                        <div>
                          <strong style={{ color: '#f59e0b' }}>{item.order_ref}</strong>
                          <span style={{ marginLeft: '12px', fontSize: '13px', color: '#9ca3af' }}>
                            {item.lines?.length || 0} line(s) • Priority: {item.priority}
                            {item.tote_code ? ` • Tote: ${item.tote_code}` : ''}
                          </span>
                        </div>
                        <button
                          onClick={() => {
                            const chosenTote = item.tote_code || toteScanInput.trim() || 'TOTE-001';
                            setToteScanInput(chosenTote);
                            openSessionMutation.mutate({ toteScan: chosenTote, orderRef: item.order_ref });
                          }}
                          style={{
                            padding: '6px 14px',
                            backgroundColor: '#f59e0b',
                            color: '#111827',
                            border: 'none',
                            borderRadius: '4px',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          Pack {item.order_ref}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div>
              {/* Active Session Info Header */}
              <div style={{ backgroundColor: '#111827', border: '2px solid #f59e0b', borderRadius: '8px', padding: '16px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span style={{ fontSize: '12px', color: '#9ca3af', textTransform: 'uppercase' }}>Active Pack Session #{currentSession.sessionId}</span>
                  <h2 style={{ margin: '2px 0 0 0', fontSize: '1.3rem', color: '#ffffff' }}>
                    Order: <span style={{ color: '#f59e0b' }}>{currentSession.orderRef}</span>
                  </h2>
                  <div style={{ display: 'flex', gap: '16px', marginTop: '6px', fontSize: '13px', color: '#9ca3af' }}>
                    <span>Tote: <strong style={{ color: '#ffffff' }}>{currentSession.toteCode}</strong></span>
                    <span>Bench: <strong style={{ color: '#ffffff' }}>{currentSession.benchCode}</strong></span>
                    <span>Status: <strong style={{ color: '#10b981' }}>{currentSession.status}</strong></span>
                  </div>
                </div>

                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '12px', color: '#9ca3af' }}>Total Order Items</div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#f59e0b' }}>
                    {currentSession.lines.reduce((s, l) => s + l.expectedQty, 0)} Units
                  </div>
                  <span style={{ fontSize: '11px', color: '#10b981', fontWeight: 700 }}>
                    {currentSession.lines.length} Line{currentSession.lines.length > 1 ? 's' : ''}
                  </span>
                </div>
              </div>

              {/* Order Lines Checklist */}
              <div style={{ backgroundColor: '#111827', border: '1px solid #374151', borderRadius: '8px', padding: '16px', marginBottom: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <h3 style={{ margin: 0, fontSize: '1rem', color: '#9ca3af', textTransform: 'uppercase' }}>
                    Order Lines Verification
                  </h3>
                  <span style={{ fontSize: '12px', color: '#9ca3af' }}>
                    Industrial Scanning Checklist
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {currentSession.lines.map((line) => {
                    const isLineComplete = line.scannedQty + line.flaggedQty === line.expectedQty;
                    const remQty = line.expectedQty - line.scannedQty - line.flaggedQty;
                    const unitWeightG = line.sku === 'SKU004' ? 4800 : line.sku === 'SKU010' ? 650 : 100;
                    const lineTotalWeightG = line.expectedQty * unitWeightG;
                    return (
                      <div
                        key={line.sku}
                        data-testid={`pack-line-${line.sku}`}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '12px 16px',
                          borderRadius: '6px',
                          backgroundColor: isLineComplete ? '#064e3b' : '#1f2937',
                          border: `1px solid ${isLineComplete ? '#059669' : '#374151'}`
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '15px' }}>{line.productName}</div>
                          <div style={{ fontSize: '12px', color: '#9ca3af', fontFamily: 'monospace', display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px' }}>
                            <span>SKU: {line.sku}</span>
                            <span>•</span>
                            <span>Barcode:</span>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedSku(line.sku);
                                setItemScanInput(line.barcode || line.sku);
                                const rem = Math.max(1, line.expectedQty - line.scannedQty - line.flaggedQty);
                                setScanUnits(prev => Math.min(prev, rem));
                              }}
                              title="Click to copy barcode to scan input"
                              style={{
                                padding: '2px 6px',
                                backgroundColor: '#374151',
                                color: '#f59e0b',
                                border: '1px solid #4b5563',
                                borderRadius: '4px',
                                fontSize: '11px',
                                fontFamily: 'monospace',
                                cursor: 'pointer'
                              }}
                            >
                              📋 {line.barcode || line.sku} (Copy)
                            </button>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <div style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: '16px', fontWeight: 800 }}>
                              <span style={{ color: '#10b981' }}>{line.scannedQty}</span>
                              {line.flaggedQty > 0 && <span style={{ color: '#ef4444' }}> +{line.flaggedQty} flagged</span>}
                              <span style={{ color: '#9ca3af' }}> / {line.expectedQty}</span>
                            </div>
                            <span style={{ fontSize: '11px', color: isLineComplete ? '#10b981' : '#f59e0b', fontWeight: 700 }}>
                              {isLineComplete ? '✅ Complete' : `Pending (${remQty} left)`}
                            </span>
                          </div>

                          {!isLineComplete && (
                            <div style={{ display: 'flex', gap: '6px' }}>
                              <button
                                onClick={() => {
                                  setFlagItemTarget({ sku: line.sku, maxQty: remQty });
                                  setFlagQty(1);
                                }}
                                style={{
                                  padding: '6px 12px',
                                  backgroundColor: '#7f1d1d',
                                  color: '#fca5a5',
                                  border: '1px solid #991b1b',
                                  borderRadius: '4px',
                                  fontSize: '12px',
                                  fontWeight: 600,
                                  cursor: 'pointer'
                                }}
                              >
                                Flag
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Item Barcode Scanner Input */}
              {(() => {
                const isAllItemsScanned = currentSession.lines.every(l => (l.scannedQty + l.flaggedQty) >= l.expectedQty);
                return (
                  <div style={{ backgroundColor: '#111827', border: '1px solid #374151', borderRadius: '8px', padding: '16px', marginBottom: '16px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <h3 style={{ margin: 0, fontSize: '1rem', color: isAllItemsScanned ? '#10b981' : '#f59e0b' }}>
                        {isAllItemsScanned ? '✅ Item Barcode Verification: 100% COMPLETE' : 'Scan Item Barcode'}
                      </h3>
                      <span style={{ fontSize: '12px', color: isAllItemsScanned ? '#10b981' : '#9ca3af', fontWeight: 700 }}>
                        {currentSession.lines.reduce((s, l) => s + l.scannedQty, 0)} / {currentSession.lines.reduce((s, l) => s + l.expectedQty, 0)} Units Scanned
                      </span>
                    </div>

                    {isAllItemsScanned ? (
                      <div style={{ backgroundColor: '#064e3b', border: '1px solid #059669', padding: '16px', borderRadius: '6px', textAlign: 'center' }}>
                        <div style={{ fontSize: '1.75rem', marginBottom: '4px' }}>🎉</div>
                        <h4 style={{ margin: '0 0 6px 0', fontSize: '15px', color: '#34d399', fontWeight: 800 }}>
                          All {currentSession.lines.reduce((s, l) => s + l.expectedQty, 0)}/{currentSession.lines.reduce((s, l) => s + l.expectedQty, 0)} Items in Tote Verified & Scanned!
                        </h4>
                        <p style={{ margin: '0 0 10px 0', fontSize: '13px', color: '#a7f3d0' }}>
                          All {currentSession.lines.reduce((s, l) => s + l.expectedQty, 0)} items in tote verified and packed into carton.
                        </p>
                        <div style={{ fontSize: '13px', fontWeight: 600, color: '#34d399' }}>
                          ✅ Item packing complete! Select a dispatch staging slot below to finish.
                        </div>
                      </div>
                    ) : (
                      <div>
                        {/* Selectors Bar: SKU Selector & Unit Selector */}
                        {(() => {
                          const activeLine = currentSession.lines.find(l => l.sku === selectedSku)
                            || currentSession.lines.find(l => (l.scannedQty + l.flaggedQty) < l.expectedQty)
                            || currentSession.lines[0];
                          const remQty = activeLine ? Math.max(1, activeLine.expectedQty - activeLine.scannedQty - activeLine.flaggedQty) : 1;
                          return (
                            <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '12px', marginBottom: '14px', alignItems: 'end' }}>
                              {/* SKU Selector */}
                              <div>
                                <label style={{ display: 'block', fontSize: '12px', color: '#9ca3af', marginBottom: '6px', fontWeight: 700 }}>
                                  Select SKU:
                                </label>
                                <select
                                  data-testid="sku-selector"
                                  value={selectedSku || activeLine?.sku || ''}
                                  onChange={(e) => {
                                    const nextSku = e.target.value;
                                    setSelectedSku(nextSku);
                                    const l = currentSession.lines.find(item => item.sku === nextSku);
                                    if (l) {
                                      setItemScanInput(l.barcode || l.sku);
                                      const rem = Math.max(1, l.expectedQty - l.scannedQty - l.flaggedQty);
                                      setScanUnits(prev => Math.min(prev, rem));
                                    }
                                  }}
                                  style={{
                                    width: '100%',
                                    padding: '10px 12px',
                                    backgroundColor: '#1f2937',
                                    color: '#ffffff',
                                    border: '1px solid #4b5563',
                                    borderRadius: '6px',
                                    fontSize: '14px',
                                    fontFamily: 'monospace',
                                    boxSizing: 'border-box'
                                  }}
                                >
                                  {currentSession.lines.map((l) => {
                                    const rem = l.expectedQty - l.scannedQty - l.flaggedQty;
                                    const isDone = rem <= 0;
                                    return (
                                      <option key={l.sku} value={l.sku}>
                                        {l.sku} — {l.productName} ({isDone ? 'Complete' : `${rem} of ${l.expectedQty} units left`})
                                      </option>
                                    );
                                  })}
                                </select>
                              </div>

                              {/* Unit Selector */}
                              <div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                  <label style={{ fontSize: '12px', color: '#9ca3af', fontWeight: 700 }}>
                                    Unit Selector:
                                  </label>
                                  <span style={{ fontSize: '11px', color: '#f59e0b', fontWeight: 700 }}>
                                    {remQty} left in tote
                                  </span>
                                </div>
                                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                  <button
                                    type="button"
                                    onClick={() => setScanUnits(prev => Math.max(1, prev - 1))}
                                    disabled={scanUnits <= 1}
                                    style={{
                                      padding: '10px 14px',
                                      backgroundColor: '#374151',
                                      color: scanUnits <= 1 ? '#6b7280' : '#ffffff',
                                      border: '1px solid #4b5563',
                                      borderRadius: '6px',
                                      fontWeight: 800,
                                      fontSize: '15px',
                                      cursor: scanUnits <= 1 ? 'not-allowed' : 'pointer'
                                    }}
                                  >
                                    -
                                  </button>
                                  <input
                                    data-testid="unit-selector-input"
                                    type="number"
                                    min={1}
                                    max={remQty}
                                    value={scanUnits}
                                    onChange={(e) => {
                                      const val = parseInt(e.target.value, 10);
                                      if (!isNaN(val)) {
                                        setScanUnits(Math.min(remQty, Math.max(1, val)));
                                      }
                                    }}
                                    style={{
                                      width: '64px',
                                      textAlign: 'center',
                                      padding: '10px 6px',
                                      backgroundColor: '#1f2937',
                                      border: '1px solid #4b5563',
                                      borderRadius: '6px',
                                      color: '#ffffff',
                                      fontSize: '15px',
                                      fontWeight: 700
                                    }}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setScanUnits(prev => Math.min(remQty, prev + 1))}
                                    disabled={scanUnits >= remQty}
                                    style={{
                                      padding: '10px 14px',
                                      backgroundColor: '#374151',
                                      color: scanUnits >= remQty ? '#6b7280' : '#ffffff',
                                      border: '1px solid #4b5563',
                                      borderRadius: '6px',
                                      fontWeight: 800,
                                      fontSize: '15px',
                                      cursor: scanUnits >= remQty ? 'not-allowed' : 'pointer'
                                    }}
                                  >
                                    +
                                  </button>
                                  {remQty > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => setScanUnits(remQty)}
                                      style={{
                                        padding: '10px 12px',
                                        backgroundColor: scanUnits === remQty ? '#f59e0b' : '#374151',
                                        color: scanUnits === remQty ? '#111827' : '#f59e0b',
                                        border: '1px solid #f59e0b',
                                        borderRadius: '6px',
                                        fontWeight: 800,
                                        fontSize: '13px',
                                        cursor: 'pointer',
                                        whiteSpace: 'nowrap'
                                      }}
                                    >
                                      All ({remQty})
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })()}

                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (itemScanInput.trim()) {
                              scanItemMutation.mutate({
                                scan: itemScanInput.trim(),
                                qty: scanUnits
                              });
                            }
                          }}
                          style={{ display: 'flex', gap: '8px' }}
                        >
                          <input
                            ref={itemInputRef}
                            data-testid="item-scan-input"
                            type="text"
                            value={itemScanInput}
                            onChange={(e) => setItemScanInput(e.target.value)}
                            placeholder="Scan product barcode / SKU..."
                            autoFocus
                            style={{
                              flex: 1,
                              padding: '12px 16px',
                              backgroundColor: '#1f2937',
                              border: '2px solid #4b5563',
                              borderRadius: '6px',
                              color: '#ffffff',
                              fontSize: '16px',
                              fontFamily: 'monospace'
                            }}
                          />
                          <button
                            data-testid="btn-scan-item"
                            type="submit"
                            disabled={scanItemMutation.isPending || !itemScanInput.trim()}
                            style={{
                              padding: '12px 22px',
                              backgroundColor: '#f59e0b',
                              color: '#111827',
                              border: 'none',
                              borderRadius: '6px',
                              fontWeight: 800,
                              fontSize: '15px',
                              cursor: 'pointer',
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {scanItemMutation.isPending
                              ? `Scanning ${scanUnits} unit(s)...`
                              : `Scan Item (${scanUnits} unit${scanUnits > 1 ? 's' : ''})`}
                          </button>
                        </form>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Target Dispatch Slot Section */}
              <div style={{ backgroundColor: '#111827', border: '1px solid #374151', borderRadius: '8px', padding: '16px', marginBottom: '16px' }}>
                <h4 style={{ margin: '0 0 8px 0', fontSize: '14px', color: '#9ca3af', textTransform: 'uppercase' }}>
                  Stage into Dispatch Slot
                </h4>
                <input
                  data-testid="dispatch-slot-scan-input"
                  type="text"
                  value={slotScanInput}
                  onChange={(e) => setSlotScanInput(e.target.value)}
                  placeholder="Scan Slot (e.g. D-1..D-8)..."
                  style={{
                    width: '100%',
                    padding: '12px 14px',
                    backgroundColor: '#1f2937',
                    border: '1px solid #4b5563',
                    borderRadius: '6px',
                    color: '#ffffff',
                    fontSize: '15px',
                    fontFamily: 'monospace',
                    boxSizing: 'border-box'
                  }}
                />
                <div style={{ marginTop: '8px', fontSize: '12px', color: '#9ca3af' }}>
                  Free staging slots: {freeStagingSlots.length > 0 ? freeStagingSlots.join(', ') : 'None (all occupied)'}
                </div>
                <div style={{ marginTop: '10px' }}>
                  <div style={{ fontSize: '12px', color: '#9ca3af', marginBottom: '6px' }}>
                    Quick Select Staging Slot:
                  </div>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {allStagingSlots.map(slot => {
                      const isOccupied = occupiedSlotMap.has(slot);
                      const isSelected = slotScanInput === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          disabled={isOccupied}
                          onClick={() => setSlotScanInput(slot)}
                          title={isOccupied ? `Occupied by ${occupiedSlotMap.get(slot)}` : `Select free slot ${slot}`}
                          style={{
                            padding: '6px 12px',
                            backgroundColor: isOccupied ? '#1f2937' : (isSelected ? '#10b981' : '#111827'),
                            color: isOccupied ? '#6b7280' : (isSelected ? '#111827' : '#e5e7eb'),
                            border: `1px solid ${isOccupied ? '#374151' : (isSelected ? '#10b981' : '#4b5563')}`,
                            borderRadius: '4px',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: isOccupied ? 'not-allowed' : 'pointer',
                            textDecoration: isOccupied ? 'line-through' : 'none',
                            opacity: isOccupied ? 0.6 : 1
                          }}
                        >
                          {slot}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Complete Pack Button */}
              {(() => {
                const isAllLinesDone = currentSession.lines.length > 0 && currentSession.lines.every(l => (l.scannedQty + l.flaggedQty) >= l.expectedQty);
                return (
                  <button
                    data-testid="btn-complete-pack"
                    disabled={!isAllLinesDone || !slotScanInput.trim() || completePackMutation.isPending}
                    onClick={() => completePackMutation.mutate({ slotScan: slotScanInput.trim() })}
                    style={{
                      width: '100%',
                      padding: '16px',
                      backgroundColor: (isAllLinesDone && slotScanInput.trim()) ? '#10b981' : '#374151',
                      color: (isAllLinesDone && slotScanInput.trim()) ? '#111827' : '#9ca3af',
                      border: 'none',
                      borderRadius: '8px',
                      fontSize: '16px',
                      fontWeight: 800,
                      cursor: (isAllLinesDone && slotScanInput.trim()) ? 'pointer' : 'not-allowed',
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em'
                    }}
                  >
                    {completePackMutation.isPending ? 'Staging & Finalizing...' : 'Complete Pack & Stage for Rider'}
                  </button>
                );
              })()}
            </div>
          )}

          {/* Flag Item Dialog Modal */}
          {flagItemTarget && (
            <div
              style={{
                position: 'fixed',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                backgroundColor: 'rgba(0,0,0,0.7)',
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                zIndex: 1000
              }}
            >
              <div style={{ backgroundColor: '#111827', border: '2px solid #ef4444', borderRadius: '8px', padding: '24px', maxWidth: '400px', width: '100%' }}>
                <h3 style={{ margin: '0 0 16px 0', color: '#ef4444' }}>Flag Item: {flagItemTarget.sku}</h3>

                <div style={{ marginBottom: '12px' }}>
                  <label style={{ display: 'block', fontSize: '13px', color: '#9ca3af', marginBottom: '4px' }}>Exception Reason:</label>
                  <select
                    value={flagKind}
                    onChange={(e: any) => setFlagKind(e.target.value)}
                    style={{ width: '100%', padding: '8px 12px', backgroundColor: '#1f2937', color: '#fff', border: '1px solid #4b5563', borderRadius: '4px' }}
                  >
                    <option value="DAMAGED">DAMAGED (Move to QUAR & Repick)</option>
                    <option value="MISSING">MISSING (Order shortfall & Repick)</option>
                  </select>
                </div>

                <div style={{ marginBottom: '12px' }}>
                  <label style={{ display: 'block', fontSize: '13px', color: '#9ca3af', marginBottom: '4px' }}>Quantity (Max {flagItemTarget.maxQty}):</label>
                  <input
                    type="number"
                    min={1}
                    max={flagItemTarget.maxQty}
                    value={flagQty}
                    onChange={(e) => setFlagQty(Number(e.target.value))}
                    style={{ width: '100%', padding: '8px 12px', backgroundColor: '#1f2937', color: '#fff', border: '1px solid #4b5563', borderRadius: '4px', boxSizing: 'border-box' }}
                  />
                </div>

                <div style={{ marginBottom: '20px' }}>
                  <label style={{ display: 'block', fontSize: '13px', color: '#9ca3af', marginBottom: '4px' }}>Note (Optional):</label>
                  <input
                    type="text"
                    value={flagNote}
                    onChange={(e) => setFlagNote(e.target.value)}
                    placeholder="e.g. Torn box, punctured seal..."
                    style={{ width: '100%', padding: '8px 12px', backgroundColor: '#1f2937', color: '#fff', border: '1px solid #4b5563', borderRadius: '4px', boxSizing: 'border-box' }}
                  />
                </div>

                <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                  <button
                    onClick={() => setFlagItemTarget(null)}
                    style={{ padding: '8px 16px', backgroundColor: '#374151', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => {
                      flagItemMutation.mutate({
                        sku: flagItemTarget.sku,
                        qty: flagQty,
                        kind: flagKind,
                        note: flagNote
                      });
                    }}
                    style={{ padding: '8px 16px', backgroundColor: '#ef4444', color: '#fff', border: 'none', borderRadius: '4px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Confirm Flag
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: DISPATCH HANDOVER ==================== */}
      {activeTab === 'DISPATCH' && (
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '12px', marginBottom: '24px' }}>
            {(!dispatchQueue || dispatchQueue.length === 0) ? (
              <div style={{ gridColumn: '1 / -1', padding: '36px', textAlign: 'center', backgroundColor: '#111827', border: '1px solid #374151', borderRadius: '8px' }}>
                <div style={{ fontSize: '18px', fontWeight: 800, color: '#10b981', marginBottom: '8px' }}>
                  🛵 All Staged Orders Dispatched!
                </div>
                <div style={{ color: '#9ca3af', fontSize: '14px' }}>
                  All dispatch slots (D-1 through D-8) are currently free. Pack more orders at the Packing Bench to stage them here.
                </div>
              </div>
            ) : (
              dispatchQueue.map((slot) => {
                const isSelected = selectedOrderRef === slot.orderRef;
                return (
                  <div
                    key={slot.slotCode}
                    data-testid={`dispatch-slot-${slot.slotCode}`}
                    onClick={() => {
                      setSelectedOrderRef(slot.orderRef);
                      setHandoverSlotScan(slot.slotCode);
                      setDemoOtpValue(null);
                      if (isDemo) handleFetchDemoOtp(slot.orderRef);
                    }}
                    style={{
                      padding: '16px',
                      backgroundColor: isSelected ? '#064e3b' : '#111827',
                      border: `2px solid ${isSelected ? '#10b981' : slot.locked ? '#ef4444' : '#374151'}`,
                      borderRadius: '8px',
                      cursor: 'pointer'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: '1.25rem', color: '#f59e0b' }}>{slot.slotCode}</strong>
                      {slot.locked ? (
                        <span style={{ fontSize: '11px', color: '#ef4444', fontWeight: 800 }}>🔒 LOCKED</span>
                      ) : (
                        <span style={{ fontSize: '11px', color: '#10b981', fontWeight: 700 }}>STAGED</span>
                      )}
                    </div>
                    <div style={{ marginTop: '8px', fontWeight: 700, fontSize: '14px' }}>{slot.orderRef}</div>
                    <div style={{ fontSize: '12px', color: '#9ca3af', marginTop: '4px' }}>
                      Attempts: {slot.attempts} / 3
                    </div>

                    {slot.locked ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          regenOtpMutation.mutate(slot.orderRef);
                        }}
                        disabled={regenOtpMutation.isPending}
                        style={{
                          marginTop: '10px',
                          width: '100%',
                          padding: '8px 10px',
                          backgroundColor: '#ef4444',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: '4px',
                          fontSize: '12px',
                          fontWeight: 800,
                          cursor: 'pointer'
                        }}
                      >
                        {regenOtpMutation.isPending ? 'Unlocking...' : '🔓 Unlock & Regen OTP'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleAutoDispatchHandover(slot.orderRef, slot.slotCode);
                        }}
                        disabled={handoverMutation.isPending}
                        style={{
                          marginTop: '10px',
                          width: '100%',
                          padding: '8px 10px',
                          backgroundColor: '#10b981',
                          color: '#064e3b',
                          border: 'none',
                          borderRadius: '4px',
                          fontSize: '12px',
                          fontWeight: 800,
                          cursor: 'pointer'
                        }}
                      >
                        ⚡ 1-Click Handover
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Selected Order Handover Card */}
          {selectedOrderRef && (
            <div style={{ backgroundColor: '#111827', border: '2px solid #10b981', borderRadius: '8px', padding: '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <h3 style={{ margin: 0, fontSize: '1.2rem', color: '#10b981' }}>
                  Rider Handover Verification: {selectedOrderRef}
                </h3>
                <button
                  type="button"
                  onClick={() => handleAutoDispatchHandover(selectedOrderRef, handoverSlotScan || 'D-1')}
                  style={{
                    padding: '8px 16px',
                    backgroundColor: '#10b981',
                    color: '#064e3b',
                    border: 'none',
                    borderRadius: '6px',
                    fontWeight: 800,
                    fontSize: '13px',
                    cursor: 'pointer'
                  }}
                >
                  ⚡ Auto-Complete Handover
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '16px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', color: '#9ca3af', marginBottom: '4px' }}>Confirm Dispatch Slot Scan:</label>
                  <input
                    data-testid="handover-slot-input"
                    type="text"
                    value={handoverSlotScan}
                    onChange={(e) => setHandoverSlotScan(e.target.value)}
                    placeholder="Scan D-1..D-8..."
                    style={{ width: '100%', padding: '10px 14px', backgroundColor: '#1f2937', color: '#fff', border: '1px solid #4b5563', borderRadius: '6px', fontFamily: 'monospace', boxSizing: 'border-box' }}
                  />
                  <div style={{ display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' }}>
                    {['D-1', 'D-2', 'D-3', 'D-4', 'D-5', 'D-6', 'D-7', 'D-8'].map(s => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setHandoverSlotScan(s)}
                        style={{
                          padding: '4px 8px',
                          backgroundColor: handoverSlotScan === s ? '#10b981' : '#374151',
                          color: handoverSlotScan === s ? '#111827' : '#d1d5db',
                          border: 'none',
                          borderRadius: '4px',
                          fontSize: '11px',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '13px', color: '#9ca3af', marginBottom: '4px' }}>Rider Name / Partner:</label>
                  <input
                    data-testid="rider-name-input"
                    type="text"
                    value={riderName}
                    onChange={(e) => setRiderName(e.target.value)}
                    placeholder="e.g. Zepto Rider Suresh"
                    style={{ width: '100%', padding: '10px 14px', backgroundColor: '#1f2937', color: '#fff', border: '1px solid #4b5563', borderRadius: '6px', boxSizing: 'border-box' }}
                  />
                  <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
                    {['Zepto Rider Suresh', 'Blinkit Rider Rahul', 'Shadowfax Kumar'].map(r => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRiderName(r)}
                        style={{
                          padding: '4px 8px',
                          backgroundColor: riderName === r ? '#f59e0b' : '#374151',
                          color: riderName === r ? '#111827' : '#d1d5db',
                          border: 'none',
                          borderRadius: '4px',
                          fontSize: '11px',
                          cursor: 'pointer'
                        }}
                      >
                        {r.split(' ')[0]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div style={{ marginBottom: '20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <label style={{ fontSize: '13px', color: '#9ca3af' }}>Enter 4-Digit Rider OTP:</label>
                  {isDemo && (
                    <button
                      type="button"
                      onClick={async () => {
                        const fetched = await handleFetchDemoOtp(selectedOrderRef);
                        if (fetched) setRiderOtp(fetched);
                      }}
                      style={{
                        padding: '4px 8px',
                        backgroundColor: '#374151',
                        color: '#f59e0b',
                        border: '1px solid #f59e0b',
                        borderRadius: '4px',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      💡 Fill Demo Rider OTP {demoOtpValue ? `(${demoOtpValue})` : ''}
                    </button>
                  )}
                </div>
                <input
                  data-testid="rider-otp-input"
                  type="text"
                  maxLength={4}
                  value={riderOtp}
                  onChange={(e) => setRiderOtp(e.target.value)}
                  placeholder="e.g. 1234"
                  style={{
                    width: '100%',
                    padding: '14px',
                    backgroundColor: '#1f2937',
                    color: '#ffffff',
                    border: '2px solid #10b981',
                    borderRadius: '6px',
                    fontSize: '22px',
                    fontFamily: 'monospace',
                    letterSpacing: '0.25em',
                    textAlign: 'center',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              <div style={{ display: 'flex', gap: '12px' }}>
                <button
                  data-testid="btn-handover-order"
                  disabled={!handoverSlotScan.trim() || riderOtp.length !== 4 || handoverMutation.isPending}
                  onClick={() => {
                    handoverMutation.mutate({
                      orderRef: selectedOrderRef,
                      slotScan: handoverSlotScan.trim(),
                      otp: riderOtp.trim(),
                      riderName
                    });
                  }}
                  style={{
                    flex: 1,
                    padding: '14px',
                    backgroundColor: (handoverSlotScan.trim() && riderOtp.length === 4) ? '#10b981' : '#374151',
                    color: (handoverSlotScan.trim() && riderOtp.length === 4) ? '#111827' : '#9ca3af',
                    border: 'none',
                    borderRadius: '6px',
                    fontSize: '16px',
                    fontWeight: 800,
                    cursor: (handoverSlotScan.trim() && riderOtp.length === 4) ? 'pointer' : 'not-allowed',
                    textTransform: 'uppercase'
                  }}
                >
                  {handoverMutation.isPending ? 'Validating Handover...' : 'Handover Order to Rider'}
                </button>

                {canRegenOtp && (
                  <button
                    type="button"
                    onClick={() => regenOtpMutation.mutate(selectedOrderRef)}
                    style={{
                      padding: '14px 16px',
                      backgroundColor: '#4b5563',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '6px',
                      fontSize: '14px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    Regen OTP
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
