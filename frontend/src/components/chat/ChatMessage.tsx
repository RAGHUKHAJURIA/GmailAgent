import { Mail } from 'lucide-react';
import type { Message, StoredApproval } from '../../types';
import { toPreview } from '../../types';
import { EmailPreviewCard } from '../email/EmailPreviewCard';
import { EmailResultCard } from '../email/EmailResultCard';
export function ChatMessage({
  message,
  approvals,
  busy,
}: {
  message: Message;
  approvals: StoredApproval[];
  busy: boolean;
}) {
  const approval = approvals.find((a) => a.id === message.metadataJson?.approvalId);
  return (
    <div className={`message ${message.role.toLowerCase()}`}>
      {message.role === 'ASSISTANT' && (
        <div className="avatar">
          <Mail size={16} />
        </div>
      )}
      <div className="message-content">
        <div className="speaker">{message.role === 'USER' ? 'You' : 'Gmail AI Agent'}</div>
        <p className={message.messageType === 'ERROR' ? 'error' : ''}>{message.content}</p>
        {approval && <EmailPreviewCard preview={toPreview(approval)} chatBusy={busy} />}{' '}
        {message.metadataJson?.results?.map((email, i) => (
          <EmailResultCard key={email.id ?? i} email={email} />
        ))}
      </div>
    </div>
  );
}
