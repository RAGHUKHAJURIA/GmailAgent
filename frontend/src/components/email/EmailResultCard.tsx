import type { EmailResult } from '../../types';
export function EmailResultCard({ email }: { email: EmailResult }) {
  return (
    <article className="email-result">
      <div className="result-top">
        <strong>{email.sender ?? 'Sender unavailable'}</strong>
        {email.date && <time>{email.date}</time>}
      </div>
      <h3>{email.subject ?? 'Subject unavailable'}</h3>
      {email.snippet && <p>{email.snippet}</p>}
      {email.summary && <p>{email.summary}</p>}
      {email.content && (
        <details>
          <summary>Read relevant content</summary>
          <div className="email-body">{email.content}</div>
        </details>
      )}
      {email.id && <small className="muted">Message {email.id}</small>}
    </article>
  );
}
