import { z } from 'zod';
export const emailSchema = z
  .object({
    recipientEmail: z
      .email()
      .max(254)
      .regex(/^[\x21-\x7e]+$/)
      .refine((v) => !/[\r\n,;]/.test(v)),
    subject: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine(
        (value) =>
          [...value].every((char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127),
        'Subject must not contain control characters',
      ),
    body: z
      .string()
      .trim()
      .min(1)
      .max(20000)
      .refine((v) => !v.includes('\0')),
  })
  .strict();
export type EmailDraft = z.infer<typeof emailSchema>;
export function escapeHtml(text: string) {
  return text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}
