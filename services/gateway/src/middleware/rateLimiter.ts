import { Request, Response, NextFunction } from 'express';

interface RateLimitEntry {
  timestamps: number[];
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  message?: string;
  code?: string;
}) {
  const hits = new Map<string, RateLimitEntry>();
  const { windowMs, maxRequests, message = 'Too many requests, please try again later', code = 'RATE_LIMIT_EXCEEDED' } = options;

  // Cleanup every 5 minutes
  setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, entry] of hits.entries()) {
      entry.timestamps = entry.timestamps.filter((t) => t > cutoff);
      if (entry.timestamps.length === 0) {
        hits.delete(key);
      }
    }
  }, 5 * 60 * 1000).unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;

    let entry = hits.get(ip);
    if (!entry) {
      entry = { timestamps: [] };
      hits.set(ip, entry);
    }

    entry.timestamps = entry.timestamps.filter((t) => t > cutoff);

    if (entry.timestamps.length >= maxRequests) {
      res.status(429).json({
        error: message,
        code
      });
      return;
    }

    entry.timestamps.push(now);
    next();
  };
}
