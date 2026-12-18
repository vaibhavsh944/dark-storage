import { z } from 'zod';

export const PurchaseOrderLineInputSchema = z.object({
  sku: z.string().min(1),
  expected_qty: z.number().int().min(1),
  unit_price_paise: z.number().int().min(0).optional().nullable()
});

export const CreatePurchaseOrderSchema = z.object({
  supplier: z.string().min(1).max(120),
  notes: z.string().max(500).optional().nullable(),
  lines: z.array(PurchaseOrderLineInputSchema).min(1).max(50)
});

export const CreateRtvSchema = z.object({
  supplier: z.string().min(1).max(120),
  sku: z.string().min(1),
  lot_id: z.string().min(1),
  qty: z.number().int().min(1),
  reason: z.string().min(1).max(500),
  reason_code: z.string().optional().nullable()
});

export type PurchaseOrderLineInput = z.infer<typeof PurchaseOrderLineInputSchema>;
export type CreatePurchaseOrderInput = z.infer<typeof CreatePurchaseOrderSchema>;
export type CreateRtvInput = z.infer<typeof CreateRtvSchema>;
