import { useEffect } from 'react';
import { io } from 'socket.io-client';
import { API_ORIGIN, getAcademicSessionForRequest } from './api';

let realtimeSocket = null;

export const getRealtimeSocket = () => {
  if (typeof window === 'undefined') return null;
  if (realtimeSocket) return realtimeSocket;

  realtimeSocket = io(API_ORIGIN || window.location.origin, {
    path: '/socket.io',
    addTrailingSlash: false,
    transports: import.meta.env.PROD ? ['polling'] : ['websocket', 'polling'],
    withCredentials: true,
    timeout: 20000,
    reconnectionAttempts: 5,
    auth: {
      academicSessionId: getAcademicSessionForRequest(),
    },
  });

  return realtimeSocket;
};

export const disconnectRealtimeSocket = () => {
  if (!realtimeSocket) return;
  realtimeSocket.disconnect();
  realtimeSocket = null;
};

export const useRealtimeBridge = (enabled = true) => {
  useEffect(() => {
    if (!enabled) {
      disconnectRealtimeSocket();
      return undefined;
    }

    const handleRealtimeEvent = ({ eventName, detail }) => {
      if (!eventName) return;
      window.dispatchEvent(new CustomEvent(eventName, { detail }));
    };

    const socket = getRealtimeSocket();
    socket?.on('realtime:event', handleRealtimeEvent);
    return () => socket?.off('realtime:event', handleRealtimeEvent);
  }, [enabled]);
};
