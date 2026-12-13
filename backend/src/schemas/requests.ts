import { z } from 'zod';
import { emailSchema } from './email.schema.js';
export const id = z.uuid();
export const conversationSchema = z.object({ title: z.string().trim().min(1).max(100) }).strict();
export const chatSchema = z
  .object({
    conversationId: id,
    clientMessageId: id,
    message: z.string().trim().min(1).max(8000),
    timezone: z
      .string()
      .max(100)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: value });
          return true;
        } catch {
          return false;
        }
      }, 'Invalid timezone')
      .optional(),
  })
  .strict();
export const versionSchema = z.object({ draftVersion: z.number().int().positive() }).strict();
export const revisionSchema = emailSchema
  .extend({ draftVersion: z.number().int().positive() })
  .strict();
