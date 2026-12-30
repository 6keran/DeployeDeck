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
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useSocket } from "./socket-provider";
import type { NotificationItem } from "@/lib/types";

type ToastType = "success" | "error" | "info";

interface ToastAction {
  label: string;
  href?: string;
  onClick?: () => void;
}

interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  action?: ToastAction;
}

interface ToastInput {
  type: ToastType;
  title: string;
  message?: string;
  duration?: number;
  action?: ToastAction;
}

interface ToastContextValue {
  pushToast: (toast: ToastInput) => void;
}

const ToastContext = createContext<ToastContextValue>({ pushToast: () => undefined });

const TOAST_STYLES: Record<
  ToastType,
  { icon: typeof Info; iconWrap: string; accent: string }
> = {
  success: {
    icon: CheckCircle2,
    iconWrap: "border-[#22c55e]/25 bg-[#22c55e]/10 text-[#22c55e]",
    accent: "bg-[#22c55e]",
  },
  error: {
    icon: AlertTriangle,
    iconWrap: "border-danger/25 bg-danger/10 text-danger",
    accent: "bg-danger",
  },
  info: {
    icon: Info,
    iconWrap: "border-line bg-raised text-fg",
    accent: "bg-fg",
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const counter = useRef(0);
  const { socket } = useSocket();
  const prefersReducedMotion = useReducedMotion();

  const dismiss = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const pushToast = useCallback((input: ToastInput) => {
    counter.current += 1;
    const id = `toast-${Date.now()}-${counter.current}`;
    const duration = input.duration ?? 6_500;

    setToasts((current) => [
      ...current.slice(-3),
      { id, type: input.type, title: input.title, message: input.message, action: input.action },
    ]);

    const timer = setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
      timers.current.delete(id);
    }, duration);

    timers.current.set(id, timer);
  }, []);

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
        className="pointer-events-none fixed bottom-4 right-4 z-[130] flex w-[min(92vw,390px)] flex-col gap-2.5 sm:bottom-5 sm:right-5"
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast) => {
            const style = TOAST_STYLES[toast.type];
            const Icon = style.icon;

            return (
              <motion.div
                key={toast.id}
                layout
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.985 }}
                animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 12, scale: 0.99 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="pointer-events-auto relative overflow-hidden rounded-lg border border-line bg-panel p-3.5 pr-9 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
              >
                <span className={`absolute inset-y-0 left-0 w-0.5 ${style.accent}`} />
                <div className="flex items-start gap-3">
                  <span
                    className={`grid h-7 w-7 shrink-0 place-items-center rounded-md border ${style.iconWrap}`}
                  >
                    <Icon className="h-[15px] w-[15px]" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0 pt-0.5">
                    <p className="text-[12.5px] font-medium leading-4 text-fg">{toast.title}</p>
                    {toast.message ? (
                      <p className="mt-1 line-clamp-2 text-[11.5px] leading-[1.5] text-muted">
                        {toast.message}
                      </p>
                    ) : null}
                    {toast.action ? (
                      <div className="mt-2">
                        {toast.action.href ? (
                          <a
                            href={toast.action.href}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() => dismiss(toast.id)}
                            className="inline-flex h-6 items-center gap-1 rounded border border-line bg-raised px-2 text-[11px] font-medium text-fg transition-colors duration-150 hover:border-line-strong hover:bg-[#202024]"
                          >
                            {toast.action.label}
                          </a>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              toast.action?.onClick?.();
                              dismiss(toast.id);
                            }}
                            className="inline-flex h-6 items-center gap-1 rounded border border-line bg-raised px-2 text-[11px] font-medium text-fg transition-colors duration-150 hover:border-line-strong hover:bg-[#202024]"
                          >
                            {toast.action.label}
                          </button>
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => dismiss(toast.id)}
                  className="absolute right-2 top-2 rounded-md p-1 text-dim transition-colors duration-150 hover:bg-raised hover:text-fg"
                  aria-label="Dismiss notification"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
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
