import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export interface ToastItem { id: number; type: 'success' | 'error' | 'info'; message: string }

export function Toasts({ items, onDismiss }: { items: ToastItem[]; onDismiss: (id: number) => void }) {
  return <div className="toast-stack">{items.map((toast) => {
    const Icon = toast.type === 'success' ? CheckCircle2 : toast.type === 'error' ? AlertCircle : Info;
    return <div className={`toast ${toast.type}`} key={toast.id}><Icon size={18} /><span>{toast.message}</span><button onClick={() => onDismiss(toast.id)}><X size={14} /></button><i /></div>;
  })}</div>;
}
