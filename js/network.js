// network.js: peer-to-peer connection using PeerJS.
// PeerJS Cloud (a free service) only introduces the two players to each other
// using a short room code. After that, the game data flows directly between them.

// every room code lives under this prefix so it can't clash with other apps
const PREFIX = 'fighting-game-';

export function createNetwork({
    onOpen = () => { },
    onMessage = () => { },
    onClose = () => { },
    peerOptions = {}
} = {}) {
    let peer = null;           // our PeerJS object
    let reliable = null;       // "events" connection: nothing gets lost (attacks, game over...)
    let fast = null;           // "state" connection: fast, may arrive out of order (positions)
    let opened = 0;            // how many of the 2 connections are open
    let isOpen = false;        // true once both are open
    let guestId = null;        // host: the one player who is allowed to join
    let closedOnce = false;
    let pending = null;        // joinRoom() waits on this until both connections are open
    let needsWelcome = false;  // guest: only "connected" once the host says welcome
    let bothOpen = false;      // both connections are open
    let welcomed = false;      // guest: the host said welcome

    // debug: 0 = silent, 1 = errors only, 3 = everything (shows up in the console)
    const options = { debug: 1, ...peerOptions };

    function closed() {
        if (closedOnce) return;
        closedOnce = true;
        onClose();
    }

    // everything is ready: tell the game we are connected
    function ready() {
        if (isOpen) return;
        isOpen = true;

        // host: welcome the guest (the guest waits for this before it counts as connected)
        if (!needsWelcome && reliable && reliable.open) reliable.send({ t: '_welcome' });

        if (pending) { pending.resolve(); pending = null; }
        onOpen();
    }

    // listen to one connection: count when it opens, forward its messages
    function watch(conn) {
        if (conn.label === 'events') reliable = conn;
        else fast = conn;

        conn.on('data', (msg) => {
            if (msg.t === '_welcome') {                 // guest: the host accepted us
                welcomed = true;
                if (bothOpen) ready();
                return;
            }
            if (msg.t === '_full') {                    // guest: the room already has a player
                if (pending) { pending.reject({ type: 'room-full' }); pending = null; }
                return;
            }
            onMessage(msg.t, msg.d);
        });
        conn.on('close', closed);
        conn.on('error', () => { });          // problems are reported through "close"

        const markOpen = () => {
            opened++;
            if (opened === 2) {               // both connections open
                bothOpen = true;
                if (!needsWelcome || welcomed) ready();
            }
        };
        if (conn.open) markOpen();
        else conn.on('open', markOpen);
    }

    // connect to the PeerJS Cloud and get an id (a specific id for hosts, a random one for guests)
    function openPeer(id) {
        return new Promise((resolve, reject) => {
            if (typeof Peer === 'undefined') {
                reject({ type: 'no-peerjs', message: 'PeerJS did not load. Check the script tag in index.html and your internet.' });
                return;
            }

            let ready = false;
            const p = id ? new Peer(id, options) : new Peer(options);
            peer = p;

            // if the server never answers, don't wait forever
            const timer = setTimeout(() => {
                if (ready) return;
                try { p.destroy(); } catch (e) { /* ignore */ }
                reject({ type: 'timeout', message: 'The game server did not answer.' });
            }, 8000);

            p.on('open', () => { ready = true; clearTimeout(timer); resolve(); });

            p.on('error', (err) => {
                if (!ready) { clearTimeout(timer); reject(err); return; }
                // after we are ready, errors mean "could not reach that host"
                if (pending) { pending.reject(err); pending = null; }
            });
        });
    }

    // host: wait for one guest to connect (they open two connections: events + state)
    function listenForGuest() {
        peer.on('connection', (conn) => {
            if (guestId && conn.peer !== guestId) {   // a second person: tell them the room is full
                const sayNo = () => {
                    conn.send({ t: '_full' });
                    setTimeout(() => conn.close(), 300);
                };
                if (conn.open) sayNo();
                else conn.on('open', sayNo);
                return;
            }
            guestId = conn.peer;
            watch(conn);
        });
    }

    return {
        // HOST: pick a free 4-digit code and wait for a friend. Returns the code.
        async createRoom() {
            for (let attempt = 0; attempt < 10; attempt++) {
                const code = String(1000 + Math.floor(Math.random() * 9000));   // 1000 - 9999

                try {
                    await openPeer(PREFIX + code);
                } catch (err) {
                    if (peer) peer.destroy();
                    if (err && err.type === 'unavailable-id') continue;       // code taken: try another
                    throw err;
                }

                listenForGuest();
                return code;
            }
            throw new Error('Could not find a free room code.');
        },

        // GUEST: connect to the host with that code. Finishes when both connections are open.
        async joinRoom(code) {
            needsWelcome = true;
            await openPeer();

            const hostId = PREFIX + code;
            reliable = peer.connect(hostId, { label: 'events', reliable: true, serialization: 'json' });
            fast = peer.connect(hostId, { label: 'state', reliable: false, serialization: 'json' });
            watch(reliable);
            watch(fast);

            await new Promise((resolve, reject) => {
                pending = { resolve, reject };
                setTimeout(() => {
                    if (pending) { pending = null; reject(new Error('Timed out.')); }
                }, 10000);
            });
        },

        // reliable message: type is a label like "input", data is anything
        send(type, data) {
            if (reliable && reliable.open) reliable.send({ t: type, d: data });
        },

        // fast message for things that change every frame
        sendState(data) {
            if (!fast || !fast.open) return;
            // if the connection is clogged, skip this picture instead of piling them up
            const dc = fast.dataChannel;
            if (dc && dc.bufferedAmount > 16000) return;
            fast.send({ t: 'state', d: data });
        },

        isConnected() {
            return isOpen && !closedOnce;
        },

        close() {
            if (peer) peer.destroy();
        }
    };
}