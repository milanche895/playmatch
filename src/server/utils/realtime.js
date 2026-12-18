const Pusher = require('pusher');

let pusherClient;
let pusherChecked = false;

function getPusher() {
  if (pusherChecked) return pusherClient;
  pusherChecked = true;
  const appId = process.env.PUSHER_APP_ID;
  const key = process.env.PUSHER_KEY || process.env.NEXT_PUBLIC_PUSHER_KEY;
  const secret = process.env.PUSHER_SECRET;
  const cluster = process.env.PUSHER_CLUSTER || process.env.NEXT_PUBLIC_PUSHER_CLUSTER;
  if (!appId || !key || !secret || !cluster) {
    console.warn('Pusher not configured (PUSHER_APP_ID/PUSHER_KEY/PUSHER_SECRET/PUSHER_CLUSTER) — realtime updates disabled');
    return undefined;
  }
  pusherClient = new Pusher({ appId, key, secret, cluster, useTLS: true });
  return pusherClient;
}

// Keep the serverless function alive until the Pusher request finishes.
function keepAlive(promise) {
  try {
    const { waitUntil } = require('@vercel/functions');
    waitUntil(promise);
  } catch (_) {
    // Not on Vercel: the process stays alive anyway.
  }
}

function channelFor(room) {
  // room is "match:<id>" -> public channel "match-<id>"
  return String(room).replace(':', '-');
}

// Pusher payloads are limited to 10 KB, so match updates are only a signal
// ({ matchId }); clients refetch the match. Chat messages are tiny and sent whole.
function toPusherData(event, payload) {
  if (event === 'match_updated') {
    const id = payload && (payload._id || payload.id);
    return { matchId: id ? String(id) : undefined };
  }
  return payload;
}

/**
 * Wraps an optional Socket.IO server so route code can keep calling
 * io.to(room).emit(event, payload) while also publishing through Pusher.
 */
function createRealtime(baseIo) {
  return {
    to(room) {
      return {
        emit(event, payload) {
          if (baseIo && typeof baseIo.to === 'function') baseIo.to(room).emit(event, payload);
          const pusher = getPusher();
          if (!pusher) return;
          const p = pusher
            .trigger(channelFor(room), event, toPusherData(event, payload))
            .catch((err) => console.error('Pusher trigger failed:', err.message));
          keepAlive(p);
        },
      };
    },
    emit() {},
  };
}

module.exports = { createRealtime, getPusher };
