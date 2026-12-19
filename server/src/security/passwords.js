import crypto from 'node:crypto';

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

export const PASSWORD_REQUIREMENTS =
  'Use at least 8 characters with an uppercase letter, a lowercase letter, a number and a symbol.';

export function isStrongPassword(value) {
  if (typeof value !== 'string') return false;
  if (value.length < PASSWORD_MIN || value.length > PASSWORD_MAX) return false;
  return /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value) && /[^A-Za-z0-9]/.test(value);
}

/**
 * Generate a random temporary password that satisfies the policy.
 * Uses crypto.randomInt so every character is uniformly unpredictable.
 */
export function generateTempPassword(length = 14) {
  const size = Math.max(12, Math.min(64, Number(length) || 14));
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const symbols = '!@#$%^&*-_=+?';
  const all = lower + upper + digits + symbols;

  const pick = (set) => set[crypto.randomInt(0, set.length)];
  const chars = [pick(lower), pick(upper), pick(digits), pick(symbols)];
  while (chars.length < size) chars.push(pick(all));

  // Fisher-Yates shuffle using cryptographic randomness.
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
