import Pusher from 'pusher-js';

let client: Pusher | null | undefined;

function getClient(): Pusher | null {
  if (client !== undefined) return client;
  const key = process.env.NEXT_PUBLIC_PUSHER_KEY;
  const cluster = process.env.NEXT_PUBLIC_PUSHER_CLUSTER;
  client = key && cluster ? new Pusher(key, { cluster }) : null;
  return client;
}

const refCounts = new Map<string, number>();

/** Subscribe to an event on a public channel; returns an unsubscribe function. */
export function subscribeToMatch<T = unknown>(
  matchId: string,
  event: 'match_updated' | 'match_message',
  handler: (payload: T) => void
): () => void {
  const pusher = getClient();
  if (!pusher) return () => {};
  const name = `match-${matchId}`;
  const channel = pusher.subscribe(name);
  refCounts.set(name, (refCounts.get(name) || 0) + 1);
  channel.bind(event, handler);
  return () => {
    channel.unbind(event, handler);
    const left = (refCounts.get(name) || 1) - 1;
    if (left <= 0) {
      refCounts.delete(name);
      pusher.unsubscribe(name);
    } else {
      refCounts.set(name, left);
    }
  };
}
