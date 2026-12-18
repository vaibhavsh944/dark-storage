import { z } from 'zod';

export const customerRegisterSchema = z.object({
  email: z.string().email('Invalid email address').transform((e) => e.trim().toLowerCase()),
  password: z.string().min(12, 'Password must be at least 12 characters').max(128, 'Password too long'),
  display_name: z.string().trim().min(1, 'Display name is required').max(100, 'Display name too long'),
  phone: z.string().trim().optional().nullable()
});

export type CustomerRegisterRequest = z.infer<typeof customerRegisterSchema>;

export const customerLoginSchema = z.object({
  email: z.string().email('Invalid email address').transform((e) => e.trim().toLowerCase()),
  password: z.string().min(1, 'Password is required')
});

export type CustomerLoginRequest = z.infer<typeof customerLoginSchema>;

export const customerGoogleAuthSchema = z.object({
  credential: z.string().min(10, 'Google credential ID token is required'),
  client_id: z.string().optional()
});

export type CustomerGoogleAuthRequest = z.infer<typeof customerGoogleAuthSchema>;

export const customerLinkGoogleSchema = z.object({
  credential: z.string().min(10, 'Google credential ID token is required'),
  password: z.string().min(1, 'Current password is required to link accounts')
});

export type CustomerLinkGoogleRequest = z.infer<typeof customerLinkGoogleSchema>;

export interface CustomerProfileDto {
  id: number;
  display_name: string;
  email: string;
  phone: string | null;
  status: 'PENDING_VERIFICATION' | 'ACTIVE' | 'LOCKED' | 'DISABLED';
  email_verified: boolean;
  identities: Array<{
    provider: 'LOCAL' | 'GOOGLE';
    created_at: string;
    last_used_at?: string | null;
  }>;
  created_at: string;
}

export interface CustomerAuthResponse {
  token: string;
  customer: CustomerProfileDto;
}
