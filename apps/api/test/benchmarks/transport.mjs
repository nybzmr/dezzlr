import assert from 'node:assert/strict';
import { channel } from 'node:diagnostics_channel';

// Check the warm-up sockets themselves. A published host port adds a second
// listen queue that can reset bursts before a single HTTP header reaches Node.
export async function checkTransport(warmup, apiAddress) {
  const peers = new Set();
  const connected = channel('undici:client:connected');
  const record = ({ socket }) => peers.add(socket.remoteAddress);
  connected.subscribe(record);
  try {
    await warmup();
    assert.deepEqual(peers, new Set([apiAddress]), 'Load must reach the API container directly');
    console.log('Direct API peer', apiAddress);
  } finally {
    connected.unsubscribe(record);
  }
}
