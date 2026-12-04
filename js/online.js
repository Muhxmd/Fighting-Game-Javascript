// online.js: the Online menu screens.
// The host gets a 4-digit room code. The guest types it in.
import { createNetwork } from './network.js';

export function setupOnline({ showScreen, onConnected, onMessage, onClose, peerOptions = {}, doc = document }) {
    const $ = (id) => doc.getElementById(id);

    // if index.html is missing a piece of the Online screens, say which one
    const required = ['onlineBtn', 'onlineBackBtn', 'hostBtn', 'hostBackBtn', 'hostStatus', 'roomCode',
        'joinBtn', 'joinCode', 'joinGoBtn', 'joinBackBtn', 'joinStatus'];
    const missing = required.filter((id) => !$(id));
    if (missing.length) {
        const text = 'The Online screens in index.html are missing these ids: ' + missing.join(', ');
        console.error(text);
        if ($('onlineBtn')) $('onlineBtn').addEventListener('click', () => alert(text));
        return { getNet: () => null, getRole: () => null, leave: () => { } };
    }

    // a short note about what went wrong, to show on screen
    const why = (e) => {
        console.error('[online]', e);
        const reason = e && (e.type || e.message);
        return reason ? ' (' + reason + ')' : '';
    };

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
            peerOptions,
            onOpen: () => {
                if (net !== mine) return;
                setStatus('Connected!');
                mine.send('hello', role);
                onConnected(role, mine);
            },
            onMessage: (type, data) => {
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

    // ---------- menu -> online ----------

    $('onlineBtn').addEventListener('click', () => showScreen('online'));
    $('onlineBackBtn').addEventListener('click', () => showScreen('menu'));

    // ---------- HOST ----------

    $('hostBtn').addEventListener('click', async () => {
        showScreen('host');
        $('roomCode').textContent = '----';
        setStatus('Creating your room...');

        const mine = start('host');
        try {
            const code = await mine.createRoom();
            if (net !== mine) return;
            $('roomCode').textContent = code;
            setStatus('Tell your friend this code. Waiting for them to join...');
        } catch (e) {
            if (net !== mine) return;
            setStatus("Couldn't reach the game server" + why(e) + ". Check your internet and try again.");
        }
    });

    $('hostBackBtn').addEventListener('click', () => { leave(); showScreen('online'); });

    // ---------- JOIN ----------

    $('joinBtn').addEventListener('click', () => {
        showScreen('join');
        $('joinCode').value = '';
        setStatus('Type the 4-digit code your friend gives you.');
        $('joinCode').focus();
    });

    // only digits, at most 4
    $('joinCode').addEventListener('input', () => {
        $('joinCode').value = $('joinCode').value.replace(/\D/g, '').slice(0, 4);
    });
    $('joinCode').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') join();
    });
    $('joinGoBtn').addEventListener('click', join);

    async function join() {
        const code = $('joinCode').value;
        if (code.length !== 4) {
            setStatus('Type all 4 digits.');
            return;
        }

        const mine = start('guest');
        setStatus('Connecting...');
        try {
            await mine.joinRoom(code);      // finishes when both connections are open
        } catch (e) {
            if (net !== mine) return;
            leave();
            let message = "Couldn't connect" + why(e) + ". Check the code and try again.";
            if (e && e.type === 'peer-unavailable') message = 'No game found with that code.';
            if (e && e.type === 'room-full') message = 'That room is already full.';
            setStatus(message);
        }
    }

    $('joinBackBtn').addEventListener('click', () => { leave(); showScreen('online'); });

    // what the game uses later
    return {
        getNet: () => net,
        getRole: () => role,
        leave
    };
}
