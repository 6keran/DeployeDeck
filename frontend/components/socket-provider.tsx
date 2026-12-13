"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { io, type Socket } from "socket.io-client";
import { getSocketUrl } from "@/lib/api";

interface SocketContextValue {
  socket: Socket | null;
  connected: boolean;
  connectionError: string | null;
}

const SocketContext = createContext<SocketContextValue>({
  socket: null,
  connected: false,
  connectionError: null,
});

export function SocketProvider({ children }: { children: ReactNode }) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  useEffect(() => {
    const instance = io(getSocketUrl(), {
      autoConnect: true,
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 5_000,
      timeout: 12_000,
    });

    setSocket(instance);

    instance.on("connect", () => {
      setConnected(true);
      setConnectionError(null);
    });

    instance.on("disconnect", (reason) => {
      setConnected(false);
      if (reason !== "io client disconnect") {
        setConnectionError("Realtime connection lost. Reconnecting…");
      }
    });

    instance.on("connect_error", (error) => {
      setConnected(false);
      setConnectionError(
        `Realtime link unavailable at ${getSocketUrl()}. ${error.message || "Check the backend."}`,
      );
    });

    return () => {
      instance.removeAllListeners();
      instance.disconnect();
    };
  }, []);

  const value = useMemo(
    () => ({ socket, connected, connectionError }),
    [socket, connected, connectionError],
  );

  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}

export function useSocket(): SocketContextValue {
  return useContext(SocketContext);
}
