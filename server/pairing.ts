import crypto from 'node:crypto';
import QRCode from 'qrcode';
import type { PairedDevice, PairingChallenge } from '../shared/types.ts';
import type { FurquanDatabase } from './db.ts';
import { sha256Hex } from './security.ts';

const EPHEMERAL_SIGNING_SECRET =
  process.env.FURQUAN_PAIRING_SECRET || crypto.randomBytes(32).toString('hex');

export function signDeviceToken(deviceId: string): { rawToken: string; tokenHash: string } {
  const nonce = crypto.randomBytes(24).toString('hex');
  const payload = `${deviceId}.${nonce}`;
  const sig = crypto
    .createHmac('sha256', EPHEMERAL_SIGNING_SECRET)
    .update(payload)
    .digest('hex');
  const rawToken = `${payload}.${sig}`;
  return { rawToken, tokenHash: sha256Hex(rawToken) };
}

export async function createPairingChallenge(
  db: FurquanDatabase,
  baseUrl: string
): Promise<PairingChallenge> {
  const code = crypto.randomBytes(4).toString('hex').toUpperCase();
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  db.createPairingChallenge(code, expiresAt);

  const cleanBase = baseUrl.replace(/\/+$/, '');
  const pairingUrl = `${cleanBase}/?mode=mobile&pairCode=${encodeURIComponent(code)}`;
  const qrPayload = JSON.stringify({
    product: 'FURQUAN_AI',
    code,
    endpoint: cleanBase,
    pairingUrl,
    expiresAt,
  });

  const qrDataUrl = await QRCode.toDataURL(qrPayload, {
    width: 240,
    margin: 2,
    color: { dark: '#38BDF8', light: '#050811' },
  });

  db.logAudit({
    actorDevice: 'desktop-host',
    action: 'create_pairing_challenge',
    resource: `pair_code:${code}`,
    decision: 'allowed',
    details: 'Generated 5-minute cryptographic QR pairing challenge',
  });

  return { code, expiresAt, qrDataUrl, pairingUrl };
}

export function completePairing(
  db: FurquanDatabase,
  params: {
    code: string;
    deviceName: string;
    platform: 'windows' | 'android' | 'web';
    connectionMode?: 'local_wifi' | 'remote_tunnel' | 'websocket';
    capabilities?: string[];
  }
): { device: PairedDevice; token: string } {
  const code = params.code.trim().toUpperCase();
  const valid = db.consumePairingChallenge(code);
  if (!valid) {
    db.logAudit({
      actorDevice: params.deviceName,
      action: 'complete_pairing',
      resource: `pair_code:${code}`,
      decision: 'denied',
      details: 'Invalid, expired, or already used pairing code',
    });
    throw new Error('Invalid or expired pairing code');
  }

  const deviceId = `${params.platform}-${crypto.randomUUID().slice(0, 8)}`;
  const { rawToken, tokenHash } = signDeviceToken(deviceId);
  const device = db.savePairedDevice({
    id: deviceId,
    name: params.deviceName.trim().slice(0, 64) || `${params.platform} Device`,
    platform: params.platform,
    connectionMode: params.connectionMode || 'local_wifi',
    status: 'connected',
    capabilities: params.capabilities || ['voice', 'tasks', 'files', 'notifications'],
    tokenHash,
  });

  db.logAudit({
    actorDevice: device.id,
    action: 'complete_pairing',
    resource: device.name,
    decision: 'allowed',
    details: `Paired ${device.platform} device via ${device.connectionMode}`,
  });

  return { device, token: rawToken };
}

export function revokePairedDevice(db: FurquanDatabase, deviceId: string): void {
  db.setDeviceStatus(deviceId, 'revoked');
  db.logAudit({
    actorDevice: 'desktop-host',
    action: 'revoke_device',
    resource: deviceId,
    decision: 'revoked',
    details: 'Device access token revoked by user',
  });
}
