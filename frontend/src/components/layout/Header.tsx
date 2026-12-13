import { Menu, Moon, Sun, ShieldCheck } from 'lucide-react';
export function Header({
  toggleSidebar,
  dark,
  toggleDark,
}: {
  toggleSidebar: () => void;
  dark: boolean;
  toggleDark: () => void;
}) {
  return (
    <header>
      <button
        className="icon-button mobile-menu"
        aria-label="Toggle conversations"
        onClick={toggleSidebar}
      >
        <Menu size={20} />
      </button>
      <div>
        <strong>Gmail AI Agent</strong>
        <span className="header-subtitle">
          <ShieldCheck size={13} />
          You approve every send
        </span>
      </div>
      <button
        className="icon-button theme-button"
        onClick={toggleDark}
        aria-label={dark ? 'Use light mode' : 'Use dark mode'}
      >
        {dark ? <Sun size={19} /> : <Moon size={19} />}
      </button>
    </header>
  );
}
