import { z } from 'zod';

export const storefrontProductQuerySchema = z.object({
  q: z.string().optional(),
  category: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().optional()
});

export type StorefrontProductQuery = z.infer<typeof storefrontProductQuerySchema>;

export interface StorefrontProductDto {
  sku: string;
  slug: string;
  name: string;
  description: string | null;
  category: string;
  image_url: string | null;
  retail_price_paise: number;
  availability_status: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
  in_stock: boolean;
}

export const updateStorefrontProductSchema = z.object({
  public_name: z.string().trim().min(1).optional(),
  description: z.string().trim().optional(),
  category: z.string().trim().optional(),
  image_url: z.string().trim().optional(),
  retail_price_paise: z.number().int().min(0).optional(),
  is_published: z.number().int().min(0).max(1).optional(),
  sort_order: z.number().int().optional()
});

export type UpdateStorefrontProductRequest = z.infer<typeof updateStorefrontProductSchema>;

export const customerAddressSchema = z.object({
  label: z.string().trim().min(1).default('Home'),
  recipient_name: z.string().trim().min(1, 'Recipient name is required'),
  phone: z.string().trim().min(7, 'Phone number is required'),
  address_line1: z.string().trim().min(1, 'Address line 1 is required'),
  address_line2: z.string().trim().optional().nullable(),
  city: z.string().trim().min(1, 'City is required'),
  state: z.string().trim().min(1, 'State is required'),
  postal_code: z.string().trim().min(3, 'Postal code is required'),
  country: z.string().trim().default('India'),
  delivery_instructions: z.string().trim().optional().nullable(),
  is_default: z.boolean().default(false)
});

export type CustomerAddressRequest = z.infer<typeof customerAddressSchema>;

export interface CustomerAddressDto {
  id: number;
  customer_id: number;
  label: string;
  recipient_name: string;
  phone: string;
  address_line1: string;
  address_line2: string | null;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  delivery_instructions: string | null;
  is_default: boolean;
  created_at: string;
}
