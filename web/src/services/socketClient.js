import { io } from 'socket.io-client';

// In development, Vite proxy handles /socket.io → localhost:3000
// In production, connect directly to backend or use current origin
const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || ''; // Vite proxy will forward to backend during dev


/**
 * Realtime (Socket.IO) availability gate
 * --------------------------------------
 * Vercel Serverless Functions do NOT support persistent WebSocket /
 * long‑polling sessions, so Socket.IO can never connect there — every
 * attempt spams the browser console with 404s on /socket.io.
 *
 * Realtime is enabled for the self-hosted laptop/phone deployment because the
 * backend serves the built app on the same origin (Socket.IO path /socket.io).
 * Set VITE_REALTIME=false explicitly only for static/serverless hosting where
 * a WebSocket server does not exist; Layout.jsx then falls back to polling.
 */
export const REALTIME_ENABLED = import.meta.env.VITE_REALTIME !== 'false'
    && (import.meta.env.DEV || Boolean(import.meta.env.VITE_SOCKET_URL) || typeof window !== 'undefined');

export const socket = io(SOCKET_URL, {
  autoConnect: false,
  withCredentials: true,
  reconnection: true,
  reconnectionAttempts: 5,
  reconnectionDelay: 2000,
});

/**
 * Initialize the socket connection after the application has performed
 * necessary boot‑strap work (e.g., user authentication, role detection).
 * The function adds a short delay to ensure all async initialisation steps
 * are settled before attempting the handshake.
 *
 * @param {string} role – User role to join the appropriate room.
 */
export function initSocket(role) {
  const DELAY_MS = 300; // adjust if needed
  setTimeout(() => {
    if (!socket.connected) {
      socket.connect();
      socket.emit('join_room', role);
    }
  }, DELAY_MS);
}

export function disconnectSocket() {
  if (socket.connected) {
    socket.disconnect();
  }
}
