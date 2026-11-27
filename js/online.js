// online.js: the Online menu screens (host / join) and the connection steps
import { createNetwork } from './network.js';

export function setupOnline({ showScreen, onConnected, onMessage, onClose, doc = document }) {
    const $ = (id) => doc.getElementById(id);

    let net = null;       // the current connection
    let role = null;      // 'host' or 'guest'

    function setStatus(text) {
        $('hostStatus').textContent = text;
        $('joinStatus').textContent = text;
    }

    // make a fresh connection for this role
    function start(newRole) {
        leave();
        role = newRole;

        const mine = createNetwork({
            onOpen: () => {
                if (net !== mine) return;
                setStatus('Connected!');
                mine.send('hello', role);
                onConnected(role, mine);
            },
            onMessage: (type, data) => {
                console.log({type, data})
                if (net !== mine) return;
                if (type === 'hello') {
                    setStatus('Connected! Your friend is the ' + data + '.');
                    return;
                }
                onMessage(type, data);
            },
            onClose: () => {
                if (net !== mine) return;
                setStatus('Connection lost.');
                onClose();
            }
        });
        net = mine;
        return mine;
    }

    // throw the current connection away (used by the Back buttons)
    function leave() {
        const old = net;
        net = null;
        if (old) old.close();
    }

    // copy the text of a box to the clipboard
    function copyFrom(boxId, btn) {
        const box = $(boxId);
        if (!box.value) return;
        box.select();
        try {
            if (navigator.clipboard) navigator.clipboard.writeText(box.value);
            else doc.execCommand('copy');
        } catch (e) { /* the text is selected, so Ctrl+C still works */ }

        const old = btn.textContent;
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.textContent = old; }, 1500);
    }

    // ---------- menu -> online ----------

    $('onlineBtn').addEventListener('click', () => showScreen('online'));
    $('onlineBackBtn').addEventListener('click', () => showScreen('menu'));

    // ---------- HOST ----------

    $('hostBtn').addEventListener('click', async () => {
        showScreen('host');
        $('hostCode').value = '';
        $('hostReply').value = '';
        setStatus('Creating your room code...');

        const mine = start('host');
        try {
            const code = await mine.createRoom();
            if (net !== mine) return;
            $('hostCode').value = code;
            setStatus('Send the room code to your friend, then paste their reply code below.');
        } catch (e) {
            setStatus('Could not create a room code. Try again.');
        }
    });

    $('copyHostBtn').addEventListener('click', () => copyFrom('hostCode', $('copyHostBtn')));

    $('hostConnectBtn').addEventListener('click', async () => {
        if (!net || !$('hostReply').value.trim()) return;
        setStatus('Connecting...');
        try {
            await net.acceptReply($('hostReply').value);
        } catch (e) {
            setStatus("That reply code didn't work. Make sure you copied all of it.");
        }
    });

    $('hostBackBtn').addEventListener('click', () => { leave(); showScreen('online'); });

    // ---------- JOIN ----------

    $('joinBtn').addEventListener('click', () => {
        showScreen('join');
        $('joinRoom').value = '';
        $('joinReply').value = '';
        setStatus('Paste the room code your friend sent you.');
        start('guest');
    });

    $('joinCreateBtn').addEventListener('click', async () => {
        if (!net || !$('joinRoom').value.trim()) return;
        const mine = net;
        setStatus('Creating your reply code...');
        try {
            const code = await mine.joinRoom($('joinRoom').value);
            if (net !== mine) return;
            $('joinReply').value = code;
            setStatus('Send this reply code back to your friend, then wait for the connection.');
        } catch (e) {
            setStatus("That room code didn't work. Make sure you copied all of it.");
        }
    });

    $('copyJoinBtn').addEventListener('click', () => copyFrom('joinReply', $('copyJoinBtn')));

    $('joinBackBtn').addEventListener('click', () => { leave(); showScreen('online'); });

    // what the game uses later
    return {
        getNet: () => net,
        getRole: () => role,
        leave
    };
}