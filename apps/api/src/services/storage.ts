import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

export class StorageService {
  constructor(
    private readonly baseDir: string,
    private readonly signedUrlSecret: string,
    private readonly publicBaseUrl: string,
    private readonly ttlSeconds: number
  ) {}

  async ensureDir(): Promise<void> {
    await fs.mkdir(path.resolve(this.baseDir), { recursive: true });
  }

  private resolveSafePath(storageKey: string): string {
    const clean = path.normalize(storageKey).replace(/^(\.\.(\/|\\|$))+/, '');
    const resolved = path.resolve(this.baseDir, clean);
    const baseResolved = path.resolve(this.baseDir);
    if (!resolved.startsWith(baseResolved + path.sep) && resolved !== baseResolved) {
      throw new Error('Invalid storage key path');
    }
    return resolved;
  }

  async putObject(storageKey: string, data: Buffer): Promise<void> {
    await this.ensureDir();
    const target = this.resolveSafePath(storageKey);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data);
  }

  async getObject(storageKey: string): Promise<Buffer> {
    const target = this.resolveSafePath(storageKey);
    return fs.readFile(target);
  }

  async deleteObject(storageKey: string): Promise<void> {
    const target = this.resolveSafePath(storageKey);
    try {
      await fs.unlink(target);
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw err;
      }
    }
  }

  createSignedDownloadUrl(assetId: string, userId: string): string {
    const exp = Math.floor(Date.now() / 1000) + this.ttlSeconds;
    const payload = `${assetId}:${userId}:${exp}`;
    const sig = crypto
      .createHmac('sha256', this.signedUrlSecret)
      .update(payload)
      .digest('hex');
    return `${this.publicBaseUrl}/api/v1/uploads/${assetId}/file?uid=${encodeURIComponent(userId)}&exp=${exp}&sig=${sig}`;
  }

  verifySignedDownload(assetId: string, userId: string, exp: number, sig: string): boolean {
    if (Math.floor(Date.now() / 1000) > exp) return false;
    const payload = `${assetId}:${userId}:${exp}`;
    const expected = crypto
      .createHmac('sha256', this.signedUrlSecret)
      .update(payload)
      .digest('hex');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
}
