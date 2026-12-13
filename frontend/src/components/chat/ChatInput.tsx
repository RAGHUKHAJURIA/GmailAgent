import { useRef, useState } from 'react';
import { ArrowUp, LoaderCircle } from 'lucide-react';
export function ChatInput({
  onSend,
  busy,
}: {
  onSend: (message: string) => Promise<unknown>;
  busy: boolean;
}) {
  const [text, setText] = useState('');
  const submitting = useRef(false);
  async function submit() {
    if (!text.trim() || busy || submitting.current) return;
    submitting.current = true;
    try {
      await onSend(text.trim());
      setText('');
    } finally {
      submitting.current = false;
    }
  }
  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label className="sr-only" htmlFor="chat-input">
        Message Gmail AI Agent
      </label>
      <textarea
        id="chat-input"
        placeholder="Ask about your inbox, or write an email…"
        maxLength={8000}
        rows={2}
        value={text}
        disabled={busy}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void submit();
          }
        }}
      />
      <div className="composer-footer">
        <span>{text.length}/8000 · Shift+Enter for a new line</span>
        <button
          className="primary icon-button"
          aria-label="Send message"
          disabled={busy || !text.trim()}
        >
          {busy ? <LoaderCircle className="spin" size={18} /> : <ArrowUp size={18} />}
        </button>
      </div>
    </form>
  );
}
