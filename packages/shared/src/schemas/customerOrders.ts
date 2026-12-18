import { z } from 'zod';

export const customerCheckoutSchema = z.object({
  addressId: z.number().int().positive('Valid delivery address ID is required'),
  items: z
    .array(
      z.object({
        sku: z.string().trim().min(1, 'SKU is required'),
        qty: z.number().int().min(1, 'Quantity must be at least 1').max(50, 'Max 50 units per line')
      })
    )
    .min(1, 'Cart cannot be empty')
    .max(50, 'At most 50 distinct items'),
  deliveryInstructions: z.string().trim().max(500).optional().nullable()
});

export type CustomerCheckoutRequest = z.infer<typeof customerCheckoutSchema>;

export const WMS_TO_CUSTOMER_STATUS_MAP: Record<string, string> = {
  DRAFT: 'Order Placed',
  RESERVED: 'Order Placed',
  ASSIGNED: 'Being Prepared',
  PICKING: 'Being Prepared',
  PICKED: 'Items Picked',
  PACKING: 'Packing',
  PACKED: 'Ready for Dispatch',
  DISPATCHED: 'Handed to Delivery Rider',
  COMPLETED: 'Delivered',
  CANCELLED: 'Cancelled',
  FAILED: 'Failed'
};

export interface CustomerOrderSummaryDto {
  customerOrderRef: string;
  orderRef: string;
  totalPaise: number;
  itemCount: number;
  status: string;
  statusLabel: string;
  createdAt: string;
}

export interface CustomerOrderDetailDto {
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
    addressLine2?: string | null;
    city: string;
    state: string;
    postalCode: string;
    deliveryInstructions?: string | null;
  };
  timeline: Array<{
    step: string;
    label: string;
    completed: boolean;
    current: boolean;
    timestamp?: string | null;
  }>;
  canCancel: boolean;
}
