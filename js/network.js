// network.js: PeerJS wrapper using a single reliable data channel with STUN/TURN fallback.

const PREFIX = 'fighting-game-';

const DEFAULT_ICE_SERVERS = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' },
    {
        urls: 'turn:openrelay.metered.ca:80',
        username: 'openrelayproject',
        credential: 'openrelayproject'
    },
    {
        urls: 'turn:openrelay.metered.ca:443',
        username: 'openrelayproject',
        credential: 'openrelayproject'
    },
    {
        urls: 'turn:openrelay.metered.ca:443?transport=tcp',
        username: 'openrelayproject',
        credential: 'openrelayproject'
    }
];

export function createNetwork({
    onOpen = () => {},
    onMessage = () => {},
    onClose = () => {},
    peerOptions = {}
} = {}) {
    let peer = null;
    let conn = null;

    let isOpen = false;
    let guestId = null;
    let closedOnce = false;
    let pending = null;

    let needsWelcome = false;
    let channelOpen = false;
    let welcomed = false;

    const options = {
        debug: 1,
        ...peerOptions,
        config: {
            iceServers: DEFAULT_ICE_SERVERS,
            ...(peerOptions.config || {})
        }
    };

    function settlePending(error = null) {
        if (!pending) return;

        const current = pending;
        pending = null;
        clearTimeout(current.timer);

        if (error) current.reject(error);
        else current.resolve();
    }

    function closed() {
        if (closedOnce) return;
        closedOnce = true;

        if (!isOpen) {
            settlePending({
                type: 'connection-closed',
                message: 'The connection closed before it was ready.'
            });
        }

        onClose();
    }

    function ready() {
        if (isOpen) return;
        isOpen = true;

        // Host confirms the slot is open as soon as the data channel connects.
        if (!needsWelcome && conn && conn.open) {
            conn.send({ t: '_welcome' });
        }

        settlePending();
        onOpen();
    }

    function watch(activeConn) {
        conn = activeConn;

        function markOpen() {
            if (channelOpen) return;
            channelOpen = true;

            if (!needsWelcome || welcomed) {
                ready();
            }
        }

        activeConn.on('data', (msg) => {
            if (!msg || typeof msg !== 'object') return;

            if (msg.t === '_welcome') {
                welcomed = true;
                if (channelOpen) ready();
                return;
            }

            if (msg.t === '_full') {
                settlePending({
                    type: 'room-full',
                    message: 'This room is already full.'
                });
                return;
            }

            onMessage(msg.t, msg.d);
        });

        activeConn.on('close', () => {
            if (conn === activeConn) {
                conn = null;
                guestId = null;
            }

            if (!isOpen) {
                settlePending({
                    type: 'connection-closed',
                    message: 'Connection closed before joining finished.'
                });
            }

            closed();
        });

        activeConn.on('error', (err) => {
            settlePending(err);
        });

        if (activeConn.open) {
            markOpen();
        } else {
            activeConn.on('open', markOpen);
        }
    }

    function openPeer(id) {
        return new Promise((resolve, reject) => {
            if (typeof Peer === 'undefined') {
                reject({
                    type: 'no-peerjs',
                    message: 'PeerJS did not load. Check index.html.'
                });
                return;
            }

            let peerReady = false;
            const p = id ? new Peer(id, options) : new Peer(options);
            peer = p;

            const timer = setTimeout(() => {
                if (peerReady) return;
                try {
                    p.destroy();
                } catch (e) {}

                reject({
                    type: 'timeout',
                    message: 'The signaling server did not answer.'
                });
            }, 12000);

            p.on('open', () => {
                peerReady = true;
                clearTimeout(timer);
                resolve();
            });

            p.on('error', (err) => {
                if (!peerReady) {
                    clearTimeout(timer);
                    reject(err);
                    return;
                }

                settlePending(err);
            });
        });
    }

    function listenForGuest() {
        peer.on('connection', (incoming) => {
            // Reject only if an active guest is already connected.
            if (conn && conn.open && incoming.peer !== guestId) {
                const sayNo = () => {
                    incoming.send({ t: '_full' });
                    setTimeout(() => incoming.close(), 300);
                };

                if (incoming.open) sayNo();
                else incoming.on('open', sayNo);
                return;
            }

            if (conn && !conn.open) {
                try {
                    conn.close();
                } catch (e) {}
                conn = null;
                guestId = null;
            }

            guestId = incoming.peer;
            closedOnce = false;
            channelOpen = false;
            isOpen = false;
            watch(incoming);
        });
    }

    return {
        async createRoom() {
            for (let attempt = 0; attempt < 10; attempt++) {
                const code = String(1000 + Math.floor(Math.random() * 9000));

                try {
                    await openPeer(PREFIX + code);
                } catch (err) {
                    if (peer) peer.destroy();

                    if (err && err.type === 'unavailable-id') {
                        continue;
                    }

                    throw err;
                }

                listenForGuest();
                return code;
            }

            throw new Error('Could not find a free room code.');
        },

        async joinRoom(code) {
            needsWelcome = true;

            await openPeer();

            const hostId = PREFIX + code;

            await new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                    settlePending({
                        type: 'timeout',
                        message: 'Timed out waiting for the host.'
                    });
                }, 15000);

                pending = { resolve, reject, timer };

                try {
                    const outgoing = peer.connect(hostId, {
                        label: 'game',
                        reliable: true,
                        serialization: 'json'
                    });

                    watch(outgoing);
                } catch (err) {
                    settlePending(err);
                }
            });
        },

        send(type, data) {
            if (conn && conn.open) {
                conn.send({ t: type, d: data });
            }
        },

        sendState(data) {
            if (!conn || !conn.open) return;

            const dc = conn.dataChannel;
            if (dc && dc.bufferedAmount > 16000) return;

            conn.send({ t: 'state', d: data });
        },

        isConnected() {
            return isOpen && !closedOnce;
        },

        close() {
            if (peer) peer.destroy();
        }
    };
}