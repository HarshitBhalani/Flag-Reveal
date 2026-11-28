import { z } from 'zod';
import { isOffensiveName } from './moderation.js';
import { COUNTRY_BY_CODE } from './countries.js';
import {
  parseAvatar,
  CANVAS_H,
  CANVAS_W,
  DIFFICULTIES,
  GUESS_MAX,
  NAME_MAX,
  POOLS,
  REGIONS,
  ROOM_CODE_RE,
  SETTINGS_LIMITS as L,
} from '@flag/shared';

const int = (r: { min: number; max: number }) => z.number().int().min(r.min).max(r.max);

export const settingsSchema = z
  .object({
    rounds: int(L.rounds),
    roundTime: int(L.roundTime),
    maxClicks: int(L.maxClicks),
    radius: int(L.radius),
    pool: z.enum(POOLS),
    region: z.enum(REGIONS),
    difficulty: z.enum(DIFFICULTIES),
  })
  .partial()
  .strict();

// Letters (any script), digits, space, a few safe symbols. No HTML-ish chars.
const nameSchema = z
  .string()
  .transform((s) => s.normalize('NFC').replace(/\s+/g, ' ').trim())
  .pipe(
    z
      .string()
      .min(2)
      .max(NAME_MAX)
      .regex(/^[\p{L}\p{N} _.\-]+$/u, 'Name has invalid characters')
      .refine((n) => !isOffensiveName(n), 'Please pick a different name'),
  );

export const profileSchema = z.object({
  name: nameSchema,
  avatar: z.string().max(11).refine((a) => parseAvatar(a) !== null, 'Invalid avatar'),
  // optional "where I'm from": must be one of our known flags, or empty
  country: z
    .string()
    .max(3)
    .optional()
    .transform((c) => (c ?? '').toLowerCase())
    .refine((c) => c === '' || COUNTRY_BY_CODE.has(c), 'Unknown country'),
});

export const soloStartSchema = profileSchema.extend({ settings: settingsSchema.optional() });

export const createRoomSchema = profileSchema.extend({
  isPublic: z.boolean(),
  settings: settingsSchema.optional(),
});

export const joinRoomSchema = profileSchema.extend({
  code: z
    .string()
    .transform((s) => s.trim().toUpperCase())
    .pipe(z.string().regex(ROOM_CODE_RE, 'Invalid room code')),
});

export const kickSchema = z.object({ playerId: z.string().min(1).max(40) });

const roundId = z.string().min(1).max(32);

export const clickSchema = z.object({
  roundId,
  x: z.number().finite().min(0).max(CANVAS_W),
  y: z.number().finite().min(0).max(CANVAS_H),
});

export const guessSchema = z.object({
  roundId,
  text: z
    .string()
    .max(GUESS_MAX * 2)
    .transform((s) => s.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, GUESS_MAX))
    .pipe(z.string().min(1)),
});
