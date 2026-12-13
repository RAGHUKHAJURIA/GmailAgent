import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../hooks/useAuth';
import { useChat } from '../hooks/useChat';
import { get, mutate, errorMessage } from '../services/api';
import type { Conversation, History } from '../types';
import { Sidebar } from '../components/layout/Sidebar';
import { Header } from '../components/layout/Header';
import { ChatWindow } from '../components/chat/ChatWindow';
import { ChatInput } from '../components/chat/ChatInput';
import { useToast } from '../context/Toast';
export function ChatPage() {
  const auth = useAuth(),
    { conversationId } = useParams(),
    navigate = useNavigate(),
    client = useQueryClient(),
    notify = useToast();
  const [sidebar, setSidebar] = useState(false),
    [creating, setCreating] = useState(false),
    [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');
  const chat = useChat(conversationId ?? '');
  const conversations = useQuery({
    queryKey: ['conversations'],
    queryFn: () => get<Conversation[]>('/conversations'),
    enabled: !!auth.data,
  });
  const history = useQuery({
    queryKey: ['history', conversationId],
    queryFn: () => get<History>(`/conversations/${conversationId}/messages`),
    enabled: !!auth.data && !!conversationId,
    refetchInterval: 5000,
  });
  async function refresh() {
    await client.invalidateQueries({ queryKey: ['conversations'] });
  }
  async function create() {
    const c = await mutate<Conversation>('post', '/conversations', {});
    await refresh();
    navigate(`/c/${c.id}`);
    setSidebar(false);
    return c;
  }
  async function send(message: string) {
    try {
      if (!conversationId) {
        setCreating(true);
        const c = await create();
        await mutate('post', '/chat', {
          conversationId: c.id,
          clientMessageId: crypto.randomUUID(),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          message,
        });
        await client.invalidateQueries({ queryKey: ['history', c.id] });
      } else await chat.mutateAsync(message);
    } catch (e) {
      notify(errorMessage(e));
    } finally {
      setCreating(false);
    }
  }
  if (auth.isPending)
    return (
      <div className="loading" role="status">
        Restoring your session…
      </div>
    );
  if (!auth.data) return <Navigate to="/login" replace />;
  return (
    <div className={`app-shell ${dark ? 'dark' : ''}`}>
      <Sidebar
        conversations={conversations.data ?? []}
        user={auth.data}
        active={conversationId}
        open={sidebar}
        close={() => setSidebar(false)}
        select={(id) => navigate(`/c/${id}`)}
        create={() => void create().catch((e) => notify(errorMessage(e)))}
        rename={(id, title) =>
          void mutate('patch', `/conversations/${id}`, { title })
            .then(refresh)
            .catch((e) => notify(errorMessage(e)))
        }
        remove={(id) =>
          void mutate('delete', `/conversations/${id}`)
            .then(async () => {
              await refresh();
              if (id === conversationId) navigate('/');
            })
            .catch((e) => notify(errorMessage(e)))
        }
        leave={(disconnect) => void auth.leave(disconnect).catch((e) => notify(errorMessage(e)))}
      />
      <main className="main-chat">
        <Header
          toggleSidebar={() => setSidebar(!sidebar)}
          dark={dark}
          toggleDark={() => {
            localStorage.setItem('theme', dark ? 'light' : 'dark');
            setDark(!dark);
          }}
        />
        {(history.isError || conversations.isError) && (
          <p className="banner error" role="alert">
            {errorMessage(history.error ?? conversations.error)}{' '}
            <button
              onClick={() => {
                void history.refetch();
                void conversations.refetch();
                void auth.refetch();
              }}
            >
              Retry / restore session
            </button>
          </p>
        )}
        {history.isPending && conversationId ? (
          <div className="loading">Loading conversation…</div>
        ) : (
          <ChatWindow
            history={history.data}
            busy={chat.isPending || creating}
            suggest={(text) => void send(text)}
          />
        )}
        <div className="input-area">
          <ChatInput busy={chat.isPending || creating} onSend={send} />
          <p className="input-note">AI can make mistakes. Review email details before approving.</p>
        </div>
      </main>
    </div>
  );
}
