// network.js: peer-to-peer connection using only built-in WebRTC

const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

export function createNetwork({ onOpen = () => { }, onMessage = () => { }, onClose = () => { } } = {}) {
    const pc = new RTCPeerConnection(ICE);

    let reliable = null;   // "events" channel: nothing gets lost (attacks, game over...)
    let fast = null;       // "state" channel: fast, may drop old packets (positions)
    let opened = 0;        // how many of the 2 channels are open
    let closedOnce = false;

    function closed() {
        if (closedOnce) return;
        closedOnce = true;
        onClose();
    }

    // listen to a channel: count when it opens, forward its messages
    function watch(channel) {
        channel.onmessage = (e) => {
            const msg = JSON.parse(e.data);
            onMessage(msg.t, msg.d);
        };
        channel.onclose = closed;

        const markOpen = () => {
            opened++;
            if (opened === 2) onOpen();   // both channels ready = connected
        };
        if (channel.readyState === 'open') markOpen();
        else channel.onopen = markOpen;
    }

    // wait until the browser has collected all its network addresses
    function waitForIce() {
        return new Promise((resolve) => {
            if (pc.iceGatheringState === 'complete') return resolve();
            pc.addEventListener('icegatheringstatechange', () => {
                if (pc.iceGatheringState === 'complete') resolve();
            });
            setTimeout(resolve, 4000);   // don't wait forever
        });
    }

    // turn a connection description into a text code and back
    const encode = (desc) => btoa(JSON.stringify(desc));
    const decode = (code) => JSON.parse(atob(code.trim()));

    pc.onconnectionstatechange = () => {
        if (['failed', 'closed'].includes(pc.connectionState)) closed();
    };

    return {
        // HOST, step 1: make the room code
        async createRoom() {
            reliable = pc.createDataChannel('events');
            watch(reliable);

            fast = pc.createDataChannel('state', { ordered: false, maxRetransmits: 0 });
            watch(fast);

            await pc.setLocalDescription(await pc.createOffer());
            await waitForIce();
            return encode(pc.localDescription);
        },

        // GUEST: read the room code, make the reply code
        async joinRoom(roomCode) {
            pc.ondatachannel = (e) => {
                if (e.channel.label === 'events') reliable = e.channel;
                else fast = e.channel;
                watch(e.channel);
            };

            await pc.setRemoteDescription(decode(roomCode));
            await pc.setLocalDescription(await pc.createAnswer());
            await waitForIce();
            return encode(pc.localDescription);
        },

        // HOST, step 2: read the guest's reply code, which finishes the connection
        async acceptReply(replyCode) {
            await pc.setRemoteDescription(decode(replyCode));
        },

        // reliable message: type is a label like "attack", data is anything
        send(type, data) {
            if (reliable && reliable.readyState === 'open') {
                reliable.send(JSON.stringify({ t: type, d: data }));
            }
        },

        // fast message for things that change every frame
        sendState(data) {
            if (fast && fast.readyState === 'open') {
                fast.send(JSON.stringify({ t: 'state', d: data }));
            }
        },

        isConnected() {
            return opened === 2;
        },

        close() {
            pc.close();
        }
    };
}