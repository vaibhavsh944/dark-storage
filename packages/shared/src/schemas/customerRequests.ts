import { z } from 'zod';

export const createCustomerItemRequestSchema = z.object({
  sku: z.string().trim().min(1, 'SKU is required'),
  requestedQty: z.number().int().min(1, 'Quantity must be at least 1').max(500).default(1),
  customerNote: z.string().trim().max(500).optional().nullable()
});

export type CreateCustomerItemRequest = z.infer<typeof createCustomerItemRequestSchema>;

export const suggestCustomerItemRequestSchema = z.object({
  name: z.string().trim().min(1, 'Item name is required').max(150),
  description: z.string().trim().max(500).optional().nullable(),
  requestedQty: z.number().int().min(1, 'Quantity must be at least 1').max(500).default(1),
  customerNote: z.string().trim().max(500).optional().nullable()
});

export type SuggestCustomerItemRequest = z.infer<typeof suggestCustomerItemRequestSchema>;

export const reviewCustomerItemRequestSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT']),
  decisionNote: z.string().trim().max(500).optional().nullable(),
  path: z.enum(['RESERVE_REPLENISHMENT', 'PURCHASE_ORDER', 'NEW_PRODUCT_CATALOG']).optional()
});

export type ReviewCustomerItemRequest = z.infer<typeof reviewCustomerItemRequestSchema>;

export const linkReplenishmentSchema = z.object({
  floorTaskRef: z.string().trim().min(1, 'Floor task reference is required'),
  note: z.string().trim().max(500).optional().nullable()
});

export type LinkReplenishmentRequest = z.infer<typeof linkReplenishmentSchema>;

export const linkPOSchema = z.object({
  poRef: z.string().trim().min(1, 'Purchase order reference is required'),
  note: z.string().trim().max(500).optional().nullable()
});

export type LinkPORequest = z.infer<typeof linkPOSchema>;

export interface CustomerItemRequestEventDto {
  id: number;
  fromStatus: string | null;
  toStatus: string;
  actorType: 'CUSTOMER' | 'STAFF' | 'SYSTEM';
  actorId: number;
  actorName?: string;
  note: string | null;
  createdAt: string;
}

export interface CustomerItemRequestDto {
  requestRef: string;
  customerId: number;
  customerName?: string;
  sku: string | null;
  productName?: string | null;
  requestedName: string | null;
  details: string | null;
  requestedQty: number;
  customerNote: string | null;
  status:
    | 'SUBMITTED'
    | 'UNDER_REVIEW'
    | 'APPROVED'
    | 'REPLENISHMENT_QUEUED'
    | 'WAITING_FOR_SUPPLY'
    | 'RESTOCKED'
    | 'REJECTED'
    | 'CLOSED';
  statusLabel?: string;
  reviewedBy: number | null;
  reviewerName?: string | null;
  reviewedAt: string | null;
  decisionNote: string | null;
  linkedPoRef: string | null;
  linkedFloorTaskRef: string | null;
  events?: CustomerItemRequestEventDto[];
  createdAt: string;
  updatedAt: string;
}
