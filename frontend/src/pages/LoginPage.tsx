import { Mail, ArrowRight, ShieldCheck, Search, PenLine } from 'lucide-react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
export function LoginPage() {
  const auth = useAuth(),
    [params] = useSearchParams();
  if (auth.data) return <Navigate to="/" replace />;
  return (
    <main className="login">
      <div className="login-card">
        <div className="empty-icon">
          <Mail size={32} />
        </div>
        <span className="eyebrow">YOUR INBOX, WITH A LITTLE INTELLIGENCE</span>
        <h1>Gmail AI Agent</h1>
        <p className="login-intro">
          Less time in your inbox.
          <br />
          More space for everything else.
        </p>
        <div className="login-features">
          <p>
            <Search size={18} />
            Find and understand your emails
          </p>
          <p>
            <PenLine size={18} />
            Turn a thought into a thoughtful email
          </p>
          <p>
            <ShieldCheck size={18} />
            Review and approve before anything sends
          </p>
        </div>
        <button className="primary connect" disabled={auth.isPending} onClick={auth.connect}>
          {auth.isPending ? 'Checking your session…' : 'Connect with Google'}
          <ArrowRight size={18} />
        </button>
        {params.get('error') && (
          <p role="alert" className="error">
            {params.get('error') === 'revocation_failed'
              ? 'Disconnected locally, but Google revocation failed. Remove this app’s access in your Google Account security settings.'
              : 'Google connection failed. Please try again and grant both Gmail permissions.'}
          </p>
        )}
        <p className="privacy">
          We request your profile, Gmail read access and permission to send emails you explicitly
          approve. Your chat and relevant email content are sent to Google Gemini for AI
          processing.
          You can disconnect and delete local conversations at any time.
        </p>
      </div>
      <footer>Read thoughtfully. Send intentionally.</footer>
    </main>
  );
}
