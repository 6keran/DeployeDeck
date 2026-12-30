"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Bell,
  BellRing,
  CheckCheck,
  CheckCircle2,
  Info,
  Inbox,
  Loader2,
} from "lucide-react";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import type { NotificationItem } from "@/lib/types";
import { useSocket } from "./socket-provider";

const TYPE_STYLES = {
  success: {
    icon: CheckCircle2,
    wrap: "border-accent/15 bg-accent/[0.08] text-accent",
  },
  error: {
    icon: AlertCircle,
    wrap: "border-danger/15 bg-danger/[0.08] text-danger",
  },
  info: {
    icon: Info,
    wrap: "border-sky-400/15 bg-sky-400/[0.08] text-sky-300",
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
      setNotifications((current) =>
        [notification, ...current.filter((item) => item.id !== notification.id)].slice(0, 30),
      );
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
      // The dropdown remains usable if the request fails.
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
        className="icon-btn relative"
        aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`}
        aria-expanded={open}
        aria-haspopup="true"
      >
        {open ? (
          <span className="sr-only">Close</span>
        ) : null}
        {open ? <BellRing className="h-[15px] w-[15px]" strokeWidth={1.75} /> : <Bell className="h-[15px] w-[15px]" strokeWidth={1.75} />}
        {unread > 0 ? (
          <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-[#fafafa] px-1 text-[9px] font-semibold leading-none text-[#09090b] tabular-nums">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute right-0 top-10 z-50 w-[min(92vw,380px)] overflow-hidden rounded-lg border border-line bg-panel shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <div className="flex items-center justify-between border-b border-line bg-chrome px-4 py-3">
            <div className="flex items-center gap-2">
              <p className="text-[12.5px] font-medium text-fg">Notifications</p>
              {unread > 0 ? (
                <span className="rounded-md bg-raised px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-fg">
                  {unread}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={markAllRead}
              disabled={unread === 0 || marking}
              className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] font-medium text-dim transition-colors duration-150 hover:bg-raised hover:text-fg disabled:opacity-40"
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
              <div className="flex items-center justify-center gap-2 px-4 py-12 text-[11.5px] text-dim">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading notifications…
              </div>
            ) : notifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <span className="grid h-10 w-10 place-items-center rounded-lg border border-line bg-raised text-dim">
                  <Inbox className="h-4 w-4" />
                </span>
                <p className="mt-3 text-[12px] font-medium text-fg">Inbox zero</p>
                <p className="mt-1 text-[11px] text-dim">
                  Deployment results will show up here.
                </p>
              </div>
            ) : (
              notifications.map((notification) => {
                const style = TYPE_STYLES[notification.type] ?? TYPE_STYLES.info;
                const Icon = style.icon;

                return (
                  <button
                    key={notification.id}
                    type="button"
                    onClick={() => markOneRead(notification)}
                    className={`flex w-full items-start gap-3 border-b border-line/70 px-4 py-3 text-left transition last:border-b-0 hover:bg-white/[0.025] ${
                      notification.read ? "opacity-55" : ""
                    }`}
                  >
                    <span
                      className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md border ${style.wrap}`}
                    >
                      <Icon className="h-3.5 w-3.5" strokeWidth={2} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-3">
                        <span className="text-[12px] font-medium leading-4 text-fg">
                          {notification.title}
                        </span>
                        <span className="shrink-0 pt-0.5 text-[10px] text-dim">
                          {timeAgo(notification.createdAt)}
                        </span>
                      </span>
                      <span className="mt-1 block text-[11px] leading-[1.5] text-muted">
                        {notification.message}
                      </span>
                    </span>
                    {!notification.read ? (
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
