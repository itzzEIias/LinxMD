// Preload before index.js so all sockets share one guarded reconnect lifecycle.
// This prevents a burst of close events from starting overlapping Baileys sockets.
const baileys = require("@whiskeysockets/baileys");

const originalMakeWASocket = baileys.default;
if (typeof originalMakeWASocket !== "function") {
  throw new Error("Could not install reconnect guard: Baileys default export is unavailable");
}

let currentSocket = null;
let reconnectTimer = null;
let reconnectDelay = 3000;
const MAX_RECONNECT_DELAY = 60_000;

function guardedMakeWASocket(...args) {
  const socket = originalMakeWASocket(...args);
  currentSocket = socket;

  const eventEmitter = socket.ev;
  const originalOn = eventEmitter.on.bind(eventEmitter);
  eventEmitter.on = (eventName, listener) => {
    if (eventName !== "connection.update") {
      return originalOn(eventName, listener);
    }

    const guardedListener = (update) => {
      // Ignore delayed close events emitted by sockets that have already been replaced.
      if (socket !== currentSocket) return;

      if (update?.connection === "open") {
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        reconnectDelay = 3000;
        return listener(update);
      }

      if (update?.connection !== "close") return listener(update);

      const statusCode = update.lastDisconnect?.error?.output?.statusCode;
      if (statusCode === baileys.DisconnectReason?.loggedOut) {
        return listener(update);
      }

      // Coalesce duplicate close events; the app's original listener will create
      // exactly one replacement socket after the delay.
      if (reconnectTimer) return;
      const wait = reconnectDelay;
      reconnectDelay = Math.min(MAX_RECONNECT_DELAY, reconnectDelay * 2);
      console.warn(`[reconnect-guard] Connection closed; retrying in ${Math.round(wait / 1000)}s.`);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (socket === currentSocket) listener(update);
      }, wait);
      reconnectTimer.unref?.();
    };

    return originalOn(eventName, guardedListener);
  };

  return socket;
}

baileys.default = guardedMakeWASocket;
