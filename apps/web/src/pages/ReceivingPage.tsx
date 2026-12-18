import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { useCan } from '../hooks/useCan.js';
import { ProductLabel } from '../components/ProductLabel.js';
import { StatusBadge } from '../components/StatusBadge.js';
import { AllocationModal } from '../components/AllocationModal.js';
import { LabelPrintModal } from '../components/LabelPrintModal.js';

interface ProductItem {
  sku: string;
  name: string;
  category: string;
  storage_class: string;
  max_receive_qty: number;
}

interface PutawayItem {
  id: number;
  ref: string;
  receipt_ref: string;
  receipt_line_id: number;
  sku: string;
  product_name: string;
  qty: number;
  source: string;
  dest_shelf: string;
  dest_bin: string;
  selection_mode: 'RECOMMENDED' | 'MANUAL';
  movement_ref: string;
  performed_by: string;
  status: string;
  created_at: string;
  receipt_status: string;
}

interface IntakeLine {
  sku: string;
  name: string;
  category: string;
  storage_class: string;
  max_receive_qty: number;
  qty: number;
  damaged_qty: number;
  lot_code: string;
  mfg_date: string;
  expiry_date: string;
  qc_status: 'PASSED' | 'REJECTED' | 'PENDING_INSPECTION';
  discrepancy_reason: string;
}

interface StagedLineItem {
  line_id: number;
  receipt_ref: string;
  sku: string;
  product_name: string;
  category: string;
  storage_class: string;
  qty_received: number;
  qty_put_away: number;
  qty_staged: number;
  received_at: string;
}

interface ReceiptSummary {
  id: number;
  ref: string;
  status: string;
  supplier: string | null;
  reference_no: string | null;
  po_ref?: string | null;
  notes: string | null;
  received_at: string;
  received_by_name: string;
  line_count: number;
  total_units: number;
}

interface ReceiptDetail {
  ref: string;
  status: string;
  supplier: string | null;
  reference_no: string | null;
  po_ref?: string | null;
  notes: string | null;
  received_at: string;
  received_by: { id: number; name: string };
  lines: Array<{
    line_id: number;
    line_no: number;
    sku: string;
    product_name: string;
    category: string;
    storage_class: string;
    qty_received: number;
    qty_put_away: number;
    qty_staged: number;
    movement_ref: string;
    lot_code?: string | null;
    mfg_date?: string | null;
    expiry_date?: string | null;
    qc_status?: string | null;
    damaged_qty?: number;
    discrepancy_reason?: string | null;
  }>;
  audit_log: Array<{
    id: number;
    occurred_at: string;
    action: string;
    actor_name: string | null;
    details_json: string;
  }>;
}

interface PurchaseOrderLine {
  id?: number;
  line_no?: number;
  sku: string;
  product_name?: string;
  expected_qty: number;
  received_qty?: number;
  damaged_qty?: number;
  unit_price_paise?: number | null;
  status?: string;
}

interface PurchaseOrder {
  id: number;
  ref: string;
  supplier: string;
  status: string;
  notes: string | null;
  created_at: string;
  line_count?: number;
  total_expected_qty?: number;
  total_received_qty?: number;
  total_damaged_qty?: number;
  lines?: PurchaseOrderLine[];
}

interface QuarantineStockItem {
  sku: string;
  product_name: string;
  lot_id: string;
  lot_code: string | null;
  expiry_date: string | null;
  supplier: string | null;
  qty: number;
}

interface RtvRecord {
  id: number;
  ref: string;
  supplier: string;
  sku: string;
  product_name?: string;
  lot_id: string;
  qty: number;
  reason: string;
  reason_code: string | null;
  movement_ref: string | null;
  created_by_name?: string | null;
  created_at: string;
}

