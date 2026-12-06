import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Socket } from 'socket.io-client';
import { refreshAccessToken } from './apiClient';

/** Reauthenticate after the server closes an expired connection. */
export function configureSocketAuth(socket: Socket): () => void {
  let disposed = false;
  let retries = 0;
  let stableTimer: ReturnType<typeof setTimeout> | undefined;
  socket.auth = (callback) => {
    AsyncStorage.getItem('userToken')
      .then((token) => callback({ token }))
      .catch(() => callback({ token: null }));
  };
  const onConnect = () => {
    clearTimeout(stableTimer);
    stableTimer = setTimeout(() => { retries = 0; }, 10_000);
  };
  const onDisconnect = async (reason: string) => {
    clearTimeout(stableTimer);
    if (reason !== 'io server disconnect' || disposed || retries >= 3) return;
    retries += 1;
    const token = await refreshAccessToken();
    if (token && !disposed) socket.connect();
  };
  socket.on('connect', onConnect);
  socket.on('disconnect', onDisconnect);
  return () => {
    disposed = true;
    clearTimeout(stableTimer);
    socket.off('connect', onConnect);
    socket.off('disconnect', onDisconnect);
  };
}
