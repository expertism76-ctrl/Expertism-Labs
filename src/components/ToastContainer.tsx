import React from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';
import { ToastItem } from '../types/database';
import { AnimatePresence, motion } from 'motion/react';

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
      <AnimatePresence>
        {toasts.map((toast) => {
          const styles =
            toast.type === 'error'
              ? 'bg-rose-950/95 border-rose-500/40 text-rose-100'
              : toast.type === 'warning'
              ? 'bg-amber-950/95 border-amber-500/40 text-amber-100'
              : toast.type === 'info'
              ? 'bg-slate-900/95 border-cyan-500/40 text-cyan-100'
              : 'bg-slate-900/95 border-emerald-500/40 text-emerald-100';

          const Icon =
            toast.type === 'error'
              ? XCircle
              : toast.type === 'warning'
              ? AlertTriangle
              : toast.type === 'info'
              ? Info
              : CheckCircle2;

          const iconColor =
            toast.type === 'error'
              ? 'text-rose-400'
              : toast.type === 'warning'
              ? 'text-amber-400'
              : toast.type === 'info'
              ? 'text-cyan-400'
              : 'text-emerald-400';

          return (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.96 }}
              className={`pointer-events-auto rounded-2xl border p-3.5 shadow-2xl backdrop-blur-md flex items-start gap-3 ${styles}`}
            >
              <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold leading-snug">{toast.title}</p>
                {toast.message && (
                  <p className="text-[11px] opacity-85 mt-0.5 leading-relaxed break-words">
                    {toast.message}
                  </p>
                )}
              </div>
              <button
                onClick={() => onDismiss(toast.id)}
                className="p-1 rounded-lg opacity-60 hover:opacity-100 transition-opacity"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
