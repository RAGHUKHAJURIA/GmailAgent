import { useEffect, useRef, useState } from 'react';
import type { Preview } from '../../types';
export function EmailEditModal({
  preview,
  busy,
  onSave,
  onClose,
}: {
  preview: Preview;
  busy: boolean;
  onSave: (draft: { recipientEmail: string; subject: string; body: string }) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    [recipientEmail, setRecipient] = useState(preview.to),
    [subject, setSubject] = useState(preview.subject),
    [body, setBody] = useState(preview.body);
  useEffect(() => {
    dialog.current?.showModal();
    const node = dialog.current;
    return () => node?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="edit-title"
      onCancel={(e) => {
        if (busy) e.preventDefault();
        else onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ recipientEmail, subject, body });
        }}
      >
        <h2 id="edit-title">Edit email</h2>
        <p>Saving creates a new version that needs fresh approval.</p>
        <label>
          Recipient
          <input
            autoFocus
            type="email"
            required
            maxLength={254}
            value={recipientEmail}
            onChange={(e) => setRecipient(e.target.value)}
          />
        </label>
        <label>
          Subject
          <input
            required
            maxLength={200}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
        </label>
        <label>
          Email body
          <textarea
            rows={10}
            required
            maxLength={20000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        <div className="actions">
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !subject.trim() || !body.trim()}>
            Save revised draft
          </button>
        </div>
      </form>
    </dialog>
  );
}
