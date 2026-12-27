import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { UserRole } from '@styleai/shared-types';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
}

export class AuthService {
  constructor(
    private readonly accessSecret: string,
    private readonly refreshSecret: string,
    private readonly accessTtlSeconds: number,
    private readonly refreshTtlSeconds: number
  ) {}

  async hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, 12);
  }

  async verifyPassword(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }

  signAccessToken(payload: AccessTokenPayload): string {
    return jwt.sign(payload, this.accessSecret, {
      expiresIn: this.accessTtlSeconds,
    });
  }

  verifyAccessToken(token: string): AccessTokenPayload {
    return jwt.verify(token, this.accessSecret) as AccessTokenPayload;
  }

  signRefreshToken(userId: string): { token: string; tokenHash: string; expiresAt: Date } {
    const jti = crypto.randomUUID();
    const token = jwt.sign({ sub: userId, jti }, this.refreshSecret, {
      expiresIn: this.refreshTtlSeconds,
    });
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + this.refreshTtlSeconds * 1000);
    return { token, tokenHash, expiresAt };
  }

  verifyRefreshToken(token: string): { sub: string; tokenHash: string } {
    const decoded = jwt.verify(token, this.refreshSecret) as { sub: string };
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    return { sub: decoded.sub, tokenHash };
  }
}
