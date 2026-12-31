import { randomBytes } from 'node:crypto';

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const generateRoomCode = (prefix, length = 6) => {
  const bytes = randomBytes(length);
  let suffix = '';
  for (let i = 0; i < length; i++) suffix += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  return `${prefix}-${suffix}`;
};

export const roomCodePattern = (prefix, length = 6) =>
  new RegExp(`^${prefix}-[A-HJ-NP-Z2-9]{${length}}$`);
