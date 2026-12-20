import { useEffect, useRef } from 'react';

import { getSocket } from '@/services/socketClient';

/** Lắng nghe 1 event Socket.IO — handler không cần useCallback, luôn gọi bản mới nhất qua ref. */
export function useSocketEvent<T = unknown>(event: string, handler: (data: T) => void) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    const socket = getSocket();
    const listener = (data: T) => handlerRef.current(data);
    socket.on(event, listener);
    return () => {
      socket.off(event, listener);
    };
  }, [event]);
}