export const ReceivingPage: React.FC = () => {
  const canReceive = useCan('inbound:receive');
  const canCreatePo = useCan('po:create');
  const [activeTab, setActiveTab] = useState<'pos' | 'new' | 'rtv' | 'staged' | 'receipts' | 'putaways'>(
    canReceive ? 'new' : 'pos'
  );
  const queryClient = useQueryClient();

  // Intake Form State
  const [selectedPoRef, setSelectedPoRef] = useState<string>('');
  const [supplier, setSupplier] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [receivedAt, setReceivedAt] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<IntakeLine[]>([]);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => `rcv-${Date.now()}-${Math.random().toString(36).slice(2)}`);

  // Product Picker Line State
  const [productSearch, setProductSearch] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<ProductItem | null>(null);
  const [lineQty, setLineQty] = useState<string>('1');
  const [lineDamagedQty, setLineDamagedQty] = useState<string>('0');
  const [lineLotCode, setLineLotCode] = useState<string>('');
  const [lineMfgDate, setLineMfgDate] = useState<string>('');
  const [lineExpiryDate, setLineExpiryDate] = useState<string>('');
  const [lineQcStatus, setLineQcStatus] = useState<'PASSED' | 'REJECTED' | 'PENDING_INSPECTION'>('PASSED');
  const [lineDiscrepancyReason, setLineDiscrepancyReason] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [successReceipt, setSuccessReceipt] = useState<string | null>(null);

  // PO Tab state
  const [poFilter, setPoFilter] = useState<string>('');
  const [showCreatePoModal, setShowCreatePoModal] = useState(false);
  const [selectedPoDetail, setSelectedPoDetail] = useState<PurchaseOrder | null>(null);
  const [newPoSupplier, setNewPoSupplier] = useState('');
  const [newPoNotes, setNewPoNotes] = useState('');
  const [newPoLines, setNewPoLines] = useState<Array<{ sku: string; expected_qty: number; unit_price_paise?: number }>>([]);
  const [poLineSku, setPoLineSku] = useState('');
  const [poLineQty, setPoLineQty] = useState('10');
  const [poLinePrice, setPoLinePrice] = useState('15000');
  const [poFormError, setPoFormError] = useState<string | null>(null);

  // RTV Tab state
  const [rtvSupplier, setRtvSupplier] = useState('');
  const [rtvSku, setRtvSku] = useState('');
  const [rtvLotId, setRtvLotId] = useState('');
  const [rtvQty, setRtvQty] = useState('1');
  const [rtvReasonCode, setRtvReasonCode] = useState('DAMAGED');
  const [rtvReason, setRtvReason] = useState('');
  const [rtvFormError, setRtvFormError] = useState<string | null>(null);
  const [rtvSuccessMsg, setRtvSuccessMsg] = useState<string | null>(null);

  // Receipts tab state
  const [receiptsSearch, setReceiptsSearch] = useState('');
  const [selectedReceiptRef, setSelectedReceiptRef] = useState<string | null>(null);
  const [selectedLineForAlloc, setSelectedLineForAlloc] = useState<StagedLineItem | null>(null);

  // Label print modal state
  const [labelModalOpen, setLabelModalOpen] = useState(false);
  const [printReceiptRef, setPrintReceiptRef] = useState('');

  // Queries
  const cleanedSearch = React.useMemo(() => {
    const raw = productSearch.trim();
    if (!raw) return '';
    const skuMatch = raw.match(/\b(SKU\d{3,})\b/i);
    if (skuMatch) return skuMatch[1];
    return raw.split(/[-–—(]/)[0].trim();
  }, [productSearch]);

  const { data: searchProducts } = useQuery<{ items: ProductItem[] }>({
    queryKey: ['products', 'search', cleanedSearch],
    queryFn: () => apiFetch(`/api/products?search=${encodeURIComponent(cleanedSearch)}&limit=10`),
    enabled: cleanedSearch.length > 0
  });

  const { data: allProductsData } = useQuery<{ items: ProductItem[] }>({
    queryKey: ['products', 'all'],
    queryFn: () => apiFetch('/api/products?page_size=100')
  });

  const { data: openPos } = useQuery<PurchaseOrder[]>({
    queryKey: ['purchase-orders', 'open'],
    queryFn: () => apiFetch('/api/purchase-orders?status=OPEN,PARTIAL'),
    enabled: activeTab === 'new' || activeTab === 'pos'
  });

  const { data: allPos, isLoading: posLoading } = useQuery<PurchaseOrder[]>({
    queryKey: ['purchase-orders', 'all', poFilter],
    queryFn: () => apiFetch(`/api/purchase-orders${poFilter ? `?status=${poFilter}` : ''}`),
    enabled: activeTab === 'pos'
  });

  const { data: activePoDetail } = useQuery<PurchaseOrder>({
    queryKey: ['purchase-orders', 'detail', selectedPoRef],
    queryFn: () => apiFetch(`/api/purchase-orders/${encodeURIComponent(selectedPoRef)}`),
    enabled: Boolean(selectedPoRef)
  });

  const { data: quarantineStock, isLoading: quarLoading } = useQuery<QuarantineStockItem[]>({
    queryKey: ['rtv', 'quarantine'],
    queryFn: () => apiFetch('/api/rtv/quarantine'),
    enabled: activeTab === 'rtv'
  });

  const { data: rtvRecords, isLoading: rtvLoading } = useQuery<RtvRecord[]>({
    queryKey: ['rtv', 'records'],
    queryFn: () => apiFetch('/api/rtv'),
    enabled: activeTab === 'rtv'
  });

  const { data: stagedLines, isLoading: stagedLoading } = useQuery<StagedLineItem[]>({
    queryKey: ['receipts', 'staged'],
    queryFn: () => apiFetch('/api/receipts/staged'),
    enabled: activeTab === 'staged'
  });

  const { data: receiptsData, isLoading: receiptsLoading } = useQuery<{ items: ReceiptSummary[] }>({
    queryKey: ['receipts', 'list', receiptsSearch],
    queryFn: () => apiFetch(`/api/receipts?search=${encodeURIComponent(receiptsSearch)}&limit=50`),
    enabled: activeTab === 'receipts'
  });

  const { data: putawaysData, isLoading: putawaysLoading } = useQuery<{ putaways: PutawayItem[] }>({
    queryKey: ['putaways'],
    queryFn: () => apiFetch('/api/putaways'),
    enabled: activeTab === 'putaways'
  });

  const { data: receiptDetail } = useQuery<ReceiptDetail>({
    queryKey: ['receipts', 'detail', selectedReceiptRef],
    queryFn: () => apiFetch(`/api/receipts/${encodeURIComponent(selectedReceiptRef!)}`),
    enabled: Boolean(selectedReceiptRef)
  });

  // PO selection in Dock Receiving
  const handleSelectPo = (poRef: string) => {
    setSelectedPoRef(poRef);
    if (!poRef) return;
    const po = openPos?.find((p) => p.ref === poRef);
    if (po) {
      setSupplier(po.supplier);
      setReferenceNo(po.ref);
    }
  };

  // Create PO Mutation
  const createPoMutation = useMutation({
    mutationFn: async () => {
      if (!newPoSupplier.trim()) throw new Error('Supplier is required');
      if (newPoLines.length === 0) throw new Error('At least one line item is required');
      return apiFetch('/api/purchase-orders', {
        method: 'POST',
        body: JSON.stringify({
          supplier: newPoSupplier.trim(),
          notes: newPoNotes.trim() || undefined,
          lines: newPoLines
        })
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      setShowCreatePoModal(false);
      setNewPoSupplier('');
      setNewPoNotes('');
      setNewPoLines([]);
      setPoFormError(null);
    },
    onError: (err: any) => {
      setPoFormError(err.message || 'Failed to create PO');
    }
  });

  // Execute RTV Mutation
  const rtvMutation = useMutation({
    mutationFn: async () => {
      if (!rtvSupplier.trim()) throw new Error('Supplier is required');
      if (!rtvSku.trim()) throw new Error('SKU is required');
      if (!rtvLotId.trim()) throw new Error('Lot ID is required');
      const qty = parseInt(rtvQty, 10);
      if (isNaN(qty) || qty <= 0) throw new Error('Quantity must be ≥ 1');
      if (!rtvReason.trim()) throw new Error('Reason is required');

      return apiFetch('/api/rtv', {
        method: 'POST',
        body: JSON.stringify({
          supplier: rtvSupplier.trim(),
          sku: rtvSku.trim(),
          lot_id: rtvLotId.trim(),
          qty,
          reason: rtvReason.trim(),
          reason_code: rtvReasonCode
        })
      });
    },
    onSuccess: (data: any) => {
      setRtvSuccessMsg(`Return to Vendor recorded as ${data.ref}`);
      setRtvFormError(null);
      setRtvSku('');
      setRtvLotId('');
      setRtvQty('1');
      setRtvReason('');
      queryClient.invalidateQueries({ queryKey: ['rtv'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err: any) => {
      setRtvFormError(err.message || 'Failed to execute RTV');
    }
  });

  // Submit intake mutation
  const intakeMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        po_ref: selectedPoRef.trim() || undefined,
        supplier: supplier.trim() || undefined,
        reference_no: referenceNo.trim() || undefined,
        notes: notes.trim() || undefined,
        received_at: receivedAt ? new Date(receivedAt).toISOString() : undefined,
        lines: lines.map((l) => ({
          sku: l.sku,
          qty: l.qty,
          damaged_qty: l.damaged_qty || 0,
          lot_code: l.lot_code || undefined,
          mfg_date: l.mfg_date || undefined,
          expiry_date: l.expiry_date || undefined,
          qc_status: l.qc_status,
          discrepancy_reason: l.discrepancy_reason || undefined
        }))
      };

      return apiFetch('/api/receipts', {
        method: 'POST',
        headers: {
          'idempotency-key': idempotencyKey
        },
        body: JSON.stringify(payload)
      });
    },
    onSuccess: (data: any) => {
      setSuccessReceipt(data.ref);
      setFormError(null);
      setLines([]);
      setSelectedPoRef('');
      setSupplier('');
      setReferenceNo('');
      setNotes('');
      setReceivedAt('');
      setSelectedProduct(null);
      setProductSearch('');
      setLineQty('1');
      setLineDamagedQty('0');
      setLineLotCode('');
      setLineMfgDate('');
      setLineExpiryDate('');
      setLineDiscrepancyReason('');
      setIdempotencyKey(`rcv-${Date.now()}-${Math.random().toString(36).slice(2)}`);
      queryClient.invalidateQueries({ queryKey: ['receipts'] });
      queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err: any) => {
      setFormError(err.message || 'Failed to record intake');
    }
  });

  const handleAddLine = () => {
    setFormError(null);
    let prod = selectedProduct;
    if (!prod && searchProducts?.items && searchProducts.items.length > 0) {
      const raw = productSearch.trim();
      const skuMatch = raw.match(/\b(SKU\d{3,})\b/i);
      if (skuMatch) {
        prod = searchProducts.items.find((p) => p.sku.toUpperCase() === skuMatch[1].toUpperCase()) || null;
      }
      if (!prod && searchProducts.items.length === 1) {
        prod = searchProducts.items[0];
      }
    }

    if (!prod) {
      setFormError('Pick a product from the dropdown list (e.g. search "SKU001" or click it)');
      return;
    }

    const qty = parseInt(lineQty, 10);
    const damagedQty = parseInt(lineDamagedQty, 10) || 0;

    if (isNaN(qty) || qty < 0) {
      setFormError('Good quantity must be a whole number ≥ 0');
      return;
    }
    if (isNaN(damagedQty) || damagedQty < 0) {
      setFormError('Damaged quantity must be a whole number ≥ 0');
      return;
    }
    if (qty + damagedQty <= 0) {
      setFormError('Total quantity (good + damaged) must be at least 1');
      return;
    }

    if (lines.some((l) => l.sku.toUpperCase() === prod!.sku.toUpperCase())) {
      setFormError('Product line already added — remove it or edit quantity instead');
      return;
    }

    // Check PO remaining if PO selected
    if (activePoDetail?.lines) {
      const poLine = activePoDetail.lines.find((pl) => pl.sku.toUpperCase() === prod!.sku.toUpperCase());
      if (!poLine) {
        setFormError(`Warning: SKU ${prod.sku} is not listed on PO ${activePoDetail.ref}`);
      } else {
        const remaining = poLine.expected_qty - (poLine.received_qty || 0) - (poLine.damaged_qty || 0);
        if (qty + damagedQty > remaining) {
          setFormError(`Line exceeds remaining PO quantity (${remaining} remaining of ${poLine.expected_qty} expected)`);
          return;
        }
      }
    }

    setLines([
      ...lines,
      {
        sku: prod.sku,
        name: prod.name,
        category: prod.category,
        storage_class: prod.storage_class,
        max_receive_qty: prod.max_receive_qty,
        qty,
        damaged_qty: damagedQty,
        lot_code: lineLotCode.trim(),
        mfg_date: lineMfgDate,
        expiry_date: lineExpiryDate,
        qc_status: lineQcStatus,
        discrepancy_reason: lineDiscrepancyReason.trim()
      }
    ]);

    setSelectedProduct(null);
    setProductSearch('');
    setLineQty('1');
    setLineDamagedQty('0');
    setLineLotCode('');
    setLineMfgDate('');
    setLineExpiryDate('');
    setLineDiscrepancyReason('');
  };

  const handleRemoveLine = (sku: string) => {
    setLines(lines.filter((l) => l.sku !== sku));
  };

  const totalGoodUnits = lines.reduce((acc, l) => acc + l.qty, 0);
  const totalDamagedUnits = lines.reduce((acc, l) => acc + (l.damaged_qty || 0), 0);

  return (
    <div className="m3-page">
      <div className="m3-page-header">
        <div>
          <h1>Inbound & Receiving Management</h1>
          <p className="m3-subtitle">Purchase orders, 3-way match, QC inspection, lot tracking, FEFO, and vendor returns</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="tabs" role="tablist" aria-label="Receiving sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'pos'}
          className={`tab-btn ${activeTab === 'pos' ? 'active' : ''}`}
          onClick={() => setActiveTab('pos')}
          data-testid="tab-purchase-orders"
        >
          Purchase Orders
        </button>
        {canReceive && (
          <>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'new'}
              className={`tab-btn ${activeTab === 'new' ? 'active' : ''}`}
              onClick={() => setActiveTab('new')}
              data-testid="tab-dock-receiving"
            >
              Dock Receiving
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'rtv'}
              className={`tab-btn ${activeTab === 'rtv' ? 'active' : ''}`}
              onClick={() => setActiveTab('rtv')}
              data-testid="tab-rtv"
            >
              Return to Vendor
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'staged'}
              className={`tab-btn ${activeTab === 'staged' ? 'active' : ''}`}
              onClick={() => setActiveTab('staged')}
              data-testid="tab-staged-stock"
            >
              Staged Stock
            </button>
          </>
        )}
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'receipts'}
          className={`tab-btn ${activeTab === 'receipts' ? 'active' : ''}`}
          onClick={() => setActiveTab('receipts')}
          data-testid="tab-receipts"
        >
          Receipts
        </button>
        {canReceive && (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'putaways'}
            className={`tab-btn ${activeTab === 'putaways' ? 'active' : ''}`}
            onClick={() => setActiveTab('putaways')}
            data-testid="tab-putaways"
          >
            Put-aways
          </button>
        )}
      </div>

      {/* Tab 1: Purchase Orders */}
      {activeTab === 'pos' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: 8 }}>
              {['', 'OPEN', 'PARTIAL', 'CLOSED', 'CANCELLED'].map((st) => (
                <button
                  key={st}
                  className={`btn ${poFilter === st ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ fontSize: 13, padding: '4px 10px' }}
                  onClick={() => setPoFilter(st)}
                >
                  {st || 'All Statuses'}
                </button>
              ))}
            </div>
            {canCreatePo ? (
              <button
                className="btn btn-primary"
                onClick={() => setShowCreatePoModal(true)}
                data-testid="btn-create-po"
              >
                + Create Purchase Order
              </button>
            ) : (
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                ℹ️ Only Managers can create new Purchase Orders (switch role to Manager to create).
              </span>
            )}
          </div>

          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>PO Reference</th>
                  <th>Supplier</th>
                  <th>Status</th>
                  <th>Lines</th>
                  <th>Expected</th>
                  <th>Received</th>
                  <th>Damaged</th>
                  <th>Created At</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {posLoading ? (
                  <tr><td colSpan={9} style={{ textAlign: 'center', padding: 20 }}>Loading purchase orders...</td></tr>
                ) : !allPos || allPos.length === 0 ? (
                  <tr><td colSpan={9} style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>No purchase orders found</td></tr>
                ) : (
                  allPos.map((po) => (
                    <tr key={po.id}>
                      <td><strong data-testid={`po-ref-${po.ref}`}>{po.ref}</strong></td>
                      <td>{po.supplier}</td>
                      <td>
                        <span className={`badge badge-${po.status === 'CLOSED' ? 'success' : po.status === 'OPEN' ? 'info' : po.status === 'PARTIAL' ? 'warning' : 'danger'}`}>
                          {po.status}
                        </span>
                      </td>
                      <td>{po.line_count ?? (po.lines?.length || 0)}</td>
                      <td><strong>{po.total_expected_qty}</strong></td>
                      <td><span style={{ color: 'var(--accent-success)' }}>{po.total_received_qty}</span></td>
                      <td><span style={{ color: po.total_damaged_qty ? 'var(--accent-danger)' : 'inherit' }}>{po.total_damaged_qty}</span></td>
                      <td>{new Date(po.created_at).toLocaleString()}</td>
                      <td>
                        <button
                          className="btn btn-secondary"
                          style={{ padding: '2px 8px', fontSize: 12 }}
                          onClick={() => {
                            apiFetch(`/api/purchase-orders/${po.ref}`).then((detail: any) => setSelectedPoDetail(detail));
                          }}
                        >
                          View Lines
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* PO Detail View Modal */}
          {selectedPoDetail && (
            <div className="modal-backdrop" onClick={() => setSelectedPoDetail(null)}>
              <div className="modal-content" style={{ maxWidth: 700 }} onClick={(e) => e.stopPropagation()}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <h3>PO Details: {selectedPoDetail.ref}</h3>
                  <span className={`badge badge-${selectedPoDetail.status === 'CLOSED' ? 'success' : 'info'}`}>{selectedPoDetail.status}</span>
                </div>
                <p><strong>Supplier:</strong> {selectedPoDetail.supplier} · <strong>Created:</strong> {new Date(selectedPoDetail.created_at).toLocaleString()}</p>
                {selectedPoDetail.notes && <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>Notes: {selectedPoDetail.notes}</p>}

                <div className="table-container" style={{ marginTop: 12 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>SKU</th>
                        <th>Product</th>
                        <th>Expected</th>
                        <th>Received</th>
                        <th>Damaged</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedPoDetail.lines?.map((pl) => (
                        <tr key={pl.id}>
                          <td>{pl.line_no}</td>
                          <td><strong>{pl.sku}</strong></td>
                          <td>{pl.product_name}</td>
                          <td>{pl.expected_qty}</td>
                          <td><span style={{ color: 'var(--accent-success)' }}>{pl.received_qty}</span></td>
                          <td><span style={{ color: pl.damaged_qty ? 'var(--accent-danger)' : 'inherit' }}>{pl.damaged_qty}</span></td>
                          <td><span className="badge badge-info">{pl.status}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
                  <button className="btn btn-secondary" onClick={() => setSelectedPoDetail(null)}>Close</button>
                </div>
              </div>
            </div>
          )}

          {/* Create PO Modal */}
          {showCreatePoModal && (
            <div className="modal-backdrop" onClick={() => setShowCreatePoModal(false)}>
              <div className="modal-content" style={{ maxWidth: 650 }} onClick={(e) => e.stopPropagation()}>
                <h3>Create New Purchase Order</h3>
                {poFormError && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{poFormError}</div>}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
                  <div>
                    <label>Supplier Name *</label>
                    <input
                      type="text"
                      className="input"
                      placeholder="e.g. Apex Global Supplies"
                      value={newPoSupplier}
                      onChange={(e) => setNewPoSupplier(e.target.value)}
                      data-testid="po-supplier-input"
                    />
                  </div>
                  <div>
                    <label>Notes (optional)</label>
                    <input
                      type="text"
                      className="input"
                      placeholder="e.g. Q4 Inbound shipment"
                      value={newPoNotes}
                      onChange={(e) => setNewPoNotes(e.target.value)}
                    />
                  </div>
                </div>

                <div style={{ padding: 12, backgroundColor: 'var(--bg-secondary)', borderRadius: 6, marginBottom: 12 }}>
                  <h4 style={{ marginBottom: 8, fontSize: 13 }}>Add Line Item</h4>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <select
                      className="select"
                      value={poLineSku}
                      onChange={(e) => setPoLineSku(e.target.value)}
                      style={{ flex: 2 }}
                      data-testid="po-line-sku"
                    >
                      <option value="">-- Select Product SKU --</option>
                      {(allProductsData?.items || []).map((p) => (
                        <option key={p.sku} value={p.sku}>
                          {p.sku} — {p.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="1"
                      className="input"
                      placeholder="Expected Qty"
                      value={poLineQty}
                      onChange={(e) => setPoLineQty(e.target.value)}
                      style={{ flex: 1 }}
                      data-testid="po-line-qty"
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        if (!poLineSku.trim()) return;
                        const qty = parseInt(poLineQty, 10);
                        if (isNaN(qty) || qty <= 0) return;
                        setNewPoLines([...newPoLines, { sku: poLineSku.trim().toUpperCase(), expected_qty: qty, unit_price_paise: parseInt(poLinePrice, 10) || 15000 }]);
                        setPoLineSku('');
                        setPoLineQty('10');
                      }}
                      data-testid="po-add-line-btn"
                    >
                      + Add
                    </button>
                  </div>
                </div>

                <div className="table-container" style={{ maxHeight: 180, overflowY: 'auto', marginBottom: 16 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>SKU</th>
                        <th>Expected Quantity</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {newPoLines.length === 0 ? (
                        <tr><td colSpan={3} style={{ color: 'var(--text-muted)' }}>No lines added yet. Add at least one SKU.</td></tr>
                      ) : (
                        newPoLines.map((l, idx) => (
                          <tr key={idx}>
                            <td><strong>{l.sku}</strong></td>
                            <td>{l.expected_qty}</td>
                            <td>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ padding: '2px 6px', fontSize: 11 }}
                                onClick={() => setNewPoLines(newPoLines.filter((_, i) => i !== idx))}
                              >
                                Remove
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button className="btn btn-secondary" onClick={() => setShowCreatePoModal(false)}>Cancel</button>
                  <button
                    className="btn btn-primary"
                    disabled={createPoMutation.isPending || !newPoSupplier || newPoLines.length === 0}
                    onClick={() => createPoMutation.mutate()}
                    data-testid="po-submit-btn"
                  >
                    {createPoMutation.isPending ? 'Creating...' : 'Create Purchase Order'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Dock Receiving */}
      {activeTab === 'new' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 900 }}>
          {successReceipt && (
            <div
              style={{
                backgroundColor: 'rgba(16, 185, 129, 0.15)',
                border: '1px solid var(--accent-success)',
                borderRadius: 6,
                padding: 16,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}
              data-testid="intake-success-banner"
            >
              <div>
                Intake recorded as <strong>{successReceipt}</strong>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="btn btn-secondary"
                  onClick={() => {
                    setSelectedReceiptRef(successReceipt);
                    setActiveTab('receipts');
                  }}
                >
                  View receipt
                </button>
                <button
                  className="btn btn-primary"
                  onClick={() => setActiveTab('staged')}
                >
                  Go to Staged Stock
                </button>
              </div>
            </div>
          )}

          {formError && (
            <div
              style={{
                backgroundColor: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid var(--accent-danger)',
                color: 'var(--accent-danger)',
                borderRadius: 6,
                padding: 12
              }}
              data-testid="receipt-error-banner"
            >
              {formError}
            </div>
          )}

          {/* PO Match & Inbound Header */}
          <div style={{ padding: 14, backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 6 }}>
            <h4 style={{ marginBottom: 10, fontSize: 14 }}>Inbound Shipment & PO Matching</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
              <div>
                <label>Match Open PO (Optional):</label>
                <select
                  className="input"
                  value={selectedPoRef}
                  onChange={(e) => handleSelectPo(e.target.value)}
                  data-testid="intake-po-select"
                >
                  <option value="">-- No PO (Ad-hoc Intake) --</option>
                  {openPos?.map((p) => (
                    <option key={p.id} value={p.ref}>
                      {p.ref} - {p.supplier} ({p.status})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label>Supplier:</label>
                <input
                  type="text"
                  className="input"
                  placeholder="e.g. Acme Distribution"
                  value={supplier}
                  onChange={(e) => setSupplier(e.target.value)}
                  data-testid="intake-supplier"
                />
              </div>
              <div>
                <label>Reference No. / ASN:</label>
                <input
                  type="text"
                  className="input"
                  placeholder="e.g. ASN-9021"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  data-testid="intake-reference"
                />
              </div>
            </div>

            {/* PO Progress Box with Direct Add Receiving Line */}
            {activePoDetail && (
              <div style={{ marginTop: 12, padding: 12, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-color)', borderRadius: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ fontSize: 13, fontWeight: 700 }}>Purchase Order Progress: {activePoDetail.ref}</span>
                    <span className="badge badge-info">{activePoDetail.status}</span>
                  </div>
                  {activePoDetail.lines && activePoDetail.lines.some((pl) => {
                    const rem = pl.expected_qty - (pl.received_qty || 0) - (pl.damaged_qty || 0);
                    return rem > 0 && !lines.some((l) => l.sku.toUpperCase() === pl.sku.toUpperCase());
                  }) && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setFormError(null);
                        const additions: IntakeLine[] = [];
                        for (const pl of activePoDetail.lines || []) {
                          const rem = pl.expected_qty - (pl.received_qty || 0) - (pl.damaged_qty || 0);
                          if (rem <= 0 || lines.some((l) => l.sku.toUpperCase() === pl.sku.toUpperCase())) continue;
                          const prod = (allProductsData?.items || []).find((p) => p.sku.toUpperCase() === pl.sku.toUpperCase());
                          additions.push({
                            sku: pl.sku,
                            name: prod?.name || pl.product_name || pl.sku,
                            category: prod?.category || 'General',
                            storage_class: prod?.storage_class || 'STANDARD',
                            max_receive_qty: prod?.max_receive_qty || 5000,
                            qty: rem,
                            damaged_qty: 0,
                            lot_code: '',
                            mfg_date: '',
                            expiry_date: '',
                            qc_status: 'PASSED',
                            discrepancy_reason: ''
                          });
                        }
                        if (additions.length > 0) setLines([...lines, ...additions]);
                      }}
                      data-testid="po-add-all-lines"
                    >
                      + Add Receiving Line
                    </button>
                  )}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {activePoDetail.lines?.map((pl) => {
                    const rem = Math.max(0, pl.expected_qty - (pl.received_qty || 0) - (pl.damaged_qty || 0));
                    const alreadyAdded = lines.some((l) => l.sku.toUpperCase() === pl.sku.toUpperCase());
                    return (
                      <div
                        key={pl.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '8px 12px',
                          backgroundColor: 'var(--bg-secondary)',
                          borderRadius: 4,
                          fontSize: 13
                        }}
                      >
                        <div>
                          <strong>{pl.sku}</strong>
                          {pl.product_name ? ` — ${pl.product_name}` : ''}:{' '}
                          <span style={{ color: 'var(--text-muted)' }}>
                            {pl.received_qty}/{pl.expected_qty} received
                            {pl.damaged_qty ? ` (${pl.damaged_qty} damaged)` : ''}
                          </span>
                        </div>
                        {rem > 0 && !alreadyAdded ? (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '4px 12px', fontSize: 12 }}
                            onClick={() => {
                              setFormError(null);
                              const prod = (allProductsData?.items || []).find((p) => p.sku.toUpperCase() === pl.sku.toUpperCase());
                              setLines([
                                ...lines,
                                {
                                  sku: pl.sku,
                                  name: prod?.name || pl.product_name || pl.sku,
                                  category: prod?.category || 'General',
                                  storage_class: prod?.storage_class || 'STANDARD',
                                  max_receive_qty: prod?.max_receive_qty || 5000,
                                  qty: rem,
                                  damaged_qty: 0,
                                  lot_code: '',
                                  mfg_date: '',
                                  expiry_date: '',
                                  qc_status: 'PASSED',
                                  discrepancy_reason: ''
                                }
                              ]);
                            }}
                            data-testid={`po-direct-add-${pl.sku}`}
                          >
                            + Add Receiving Line ({rem})
                          </button>
                        ) : alreadyAdded ? (
                          <span className="badge badge-success">Added</span>
                        ) : (
                          <span className="badge badge-info">Complete</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Ad-hoc Line Adder (only when no Open PO is matched) */}
          {!activePoDetail && (
            <div
              style={{
                padding: 14,
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                borderRadius: 6,
                display: 'flex',
                gap: 12,
                alignItems: 'end',
                flexWrap: 'wrap'
              }}
            >
              <div style={{ flex: 2, minWidth: 220 }}>
                <label>Product / SKU *</label>
                <select
                  className="select"
                  value={selectedProduct?.sku || ''}
                  onChange={(e) => {
                    const sku = e.target.value;
                    const found = (allProductsData?.items || []).find((p) => p.sku === sku) || null;
                    setSelectedProduct(found);
                    setProductSearch(found ? `${found.name} (${found.sku})` : '');
                  }}
                  data-testid="receipt-line-sku"
                >
                  <option value="">-- Select Product SKU --</option>
                  {(allProductsData?.items || []).map((p) => (
                    <option key={p.sku} value={p.sku}>
                      {p.sku} — {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ flex: 1, minWidth: 120 }}>
                <label>Quantity *</label>
                <input
                  type="number"
                  min="1"
                  className="input"
                  placeholder="Qty"
                  value={lineQty}
                  onChange={(e) => setLineQty(e.target.value)}
                  data-testid="receipt-line-qty"
                />
              </div>

              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleAddLine}
                data-testid="intake-add-line"
              >
                + Add Receiving Line
              </button>
            </div>
          )}

          {/* Lines Table */}
          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Quantity</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {lines.length === 0 ? (
                  <tr>
                    <td colSpan={3} style={{ color: 'var(--text-muted)' }}>
                      No lines added yet. {activePoDetail ? 'Click "+ Add Receiving Line" above.' : 'Select a SKU and add a receiving line above.'}
                    </td>
                  </tr>
                ) : (
                  lines.map((l, i) => (
                    <tr key={l.sku}>
                      <td data-testid={`intake-line-sku-${i}`}><ProductLabel sku={l.sku} name={l.name} /></td>
                      <td>
                        <input
                          type="number"
                          min="1"
                          className="input"
                          style={{ width: 90, padding: '4px 8px' }}
                          value={l.qty}
                          onChange={(e) => {
                            const val = Math.max(1, parseInt(e.target.value, 10) || 1);
                            setLines(lines.map((item) => (item.sku === l.sku ? { ...item, qty: val } : item)));
                          }}
                          data-testid={`intake-line-qty-${i}`}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '2px 8px', fontSize: 12 }}
                          onClick={() => handleRemoveLine(l.sku)}
                          data-testid={`intake-line-remove-${i}`}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Summary Strip & Submit */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: 12,
              backgroundColor: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)',
              borderRadius: 6
            }}
          >
            <div>
              Total Lines: <strong>{lines.length}</strong> · Total Units: <strong>{totalGoodUnits}</strong>
            </div>
            <button
              className="btn btn-primary"
              disabled={lines.length === 0 || intakeMutation.isPending}
              onClick={() => intakeMutation.mutate()}
              data-testid="intake-submit"
            >
              {intakeMutation.isPending ? 'Confirming...' : 'Confirm Inbound Receipt'}
            </button>
          </div>
        </div>
      )}

      {/* Tab 3: Return to Vendor */}
      {activeTab === 'rtv' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {rtvSuccessMsg && (
            <div className="alert alert-success" style={{ padding: 12 }}>{rtvSuccessMsg}</div>
          )}
          {rtvFormError && (
            <div className="alert alert-danger" style={{ padding: 12 }}>{rtvFormError}</div>
          )}

          {/* Quarantined Stock Overview */}
          <div>
            <h3>Quarantined Stock (Eligible for RTV)</h3>
            <p className="m3-subtitle" style={{ marginBottom: 12 }}>Stock held in QUAR location awaiting return to supplier or disposal</p>
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>Product</th>
                    <th>Lot ID</th>
                    <th>Lot Code</th>
                    <th>Expiry</th>
                    <th>Supplier</th>
                    <th>Quarantined Qty</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {quarLoading ? (
                    <tr><td colSpan={8} style={{ textAlign: 'center', padding: 16 }}>Loading quarantined stock...</td></tr>
                  ) : !quarantineStock || quarantineStock.length === 0 ? (
                    <tr><td colSpan={8} style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 16 }}>No inventory in quarantine</td></tr>
                  ) : (
                    quarantineStock.map((q) => (
                      <tr key={`${q.sku}-${q.lot_id}`}>
                        <td><strong>{q.sku}</strong></td>
                        <td>{q.product_name}</td>
                        <td><code>{q.lot_id}</code></td>
                        <td>{q.lot_code || '-'}</td>
                        <td>{q.expiry_date || '-'}</td>
                        <td>{q.supplier || 'Unknown'}</td>
                        <td><strong style={{ color: 'var(--accent-danger)' }}>{q.qty}</strong></td>
                        <td>
                          <button
                            className="btn btn-secondary"
                            style={{ padding: '2px 8px', fontSize: 12 }}
                            onClick={() => {
                              setRtvSku(q.sku);
                              setRtvLotId(q.lot_id);
                              setRtvSupplier(q.supplier || 'Vendor');
                              setRtvQty(String(q.qty));
                              setRtvReason('Damaged goods return to supplier');
                            }}
                          >
                            Select for Return
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Execute RTV Form */}
          <div style={{ padding: 16, backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 6 }}>
            <h4>Process Return to Vendor (QUAR → EXT)</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 12, marginTop: 12 }}>
              <div>
                <label>Supplier *</label>
                <input
                  type="text"
                  className="input"
                  placeholder="Vendor Name"
                  value={rtvSupplier}
                  onChange={(e) => setRtvSupplier(e.target.value)}
                  data-testid="rtv-supplier"
                />
              </div>
              <div>
                <label>SKU *</label>
                <input
                  type="text"
                  className="input"
                  placeholder="SKU"
                  value={rtvSku}
                  onChange={(e) => setRtvSku(e.target.value)}
                  data-testid="rtv-sku"
                />
              </div>
              <div>
                <label>Lot ID *</label>
                <input
                  type="text"
                  className="input"
                  placeholder="e.g. LOT-SKU001-..."
                  value={rtvLotId}
                  onChange={(e) => setRtvLotId(e.target.value)}
                  data-testid="rtv-lot"
                />
              </div>
              <div>
                <label>Return Quantity *</label>
                <input
                  type="number"
                  min="1"
                  className="input"
                  placeholder="Qty"
                  value={rtvQty}
                  onChange={(e) => setRtvQty(e.target.value)}
                  data-testid="rtv-qty"
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12, marginTop: 12 }}>
              <div>
                <label>Reason Code</label>
                <select
                  className="input"
                  value={rtvReasonCode}
                  onChange={(e) => setRtvReasonCode(e.target.value)}
                  data-testid="rtv-reason-code"
                >
                  <option value="DAMAGED">DAMAGED</option>
                  <option value="EXPIRED">EXPIRED</option>
                  <option value="SUPPLIER_SHORT">SUPPLIER_SHORT</option>
                  <option value="OTHER">OTHER</option>
                </select>
              </div>
              <div>
                <label>Reason / Credit Note Reference *</label>
                <input
                  type="text"
                  className="input"
                  placeholder="e.g. Supplier credit note CN-8942 damaged items return"
                  value={rtvReason}
                  onChange={(e) => setRtvReason(e.target.value)}
                  data-testid="rtv-reason-note"
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
              <button
                className="btn btn-primary"
                disabled={rtvMutation.isPending || !rtvSku || !rtvLotId || !rtvSupplier || !rtvReason}
                onClick={() => rtvMutation.mutate()}
                data-testid="rtv-submit-btn"
              >
                {rtvMutation.isPending ? 'Processing...' : 'Execute Return to Vendor'}
              </button>
            </div>
          </div>

          {/* RTV History */}
          <div>
            <h3>Return to Vendor History</h3>
            <div className="table-container" style={{ marginTop: 12 }}>
              <table>
                <thead>
                  <tr>
                    <th>RTV Ref</th>
                    <th>Supplier</th>
                    <th>SKU</th>
                    <th>Lot ID</th>
                    <th>Quantity</th>
                    <th>Reason</th>
                    <th>Executed By</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {rtvLoading ? (
                    <tr><td colSpan={8} style={{ textAlign: 'center', padding: 16 }}>Loading RTV records...</td></tr>
                  ) : !rtvRecords || rtvRecords.length === 0 ? (
                    <tr><td colSpan={8} style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 16 }}>No RTV records yet</td></tr>
                  ) : (
                    rtvRecords.map((r) => (
                      <tr key={r.id}>
                        <td><strong>{r.ref}</strong></td>
                        <td>{r.supplier}</td>
                        <td>{r.sku}</td>
                        <td><code>{r.lot_id}</code></td>
                        <td><strong>{r.qty}</strong></td>
                        <td>{r.reason}</td>
                        <td>{r.created_by_name || 'Operator'}</td>
                        <td>{new Date(r.created_at).toLocaleString()}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Staged Stock */}
      {activeTab === 'staged' && (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Receipt</th>
                <th>Product</th>
                <th>Category</th>
                <th>Class</th>
                <th>Received</th>
                <th>Put Away</th>
                <th>Staged</th>
                <th>Received At</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {stagedLoading ? (
                <tr><td colSpan={9} style={{ textAlign: 'center', padding: 20 }}>Loading staged stock...</td></tr>
              ) : !stagedLines || stagedLines.length === 0 ? (
                <tr><td colSpan={9} style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>No stock currently staged.</td></tr>
              ) : (
                stagedLines.map((l) => (
                  <tr key={l.line_id}>
                    <td><strong>{l.receipt_ref}</strong></td>
                    <td><ProductLabel sku={l.sku} name={l.product_name} /></td>
                    <td>{l.category}</td>
                    <td>
                      {l.storage_class === 'HAZMAT' ? (
                        <span className="badge badge-danger">HAZMAT</span>
                      ) : (
                        <span className="badge badge-info">STD</span>
                      )}
                    </td>
                    <td>{l.qty_received}</td>
                    <td>{l.qty_put_away}</td>
                    <td><strong>{l.qty_staged}</strong></td>
                    <td>{new Date(l.received_at).toLocaleString()}</td>
                    <td>
                      <button
                        className="btn btn-secondary"
                        onClick={() => setSelectedLineForAlloc(l)}
                        data-testid="staged-action-putaway"
                      >
                        Put away
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 5: Receipts List */}
      {activeTab === 'receipts' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', gap: 12 }}>
            <input
              type="text"
              className="input"
              placeholder="Search by receipt ref, supplier, or reference no..."
              value={receiptsSearch}
              onChange={(e) => setReceiptsSearch(e.target.value)}
              style={{ maxWidth: 400 }}
              data-testid="receipts-search"
            />
          </div>

          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>Receipt Ref</th>
                  <th>Status</th>
                  <th>Supplier</th>
                  <th>PO Ref</th>
                  <th>Lines</th>
                  <th>Total Units</th>
                  <th>Received By</th>
                  <th>Received At</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {receiptsLoading ? (
                  <tr><td colSpan={9} style={{ textAlign: 'center', padding: 20 }}>Loading receipts...</td></tr>
                ) : !receiptsData?.items || receiptsData.items.length === 0 ? (
                  <tr><td colSpan={9} style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>No receipts found.</td></tr>
                ) : (
                  receiptsData.items.map((r) => (
                    <tr key={r.id}>
                      <td><strong>{r.ref}</strong></td>
                      <td><StatusBadge status={r.status} /></td>
                      <td>{r.supplier || '-'}</td>
                      <td>{r.po_ref || r.reference_no || '-'}</td>
                      <td>{r.line_count}</td>
                      <td>{r.total_units}</td>
                      <td>{r.received_by_name}</td>
                      <td>{new Date(r.received_at).toLocaleString()}</td>
                      <td>
                        <button
                          className="btn btn-secondary"
                          onClick={() => setSelectedReceiptRef(r.ref)}
                          data-testid="receipt-view-detail"
                        >
                          View Detail
                        </button>
                        <button
                          className="btn btn-secondary"
                          style={{ marginLeft: 8 }}
                          onClick={() => {
                            setPrintReceiptRef(r.ref);
                            setLabelModalOpen(true);
                          }}
                          data-testid="receipt-print-labels"
                        >
                          Print Labels
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 6: Put-aways */}
      {activeTab === 'putaways' && (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Put-away Ref</th>
                <th>Receipt</th>
                <th>Product</th>
                <th>Quantity</th>
                <th>Dest Bin</th>
                <th>Selection</th>
                <th>Performed By</th>
                <th>Completed At</th>
              </tr>
            </thead>
            <tbody>
              {putawaysLoading ? (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: 20 }}>Loading put-aways...</td></tr>
              ) : !putawaysData?.putaways || putawaysData.putaways.length === 0 ? (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>No completed put-aways.</td></tr>
              ) : (
                putawaysData.putaways.map((p) => (
                  <tr key={p.id}>
                    <td><strong>{p.ref}</strong></td>
                    <td>{p.receipt_ref}</td>
                    <td><ProductLabel sku={p.sku} name={p.product_name} /></td>
                    <td><strong>{p.qty}</strong></td>
                    <td><code>{p.dest_bin}</code></td>
                    <td>
                      <span className={`badge badge-${p.selection_mode === 'RECOMMENDED' ? 'success' : 'warning'}`}>
                        {p.selection_mode}
                      </span>
                    </td>
                    <td>{p.performed_by}</td>
                    <td>{new Date(p.created_at).toLocaleString()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Allocation Modal for Staged Lines */}
      {selectedLineForAlloc && (
        <AllocationModal
          receiptLine={{
            line_id: selectedLineForAlloc.line_id,
            receipt_ref: selectedLineForAlloc.receipt_ref,
            sku: selectedLineForAlloc.sku,
            product_name: selectedLineForAlloc.product_name,
            qty_staged: selectedLineForAlloc.qty_staged
          }}
          onClose={() => {
            setSelectedLineForAlloc(null);
            queryClient.invalidateQueries({ queryKey: ['receipts', 'staged'] });
          }}
        />
      )}

      {/* Label Print Modal */}
      {labelModalOpen && (
        <LabelPrintModal
          isOpen={labelModalOpen}
          initialTab="receipt"
          initialValue={printReceiptRef}
          onClose={() => setLabelModalOpen(false)}
        />
      )}
    </div>
  );
};
