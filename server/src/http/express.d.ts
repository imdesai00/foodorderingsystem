import type { UserDoc } from '../models/index.js';

declare global {
  namespace Express {
    interface Request {
      user?: UserDoc;
      requestId: string;
      /** Zod-parsed inputs. Controllers read these, never raw req.query / req.body. */
      validated: { params: Record<string, unknown>; query: Record<string, unknown>; body: Record<string, unknown>; headers: Record<string, unknown> };
      /** Set by handlers of admin mutations; the route wrapper verifies it. */
      auditWritten?: boolean;
    }
  }
}
export {};
