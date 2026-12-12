"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, BellRing, CheckCheck, Inbox, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import type { NotificationItem } from "@/lib/types";
import { useSocket } from "./socket-provider";

const TYPE_STYLES = {
  success: {
    icon: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
    dot: "bg-emerald-400",
  },
  error: {
    icon: "bg-rose-500/10 text-rose-400 border-rose-500/20",
    dot: "bg-rose-400",
  },
  info: {
    icon: "bg-sky-500/10 text-sky-400 border-sky-500/20",
    dot: "bg-sky-400",
  },
};

export default function NotificationBell() {
  const { socket } = useSocket();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [marking, setMarking] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const unread = notifications.filter((notification) => !notification.read).length;

  useEffect(() => {
    let cancelled = false;

    api
      .getNotifications()
      .then((items) => {
        if (!cancelled) setNotifications(items);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!socket) return;

    const onNotification = (notification: NotificationItem) => {
      setNotifications((current) => [
        notification,
        ...current.filter((item) => item.id !== notification.id),
      ].slice(0, 30));
    };

    const onCleared = () => setNotifications([]);

    socket.on("notification", onNotification);
    socket.on("notifications:cleared", onCleared);

    return () => {
      socket.off("notification", onNotification);
      socket.off("notifications:cleared", onCleared);
    };
  }, [socket]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const markAllRead = async () => {
    if (marking || unread === 0) return;
    setMarking(true);
    try {
      await api.markAllNotificationsRead();
      setNotifications((current) => current.map((item) => ({ ...item, read: true })));
    } catch {
      // The dropdown remains usable if the request fails; the next refresh fixes it.
    } finally {
      setMarking(false);
    }
  };

  const markOneRead = (notification: NotificationItem) => {
    if (notification.read) return;
    setNotifications((current) =>
      current.map((item) => (item.id === notification.id ? { ...item, read: true } : item)),
    );
    void api.markNotificationRead(notification.id).catch(() => undefined);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-zinc-400 transition hover:border-white/20 hover:text-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500/40"
        aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`}
        aria-expanded={open}
      >
        {open ? <BellRing className="h-[17px] w-[17px]" /> : <Bell className="h-[17px] w-[17px]" />}
        {unread > 0 ? (
          <motion.span
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-zinc-950 bg-emerald-500 px-1 text-[9px] font-bold text-emerald-950"
          >
            {unread > 9 ? "9+" : unread}
          </motion.span>
        ) : null}
      </button>

      <AnimatePresence>
        {open ? (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="absolute right-0 top-11 z-50 w-[min(90vw,370px)] overflow-hidden rounded-xl border border-white/10 bg-[#0b0b0e] shadow-panel backdrop-blur-xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-zinc-100">Notifications</p>
                <p className="text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                  {unread > 0 ? `${unread} unread` : "All caught up"}
                </p>
              </div>
              <button
                type="button"
                onClick={markAllRead}
                disabled={unread === 0 || marking}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-medium text-zinc-400 transition hover:bg-white/5 hover:text-zinc-200 disabled:opacity-40"
              >
                {marking ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <CheckCheck className="h-3.5 w-3.5" />
                )}
                Mark all read
              </button>
            </div>

            <div className="max-h-[min(60vh,420px)] overflow-y-auto">
              {loading ? (
                <div className="flex items-center justify-center gap-2 px-4 py-10 text-xs text-zinc-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading notifications…
                </div>
              ) : notifications.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-zinc-500">
                    <Inbox className="h-4 w-4" />
                  </span>
                  <p className="mt-3 text-sm font-medium text-zinc-300">No notifications yet</p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Deployment results will land here in real time.
                  </p>
                </div>
              ) : (
                notifications.map((notification) => {
                  const style = TYPE_STYLES[notification.type] ?? TYPE_STYLES.info;

                  return (
                    <button
                      key={notification.id}
                      type="button"
                      onClick={() => markOneRead(notification)}
                      className={`flex w-full items-start gap-3 border-b border-white/[0.05] px-4 py-3 text-left transition last:border-b-0 hover:bg-white/[0.035] ${
                        notification.read ? "opacity-65" : ""
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${style.icon}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-2">
                          <span className="text-xs font-semibold text-zinc-200">
                            {notification.title}
                          </span>
                          <span className="shrink-0 text-[10px] text-zinc-600">
                            {timeAgo(notification.createdAt)}
                          </span>
                        </span>
                        <span className="mt-1 block text-[11px] leading-4 text-zinc-500">
                          {notification.message}
                        </span>
                      </span>
                      {!notification.read ? (
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
