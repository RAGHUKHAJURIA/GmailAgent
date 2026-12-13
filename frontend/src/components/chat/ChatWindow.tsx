import { useEffect, useRef } from 'react';
import { Mail, LoaderCircle } from 'lucide-react';
import type { History } from '../../types';
import { ChatMessage } from './ChatMessage';
export function ChatWindow({
  history,
  busy,
  suggest,
}: {
  history?: History;
  busy: boolean;
  suggest: (text: string) => void;
}) {
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(
    () => bottom.current?.scrollIntoView({ behavior: 'smooth' }),
    [history?.messages.length, busy],
  );
  return (
    <div className="chat-window" aria-live="polite">
      {!history?.messages.length ? (
        <div className="empty">
          <div className="empty-icon">
            <Mail size={30} />
          </div>
          <h1>A little help with your inbox.</h1>
          <p>
            Find what matters. Write with confidence.
            <br />
            You always decide what gets sent.
          </p>
          <div className="suggestions">
            {[
              'Show my latest five unread emails',
              'Find emails related to placements',
              'Write an email requesting leave tomorrow',
            ].map((text) => (
              <button key={text} disabled={busy} onClick={() => suggest(text)}>
                {text}
                <span>↗</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        history.messages.map((message) => (
          <ChatMessage
            key={message.id}
            message={message}
            approvals={history.approvals}
            busy={busy}
          />
        ))
      )}
      {busy && (
        <div className="thinking">
          <LoaderCircle size={16} className="spin" />
          Working on your request…
        </div>
      )}
      <div ref={bottom} />
    </div>
  );
}
