import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { getApiUrl, onApiUrlChanged } from './config';
import { useAuth } from './auth';

/** Évènements temps réel émis par le backend vers la room `agency:<id>`. */
export type RealtimeEvent = 'device:created' | 'device:updated' | 'device:deleted' | 'lock:event' | 'lock:status' | 'lock:confirm_needed' | 'alert';

type Listener = (payload: any) => void;

interface RealtimeCtx {
  connected: boolean;
  subscribe: (event: RealtimeEvent, listener: Listener) => () => void;
}

const EVENTS: RealtimeEvent[] = ['device:created', 'device:updated', 'device:deleted', 'lock:event', 'lock:status', 'lock:confirm_needed', 'alert'];

const Ctx = createContext<RealtimeCtx>({ connected: false, subscribe: () => () => undefined });

/**
 * Une seule connexion Socket.IO pour toute l'app, ouverte tant que l'utilisateur est connecté.
 * Les écrans s'abonnent via useRealtimeEvent() sans gérer eux-mêmes la socket.
 */
export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const { status, agencyId, user } = useAuth();
  const [connected, setConnected] = useState(false);
  const [socketBaseUrl, setSocketBaseUrl] = useState(() => getApiUrl());
  const listeners = useRef<Map<RealtimeEvent, Set<Listener>>>(new Map());

  useEffect(() => {
    return onApiUrlChanged((url) => setSocketBaseUrl(url));
  }, []);

  useEffect(() => {
    if (status !== 'signedIn' || !agencyId) return;

    const socket: Socket = io(socketBaseUrl, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
    });

    // `connect` est aussi émis à chaque reconnexion : on rejoint la room d'agence + la room personnelle de l'utilisateur
    socket.on('connect', () => {
      setConnected(true);
      socket.emit('join:agency', agencyId);
      if (user?.id) {
        socket.emit('join:user', user.id);
      }
    });
    socket.on('disconnect', () => setConnected(false));

    for (const event of EVENTS) {
      socket.on(event, (payload: unknown) => {
        listeners.current.get(event)?.forEach((fn) => fn(payload));
      });
    }

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      setConnected(false);
    };
  }, [status, agencyId, user?.id, socketBaseUrl]);

  const value = useMemo<RealtimeCtx>(
    () => ({
      connected,
      subscribe: (event, listener) => {
        const set = listeners.current.get(event) ?? new Set<Listener>();
        set.add(listener);
        listeners.current.set(event, set);
        return () => {
          set.delete(listener);
        };
      },
    }),
    [connected],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useRealtime = () => useContext(Ctx);

/** S'abonne à un évènement temps réel pour la durée de vie du composant. */
export function useRealtimeEvent(event: RealtimeEvent, handler: Listener): void {
  const { subscribe } = useRealtime();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => subscribe(event, (payload) => handlerRef.current(payload)), [event, subscribe]);
}
