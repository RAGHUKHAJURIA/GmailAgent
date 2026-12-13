import { tool } from '@langchain/core/tools';
import { emailSchema, type EmailDraft } from '../../schemas/email.schema.js';
export function approvedRecipients(
  history: { role: string; content: string }[],
  pending?: EmailDraft,
) {
  const values = history
    .filter((m) => m.role === 'USER')
    .flatMap(
      (m) => m.content.match(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [],
    );
  if (pending) values.push(pending.recipientEmail);
  return new Set(values.map((v) => v.toLowerCase()));
}
export function proposeEmail(recipients: Set<string>, collect: (draft: EmailDraft) => void) {
  let collected = false;
  return tool(
    async (draft) => {
      if (collected)
        return 'One proposal has already been collected for this request. Ask the user to review it.';
      if (!recipients.has(draft.recipientEmail.toLowerCase()))
        return 'Recipient is not user-supplied. Ask the user to provide the recipient email address.';
      collect(emailSchema.parse(draft));
      collected = true;
      return 'Proposal collected for backend validation. It has NOT been sent. The user must review the stored preview and click Approve and Send.';
    },
    {
      name: 'propose_email',
      description:
        'Prepare one plain-text email for explicit user approval. Never sends. Recipient must be supplied by the user.',
      schema: emailSchema,
    },
  );
}
