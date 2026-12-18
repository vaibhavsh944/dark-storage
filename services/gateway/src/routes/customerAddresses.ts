import { Router, Request, Response, NextFunction } from 'express';
import {
  customerAddressSchema,
  CustomerAddressDto
} from '@dark-storage/shared';
import { callEngine3 } from '../clients/engine3.js';
import { customerAuthMiddleware } from '../middleware/customerAuth.js';

export const customerAddressesRouter = Router();

// Protect all customer address routes with customerAuthMiddleware
customerAddressesRouter.use(customerAuthMiddleware);

// GET /api/customer/addresses
customerAddressesRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = req.customer!.id;
    const result = await callEngine3<{ addresses: CustomerAddressDto[] }>({
      method: 'GET',
      path: `/internal/v1/customer/${customerId}/addresses`,
      requestId: req.requestId
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});

// POST /api/customer/addresses
customerAddressesRouter.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = req.customer!.id;
    const parsed = customerAddressSchema.parse(req.body);

    const result = await callEngine3<CustomerAddressDto>({
      method: 'POST',
      path: `/internal/v1/customer/${customerId}/addresses`,
      body: parsed,
      requestId: req.requestId
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});

// PUT /api/customer/addresses/:id
customerAddressesRouter.put('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = req.customer!.id;
    const addressId = Number(req.params.id);
    const parsed = customerAddressSchema.parse(req.body);

    const result = await callEngine3<CustomerAddressDto>({
      method: 'PUT',
      path: `/internal/v1/customer/${customerId}/addresses/${addressId}`,
      body: parsed,
      requestId: req.requestId
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/customer/addresses/:id
customerAddressesRouter.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = req.customer!.id;
    const addressId = Number(req.params.id);

    const result = await callEngine3<{ ok: boolean }>({
      method: 'DELETE',
      path: `/internal/v1/customer/${customerId}/addresses/${addressId}`,
      requestId: req.requestId
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});
