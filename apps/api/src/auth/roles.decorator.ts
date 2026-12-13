import { SetMetadata } from '@nestjs/common';
import type { Role } from '@turnos/contracts';

export const ROLES_KEY = 'roles';

/** Restringe un endpoint a los roles indicados. Requiere SessionGuard antes. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
