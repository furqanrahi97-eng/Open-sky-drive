import crypto from 'node:crypto';

// Derive a 256-bit vault key from FURQUAN_VAULT_SECRET if provided, otherwise use an ephemeral in-memory key.
const RAW_SECRET = process.env.FURQUAN_VAULT_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const VAULT_KEY = crypto.scryptSync(RAW_SECRET, 'furquan-ai-vault-salt-v1', 32);

export function isPersistentVaultKeyConfigured(): boolean {
  return Boolean(process.env.FURQUAN_VAULT_SECRET?.trim());
}

export function encryptVaultSecret(plaintext: string): {
  ivHex: string;
  tagHex: string;
  ciphertextHex: string;
} {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', VAULT_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ivHex: iv.toString('hex'),
    tagHex: tag.toString('hex'),
    ciphertextHex: encrypted.toString('hex'),
  };
}

export function decryptVaultSecret(payload: {
  ivHex: string;
  tagHex: string;
  ciphertextHex: string;
}): string {
  const iv = Buffer.from(payload.ivHex, 'hex');
  const tag = Buffer.from(payload.tagHex, 'hex');
  const ciphertext = Buffer.from(payload.ciphertextHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', VAULT_KEY, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '****';
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}
