import { useEffect, useRef, useState } from 'react';
import { Mail, Check, PenLine, X } from 'lucide-react';
import type { Preview } from '../../types';
import { useApproval } from '../../hooks/useApproval';
import { EmailEditModal } from './EmailEditModal';
import { errorMessage } from '../../services/api';
import { useToast } from '../../context/Toast';
export function EmailPreviewCard({
  preview,
  chatBusy = false,
}: {
  preview: Preview;
  chatBusy?: boolean;
}) {
  const action = useApproval(preview),
    [editing, setEditing] = useState(false),
    notify = useToast(),
    lock = useRef(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const expired = new Date(preview.expiresAt).getTime() <= now;
  const status = preview.status === 'PENDING' && expired ? 'EXPIRED' : preview.status;
  const disabled = action.isPending || chatBusy || status !== 'PENDING';
  async function perform(
    kind: 'approve' | 'reject' | 'edit',
    draft?: { recipientEmail: string; subject: string; body: string },
  ) {
    if (lock.current || disabled) return;
    lock.current = true;
    try {
      const result = await action.mutateAsync({ action: kind, draft });
      setEditing(false);
      notify(
        result.status === 'SENT'
          ? `Email sent successfully to ${result.to}.`
          : result.status === 'UNKNOWN'
            ? 'Send outcome unknown. Check your Gmail Sent folder before another send.'
            : kind === 'edit'
              ? 'Draft updated. Review it before approving.'
              : `Email ${result.status.toLowerCase()}.`,
      );
    } catch (e) {
      notify(errorMessage(e));
    } finally {
      lock.current = false;
    }
  }
  return (
    <section className={`email-preview status-${status.toLowerCase()}`} aria-label="Email preview">
      <div className="card-heading">
        <Mail size={18} />
        <strong>Email preview</strong>
        <span className="badge">{action.isPending ? 'Processing…' : status}</span>
      </div>
      <dl>
        <dt>From</dt>
        <dd>{preview.from}</dd>
        <dt>To</dt>
        <dd>{preview.to}</dd>
        <dt>Subject</dt>
        <dd>
          <strong>{preview.subject}</strong>
        </dd>
      </dl>
      <div className="email-body">{preview.body}</div>
      <p className="muted">
        Version {preview.draftVersion} · Expires {new Date(preview.expiresAt).toLocaleString()}
      </p>
      {status === 'UNKNOWN' && (
        <p role="alert">
          The send outcome is unknown. Check your Gmail Sent folder before initiating another send.
          This operation will not be retried.
        </p>
      )}
      {status === 'SENT' && <p>Email sent successfully to {preview.to}.</p>}
      {status === 'FAILED' && (
        <p>
          Sending failed before Gmail was invoked. Resolve the connection problem and create a fresh
          draft.
        </p>
      )}
      <div className="actions">
        <button className="primary" disabled={disabled} onClick={() => void perform('approve')}>
          <Check size={16} />
          Approve and Send
        </button>
        <button disabled={disabled} onClick={() => setEditing(true)}>
          <PenLine size={16} />
          Edit
        </button>
        <button disabled={disabled} onClick={() => void perform('reject')}>
          <X size={16} />
          Reject
        </button>
      </div>
      {action.isError && (
        <p role="alert" className="error">
          {errorMessage(action.error)}
        </p>
      )}
      {editing && (
        <EmailEditModal
          preview={preview}
          busy={action.isPending}
          onClose={() => setEditing(false)}
          onSave={(draft) => void perform('edit', draft)}
        />
      )}
    </section>
  );
}
