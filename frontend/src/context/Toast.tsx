import { createContext, useContext, useState, type ReactNode } from 'react';
const ToastContext = createContext<(message: string) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('');
  function notify(text: string) {
    setMessage(text);
    window.setTimeout(() => setMessage(''), 6000);
  }
  return (
    <ToastContext.Provider value={notify}>
      {children}
      {message && (
        <div role="status" className="toast">
          {message}
          <button aria-label="Dismiss notification" onClick={() => setMessage('')}>
            ×
          </button>
        </div>
      )}
    </ToastContext.Provider>
  );
}
export const useToast = () => useContext(ToastContext);
