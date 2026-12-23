// A link is one end of a two-way conversation. Whoever holds it sets onmessage and onclose,
// and calls send(msg) and close(). It hides whether the other end is this tab or a friend's PC.

// Milliseconds. Patient, because a slow PC can freeze for a while when a match starts.
const BEAT = 1500, SILENCE = 20000;

// Two ends inside this tab, used by the host to play in their own room.
export function localPair() {
  const ends = [{}, {}];
  let open = true;
  ends.forEach((end, i) => {
    const other = ends[1 - i];
    // Delivered after the current work finishes, like a real network, and copied like one too.
    end.send = (msg) => {
      const text = JSON.stringify(msg);
      queueMicrotask(() => { if (open) other.onmessage?.(JSON.parse(text)); });
    };
    end.close = () => {
      if (!open) return;
      open = false;
      queueMicrotask(() => other.onclose?.());
    };
  });
  return ends;
}

// Wraps a PeerJS data connection. A small heartbeat notices friends whose PC just vanished.
export function peerLink(conn) {
  let open = true, heard = Date.now(), lastBeat = heard;
  const link = {
    send: (msg) => { if (open && conn.open) conn.send(msg); },
    close: () => finish(false),
  };
  const beat = setInterval(() => {
    const now = Date.now();
    // If this browser itself froze, the silence was ours: their messages are still waiting to be read.
    if (now - lastBeat > BEAT * 3) heard = now;
    lastBeat = now;
    if (now - heard > SILENCE) finish(true);
    else link.send({ t: 'beat' });
  }, BEAT);
  function finish(tell) {
    if (!open) return;
    open = false;
    clearInterval(beat);
    conn.close();
    if (tell) link.onclose?.();
  }
  conn.on('data', (msg) => {
    heard = Date.now();
    if (open && msg && typeof msg.t === 'string' && msg.t !== 'beat') link.onmessage?.(msg);
  });
  conn.on('close', () => finish(true));
  conn.on('error', () => finish(true));
  return link;
}
