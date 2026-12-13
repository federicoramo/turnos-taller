import type { AuthenticatedUser } from '@turnos/contracts';
import type { Request } from 'express';

export type { AuthenticatedUser };

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}
