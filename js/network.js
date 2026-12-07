
const PREFIX = 'fighting-game-';

export function createNetwork({
    onOpen = () => {},
    onMessage = () => {},
    onClose = () => {},
    peerOptions = {}
} = {}) {
    let peer = null;
    let reliable = null;
    let fast = null;

    let opened = 0;
    let isOpen = false;
    let guestId = null;
    let closedOnce = false;
    let pending = null;

    let needsWelcome = false;
    let bothOpen = false;
    let welcomed = false;

    const options = { debug: 1, ...peerOptions };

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

        // Host welcomes the guest after both channels are ready.
        if (!needsWelcome && reliable && reliable.open) {
            reliable.send({ t: '_welcome' });
        }

        settlePending();
        onOpen();
    }

    function watch(conn) {
        if (conn.label === 'events') {
            reliable = conn;
        } else if (conn.label === 'state') {
            fast = conn;
        }

        let counted = false;

        function markOpen() {
            if (counted) return;
            counted = true;

            opened++;

            if (opened === 2) {
                bothOpen = true;

                if (!needsWelcome || welcomed) {
                    ready();
                }
            }
        }

        conn.on('data', (msg) => {
            if (!msg || typeof msg !== 'object') return;

            if (msg.t === '_welcome') {
                welcomed = true;

                if (bothOpen) ready();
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

        conn.on('close', () => {
            if (!isOpen) {
                settlePending({
                    type: 'connection-closed',
                    message: 'A connection closed before joining finished.'
                });
            }

            closed();
        });

        // IMPORTANT: Do not ignore connection errors.
        conn.on('error', (err) => {
            settlePending(err);
        });

        if (conn.open) {
            markOpen();
        } else {
            conn.on('open', markOpen);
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

            let ready = false;

            const p = id
                ? new Peer(id, options)
                : new Peer(options);

            peer = p;

            const timer = setTimeout(() => {
                if (ready) return;

                try {
                    p.destroy();
                } catch (e) {}

                reject({
                    type: 'timeout',
                    message: 'The game server did not answer.'
                });
            }, 12000);

            p.on('open', () => {
                ready = true;
                clearTimeout(timer);
                resolve();
            });

            p.on('error', (err) => {
                if (!ready) {
                    clearTimeout(timer);
                    reject(err);
                    return;
                }

                // Catch connection errors while joining.
                settlePending(err);
            });
        });
    }

    function listenForGuest() {
        peer.on('connection', (conn) => {
            if (guestId && conn.peer !== guestId) {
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
        async createRoom() {
            for (let attempt = 0; attempt < 10; attempt++) {
                const code = String(
                    1000 + Math.floor(Math.random() * 9000)
                );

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

            // IMPORTANT: Start waiting BEFORE creating the connections.
            // This prevents early PeerJS errors from being missed.
            await new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                    settlePending(
                        new Error('Timed out waiting for the host.')
                    );
                }, 15000);

                pending = { resolve, reject, timer };

                try {
                    reliable = peer.connect(hostId, {
                        label: 'events',
                        reliable: true,
                        serialization: 'json'
                    });

                    fast = peer.connect(hostId, {
                        label: 'state',
                        reliable: false,
                        serialization: 'json'
                    });

                    watch(reliable);
                    watch(fast);
                } catch (err) {
                    settlePending(err);
                }
            });
        },

        send(type, data) {
            if (reliable && reliable.open) {
                reliable.send({ t: type, d: data });
            }
        },

        sendState(data) {
            if (!fast || !fast.open) return;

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
