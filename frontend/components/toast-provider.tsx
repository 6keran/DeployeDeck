"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Info, X, XCircle } from "lucide-react";
import { useSocket } from "./socket-provider";
import type { NotificationItem } from "@/lib/types";

type ToastType = "success" | "error" | "info";

interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  duration: number;
}

interface ToastInput {
  type: ToastType;
  title: string;
  message?: string;
  duration?: number;
}

interface ToastContextValue {
  pushToast: (toast: ToastInput) => void;
}

const ToastContext = createContext<ToastContextValue>({ pushToast: () => undefined });

const TOAST_STYLES: Record<
  ToastType,
  {
    border: string;
    iconWrap: string;
    icon: typeof CheckCircle2;
    bar: string;
    glow: string;
  }
> = {
  success: {
    border: "border-emerald-500/30",
    iconWrap: "bg-emerald-500/10 text-emerald-400",
    icon: CheckCircle2,
    bar: "bg-emerald-400",
    glow: "shadow-[0_0_35px_-18px_rgba(16,185,129,0.8)]",
  },
  error: {
    border: "border-rose-500/30",
    iconWrap: "bg-rose-500/10 text-rose-400",
    icon: XCircle,
    bar: "bg-rose-400",
    glow: "shadow-[0_0_35px_-18px_rgba(244,63,94,0.8)]",
  },
  info: {
    border: "border-sky-500/30",
    iconWrap: "bg-sky-500/10 text-sky-400",
    icon: Info,
    bar: "bg-sky-400",
    glow: "shadow-[0_0_35px_-18px_rgba(14,165,233,0.8)]",
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const counter = useRef(0);
  const { socket } = useSocket();

  const dismiss = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const pushToast = useCallback(
    (input: ToastInput) => {
      counter.current += 1;
      const id = `toast-${Date.now()}-${counter.current}`;
      const duration = input.duration ?? 6_500;

      setToasts((current) => [...current.slice(-3), { ...input, id, duration }]);

      const timer = setTimeout(() => {
        setToasts((current) => current.filter((toast) => toast.id !== id));
        timers.current.delete(id);
      }, duration);

      timers.current.set(id, timer);
    },
    [],
  );

  useEffect(() => {
    if (!socket) return;

    const onNotification = (notification: NotificationItem) => {
      pushToast({
        type: notification.type,
        title: notification.title,
        message: notification.message,
        duration: notification.type === "error" ? 8_000 : 6_500,
      });
    };

    socket.on("notification", onNotification);
    return () => {
      socket.off("notification", onNotification);
    };
  }, [socket, pushToast]);

  useEffect(() => {
    const activeTimers = timers.current;
    return () => {
      for (const timer of activeTimers.values()) clearTimeout(timer);
      activeTimers.clear();
    };
  }, []);

  const value = useMemo(() => ({ pushToast }), [pushToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}

      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed bottom-4 right-4 z-[130] flex w-[min(92vw,400px)] flex-col gap-3 sm:bottom-6 sm:right-6"
      >
        <AnimatePresence initial={false} mode="popLayout">
          {toasts.map((toast) => {
            const style = TOAST_STYLES[toast.type];
            const Icon = style.icon;

            return (
              <motion.div
                key={toast.id}
                layout
                initial={{ opacity: 0, x: 56, scale: 0.94 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: 70, scale: 0.95, transition: { duration: 0.18 } }}
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className={`pointer-events-auto relative overflow-hidden rounded-xl border bg-[#0c0c10]/95 p-3.5 pr-9 backdrop-blur-xl ${style.border} ${style.glow}`}
              >
                <div className="flex items-start gap-3">
                  <span
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${style.iconWrap}`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-zinc-100">{toast.title}</p>
                    {toast.message ? (
                      <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-zinc-400">
                        {toast.message}
                      </p>
                    ) : null}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => dismiss(toast.id)}
                  className="absolute right-2.5 top-2.5 rounded-md p-1 text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200"
                  aria-label="Dismiss notification"
                >
                  <X className="h-3.5 w-3.5" />
                </button>

                <motion.div
                  className={`absolute inset-x-0 bottom-0 h-[2px] ${style.bar}`}
                  initial={{ width: "100%" }}
                  animate={{ width: "0%" }}
                  transition={{ duration: toast.duration / 1_000, ease: "linear" }}
                />
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}
