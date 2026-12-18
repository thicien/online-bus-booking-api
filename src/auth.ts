import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from './config';
import { HttpError } from './errors';
import type { RowDataPacket } from 'mysql2';
import { pool } from './db';

export type Role = 'ADMIN' | 'COMPANY' | 'CLIENT';
export interface AuthUser { id: number; role: Role; email: string; companyId?: number; }
declare global { namespace Express { interface Request { user?: AuthUser } } }


export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = req.header('authorization')?.replace(/^Bearer\s+/i, '');

    if (!token) {
      throw new HttpError(401, 'Bearer token required', 'AUTH_REQUIRED');
    }

    const claims = jwt.verify(token, config.JWT_SECRET) as jwt.JwtPayload;

    if (typeof claims.sub !== 'string') {
      throw new HttpError(401, 'Invalid token subject', 'AUTH_INVALID');
    }

    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT u.id, u.email, u.role, u.is_active, c.id AS company_id, c.status AS company_status
       FROM users u
       LEFT JOIN companies c ON c.user_id = u.id
       WHERE u.id = ?`,
      [claims.sub]
    );

    const row = rows[0];

    if (!row || !row.is_active) {
      throw new HttpError(401, 'Account is unavailable', 'AUTH_INVALID');
    }

    if (row.role === 'COMPANY' && row.company_status !== 'APPROVED') {
      throw new HttpError(403, 'Company account is not approved', 'COMPANY_NOT_APPROVED');
    }

    req.user = {
      id: Number(row.id),
      role: row.role,
      email: row.email,
      companyId: row.company_id ? Number(row.company_id) : undefined
    };

    next();
  } catch (error) {
    next(
      error instanceof jwt.JsonWebTokenError
        ? new HttpError(401, 'Invalid or expired token', 'AUTH_INVALID')
        : error
    );
  }
}


export function allow(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new HttpError(401, 'Authentication required', 'AUTH_REQUIRED'));
    if (!roles.includes(req.user.role)) return next(new HttpError(403, 'You do not have permission to perform this action', 'FORBIDDEN'));
    next();
  };
}
