// network.js: PeerJS wrapper using a single reliable data channel with Metered STUN/TURN relay.

const PREFIX = 'fighting-game-';

const DEFAULT_ICE_SERVERS = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun.relay.metered.ca:80' },
    {
        urls: 'turn:global.relay.metered.ca:80',
        username: '2aded549b6ef03ac58a2de8b',
        credential: 'AG4+IJJFMdL1+YBb'
    },
    {
        urls: 'turn:global.relay.metered.ca:80?transport=tcp',
        username: '2aded549b6ef03ac58a2de8b',
        credential: 'AG4+IJJFMdL1+YBb'
    },
    {
        urls: 'turn:global.relay.metered.ca:443',
        username: '2aded549b6ef03ac58a2de8b',
        credential: 'AG4+IJJFMdL1+YBb'
    },
    {
        urls: 'turns:global.relay.metered.ca:443?transport=tcp',
        username: '2aded549b6ef03ac58a2de8b',
        credential: 'AG4+IJJFMdL1+YBb'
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
            iceCandidatePoolSize: 10,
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

        const attachIceMonitor = () => {
            const pc = activeConn.peerConnection;
            if (!pc || pc._iceMonitored) return;
            pc._iceMonitored = true;

            pc.addEventListener('iceconnectionstatechange', () => {
                if (pc.iceConnectionState === 'failed') {
                    settlePending({
                        type: 'ice-failed',
                        message: 'Strict NAT or firewall blocked the connection.'
                    });
                }
            });
        };

        attachIceMonitor();
        setTimeout(attachIceMonitor, 100);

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