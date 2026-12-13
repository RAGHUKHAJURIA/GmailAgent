import { Plus, Mail, LogOut, Unplug, PenLine, Trash2, X } from 'lucide-react';
import type { Conversation, User } from '../../types';
export function Sidebar({
  conversations,
  user,
  active,
  open,
  close,
  select,
  create,
  rename,
  remove,
  leave,
}: {
  conversations: Conversation[];
  user: User;
  active?: string;
  open: boolean;
  close: () => void;
  select: (id: string) => void;
  create: () => void;
  rename: (id: string, title: string) => void;
  remove: (id: string) => void;
  leave: (disconnect: boolean) => void;
}) {
  return (
    <>
      <button
        className={`sidebar-backdrop ${open ? 'visible' : ''}`}
        aria-label="Close conversations"
        onClick={close}
      />
      <aside className={open ? 'open' : ''}>
        <div className="brand">
          <Mail size={21} />
          <strong>Gmail Agent</strong>
          <button className="icon-button mobile-menu" aria-label="Close sidebar" onClick={close}>
            <X size={18} />
          </button>
        </div>
        <button className="new-chat" onClick={create}>
          <Plus size={18} />
          New chat
        </button>
        <div className="section-label">CONVERSATIONS</div>
        <nav aria-label="Conversations">
          {conversations.map((c) => (
            <div className={`conversation ${active === c.id ? 'active' : ''}`} key={c.id}>
              <button
                className="conversation-title"
                onClick={() => {
                  select(c.id);
                  close();
                }}
              >
                {c.title}
              </button>
              <button
                className="icon-button"
                aria-label={`Rename ${c.title}`}
                onClick={() => {
                  const title = window.prompt('Conversation title', c.title);
                  if (title?.trim()) rename(c.id, title.trim());
                }}
              >
                <PenLine size={13} />
              </button>
              <button
                className="icon-button"
                aria-label={`Delete ${c.title}`}
                onClick={() => {
                  if (
                    window.confirm(
                      'Delete this local conversation? Gmail messages will not be deleted.',
                    )
                  )
                    remove(c.id);
                }}
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </nav>
        <div className="account">
          <div className="account-avatar">{(user.fullName ?? user.email)[0].toUpperCase()}</div>
          <div>
            <strong>{user.fullName ?? 'Connected account'}</strong>
            <small>{user.email}</small>
          </div>
        </div>
        <div className="account-actions">
          <button onClick={() => leave(false)}>
            <LogOut size={15} />
            Log out
          </button>
          <button
            onClick={() => {
              if (
                window.confirm(
                  'Disconnect Gmail, invalidate pending drafts and revoke access? Local chats remain until you delete them.',
                )
              )
                leave(true);
            }}
          >
            <Unplug size={15} />
            Disconnect Gmail
          </button>
        </div>
      </aside>
    </>
  );
}
