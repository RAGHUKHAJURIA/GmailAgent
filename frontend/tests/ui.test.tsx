import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { ChatInput } from '../src/components/chat/ChatInput';
import { EmailPreviewCard } from '../src/components/email/EmailPreviewCard';
import { EmailEditModal } from '../src/components/email/EmailEditModal';
import { EmailResultCard } from '../src/components/email/EmailResultCard';
import { LoginPage } from '../src/pages/LoginPage';
import { useAuth } from '../src/hooks/useAuth';
import { get, mutate } from '../src/services/api';
import type { Preview } from '../src/types';
vi.mock('../src/services/api', () => ({
  get: vi.fn(),
  mutate: vi.fn(),
  setCsrf: vi.fn(),
  api: { defaults: { baseURL: 'http://localhost:8000/api/v1' } },
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : 'Error'),
}));
const preview: Preview = {
  approvalId: 'approval',
  conversationId: 'conversation',
  draftVersion: 1,
  from: 'me@example.com',
  to: 'professor@example.com',
  subject: 'Extension',
  body: 'Please allow two more days.',
  status: 'PENDING',
  expiresAt: new Date(Date.now() + 1800000).toISOString(),
};
function wrap(node: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.mocked(get).mockReset();
  vi.mocked(mutate).mockReset();
});
describe('chat input', () => {
  it('sends Enter but preserves Shift+Enter', async () => {
    const onSend = vi.fn().mockResolvedValue(undefined);
    render(<ChatInput onSend={onSend} busy={false} />);
    const user = userEvent.setup(),
      input = screen.getByRole('textbox');
    await user.type(input, 'Hello');
    await user.keyboard('{Shift>}{Enter}{/Shift}there');
    expect(onSend).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    expect(onSend).toHaveBeenCalledWith('Hello\nthere');
  });
  it('prevents blank and duplicate submissions', async () => {
    let done: () => void = () => {};
    const onSend = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          done = resolve;
        }),
    );
    render(<ChatInput onSend={onSend} busy={false} />);
    expect(screen.getByLabelText('Send message')).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Hello' } });
    fireEvent.click(screen.getByLabelText('Send message'));
    fireEvent.click(screen.getByLabelText('Send message'));
    expect(onSend).toHaveBeenCalledTimes(1);
    done();
  });
  it('disables input while loading', () => {
    render(<ChatInput onSend={vi.fn()} busy />);
    expect(screen.getByRole('textbox')).toBeDisabled();
    expect(screen.getByLabelText('Send message')).toBeDisabled();
  });
});
describe('email workflow', () => {
  it('renders exact stored preview and does not send on view', () => {
    wrap(<EmailPreviewCard preview={preview} />);
    expect(screen.getByText(preview.body)).toBeInTheDocument();
    expect(screen.getByText(preview.to)).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();
  });
  it('approves with ID and version only, then confirms', async () => {
    vi.mocked(mutate).mockResolvedValue({ ...preview, status: 'SENT' });
    wrap(<EmailPreviewCard preview={preview} />);
    await userEvent.click(screen.getByRole('button', { name: 'Approve and Send' }));
    await waitFor(() =>
      expect(mutate).toHaveBeenCalledWith('post', '/approvals/approval/approve', {
        draftVersion: 1,
      }),
    );
  });
  it('rejects using a separate explicit action', async () => {
    vi.mocked(mutate).mockResolvedValue({ ...preview, status: 'REJECTED' });
    wrap(<EmailPreviewCard preview={preview} />);
    await userEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(mutate).toHaveBeenCalledWith('post', '/approvals/approval/reject', { draftVersion: 1 });
  });
  it('prevents duplicate approval clicks', async () => {
    vi.mocked(mutate).mockReturnValue(new Promise(() => {}));
    wrap(<EmailPreviewCard preview={preview} />);
    const button = screen.getByRole('button', { name: 'Approve and Send' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(mutate).toHaveBeenCalledTimes(1));
    expect(button).toBeDisabled();
  });
  it.each(['SENDING', 'SENT', 'REJECTED', 'SUPERSEDED', 'EXPIRED', 'FAILED', 'UNKNOWN'] as const)(
    'disables processed %s approval',
    (status) => {
      wrap(<EmailPreviewCard preview={{ ...preview, status }} />);
      expect(screen.getByRole('button', { name: 'Approve and Send' })).toBeDisabled();
    },
  );
  it('disables expired pending draft', () => {
    wrap(<EmailPreviewCard preview={{ ...preview, expiresAt: new Date(0).toISOString() }} />);
    expect(screen.getByText('EXPIRED')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve and Send' })).toBeDisabled();
  });
  it('shows server error without claiming success', async () => {
    vi.mocked(mutate).mockRejectedValue(new Error('Stale version'));
    wrap(<EmailPreviewCard preview={preview} />);
    await userEvent.click(screen.getByRole('button', { name: 'Approve and Send' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Stale version');
    expect(screen.queryByText(/Email sent successfully/)).not.toBeInTheDocument();
  });
  it('manual edit saves revised content without sending', async () => {
    const save = vi.fn();
    render(<EmailEditModal preview={preview} busy={false} onSave={save} onClose={vi.fn()} />);
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText('Subject'));
    await user.type(screen.getByLabelText('Subject'), 'New subject');
    await user.click(screen.getByRole('button', { name: 'Save revised draft' }));
    expect(save).toHaveBeenCalledWith({
      recipientEmail: preview.to,
      subject: 'New subject',
      body: preview.body,
    });
    expect(mutate).not.toHaveBeenCalled();
  });
  it('renders malicious email HTML as text', () => {
    const { container } = render(
      <EmailResultCard email={{ subject: 'Test', content: '<script>alert(1)</script>' }} />,
    );
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByText('<script>alert(1)</script>')).toBeInTheDocument();
  });
});
describe('authentication', () => {
  it('shows login, permission and AI disclosure', async () => {
    vi.mocked(get).mockRejectedValue(new Error('Unauthenticated'));
    wrap(<LoginPage />);
    expect(await screen.findByRole('button', { name: 'Connect with Google' })).toBeEnabled();
    expect(screen.getByText(/sent to Google Gemini for AI processing/)).toBeInTheDocument();
  });
  it('restores account from server session', async () => {
    vi.mocked(get).mockResolvedValue({
      user: { id: '1', email: 'me@example.com' },
      csrfToken: 'csrf',
    });
    function Account() {
      const auth = useAuth();
      return <p>{auth.data?.email ?? 'Loading'}</p>;
    }
    wrap(<Account />);
    expect(await screen.findByText('me@example.com')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/auth/me');
  });
});
