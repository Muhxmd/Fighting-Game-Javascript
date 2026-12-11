import Sprite from "./Sprites.js";
import Fighter from "./Fighter.js";
import {
    rectangularCollision,
    findWinner,
    decreaseTimer,
    resetTimer,
    stopTimer
} from "./utils.js";
import { CHARACTERS } from "./characters.js";
import { setupOnline } from "./online.js";

// ONLINE PACKETS (binary, sent on the fast channel)

const T_STATE = 1;
const T_INPUT = 2;
const BTN = { LEFT: 1, RIGHT: 2, BLOCK: 4 };
const SPRITE_IDS = ['idle', 'run', 'jump', 'fall', 'block', 'attack1', 'takeHit', 'death'];

// is 16-bit sequence number a newer than b? (safe when the counter wraps around)
function isNewer(a, b) {
    const d = (a - b) & 0xFFFF;
    return d !== 0 && d < 0x8000;
}

function packState(seq, timer, p, e) {
    const v = new DataView(new ArrayBuffer(20));
    v.setUint8(0, T_STATE);
    v.setUint16(1, seq & 0xFFFF);
    v.setUint8(3, timer);

    [p, e].forEach((f, i) => {
        const o = 4 + i * 8;
        v.setInt16(o, f.x);
        v.setInt16(o + 2, f.y);
        v.setUint8(o + 4, f.h);
        v.setUint8(o + 5, f.l | (f.d << 1));
        v.setUint8(o + 6, SPRITE_IDS.indexOf(f.s));
        v.setUint8(o + 7, f.f);
    });

    return v.buffer;
}

function unpackState(buf) {
    const v = new DataView(buf);

    const read = (o) => ({
        x: v.getInt16(o),
        y: v.getInt16(o + 2),
        h: v.getUint8(o + 4),
        l: v.getUint8(o + 5) & 1,
        d: (v.getUint8(o + 5) >> 1) & 1,
        s: SPRITE_IDS[v.getUint8(o + 6)],
        f: v.getUint8(o + 7)
    });

    return { n: v.getUint16(1), t: v.getUint8(3), p: read(4), e: read(12) };
}

function packInput(seq, mask, jumps, attacks) {
    const v = new DataView(new ArrayBuffer(6));
    v.setUint8(0, T_INPUT);
    v.setUint16(1, seq & 0xFFFF);
    v.setUint8(3, mask);
    v.setUint8(4, jumps);
    v.setUint8(5, attacks);
    return v.buffer;
}

function unpackInput(buf) {
    const v = new DataView(buf);
    return {
        seq: v.getUint16(1),
        mask: v.getUint8(3),
        jumps: v.getUint8(4),
        attacks: v.getUint8(5)
    };
}

const canvas = document.querySelector("canvas");
const ctx = canvas.getContext("2d");

canvas.width = 1920;
canvas.height = 1080;

ctx.fillRect(0, 0, canvas.width, canvas.height);

const GROUND_Y = canvas.height - 122;
const BLOCK_SPEED = 4;

// ONLINE STATE

let online = false;
let isHost = false;
let net = null;
let stateSeq = 0;
let lastState = 0;
let overSent = false;
let hostPick = null;
let guestPick = null;
let picked = false;

// ONLINE NETWORK STATE

const NET_STEP = 1000 / 60;      // send 60 packets per second
const INTERP_MS = 50;            // guest draws the host's fighters this far in the past
let netAcc = 0;

// guest: what I'm holding, plus counters for one-shot actions (loss-proof)
let gSeq = 0;
let gMask = 0;
let gJumps = 0;
let gAttacks = 0;

// host: the last guest input I applied
let gIn = { seq: 0, jumps: 0, attacks: 0 };

// guest: recent host snapshots for smooth movement
const snaps = [];

// ONLINE REMATCH STATE

let localRematchReady = false;
let remoteRematchReady = false;
let gameOverTimeoutId = null;

// SOUNDS

const music = new Audio('./sounds/music.mp3');
music.loop = true;
music.volume = 0.3;

const jumpSound = new Audio('./sounds/jump.mp3');
const swordSound = new Audio('./sounds/sword.mp3');
const hitSound = new Audio('./sounds/hit.mp3');
const deathSound = new Audio('./sounds/death.mp3');

const soundByName = {
    jump: jumpSound,
    sword: swordSound,
    hit: hitSound,
    death: deathSound
};

const soundNames = new Map(
    Object.entries(soundByName).map(([name, sound]) => [sound, name])
);

function playSound(sound) {
    sound.currentTime = 0;
    sound.play().catch(() => { });

    if (online && isHost && net) {
        net.send('sfx', soundNames.get(sound));
    }
}

// BACKGROUND

const background = new Sprite({
    ctx,
    position: { x: 0, y: 0 },
    imageSrc: './images/background.png'
});

background.width = canvas.width;
background.height = canvas.height;
background.scale = 1.3;

// SHOP

const shop = new Sprite({
    ctx,
    position: { x: 950, y: 285 },
    imageSrc: './images/shop.png',
    scale: 5.25,
    framesMax: 6,
    frameHold: 15
});

// FIGHTERS

function createFighter(characterKey, side) {
    const c = CHARACTERS[characterKey];

    const sprites = {};

    for (const name in c.sprites) {
        sprites[name] = { ...c.sprites[name] };
    }

    const start = side === 'left'
        ? { x: 0, y: 0 }
        : { x: 1500, y: 100 };

    return new Fighter({
        canvas,
        ctx,
        position: { ...start },
        velocity: { x: 0, y: 0 },
        imageSrc: c.sprites.idle.imageSrc,
        framesMax: c.sprites.idle.framesMax,
        scale: c.scale,
        offset: { ...c.offset },
        sprites,
        attackBox: {
            offset: { ...c.attackBox.offset },
            width: c.attackBox.width,
            height: c.attackBox.height
        },
        hitFrame: c.hitFrame,
        facesRight: c.facesRight
    });
}

let player = createFighter('ronin', 'left');
let enemy = createFighter('oni', 'right');

// KEYS

const keys = {
    a: { pressed: false },
    d: { pressed: false },
    e: { pressed: false },
    ArrowRight: { pressed: false },
    ArrowLeft: { pressed: false },
    slash: { pressed: false }
};

let gameOver = false;
let gameStarted = false;
let cpuMode = false;

// CPU

const cpu = {
    thinkTimer: 0,
    attackCooldown: 0,
    blockTimer: 0,
    jumpCooldown: 0,

    reaction: 14,
    blockChance: 0.35,
    attackChance: 0.7,
    jumpChance: 0.04
};

function runCPU() {
    if (enemy.dead || enemy.health <= 0 || player.health <= 0) {
        keys.ArrowLeft.pressed = false;
        keys.ArrowRight.pressed = false;
        keys.slash.pressed = false;
        return;
    }

    if (cpu.attackCooldown > 0) cpu.attackCooldown--;
    if (cpu.jumpCooldown > 0) cpu.jumpCooldown--;
    if (cpu.thinkTimer > 0) cpu.thinkTimer--;

    if (cpu.blockTimer > 0) {
        cpu.blockTimer--;
        keys.slash.pressed = true;
        keys.ArrowLeft.pressed = false;
        keys.ArrowRight.pressed = false;
        return;
    }

    keys.slash.pressed = false;

    if (cpu.thinkTimer > 0) return;
    cpu.thinkTimer = cpu.reaction;

    const playerIsRight = player.position.x > enemy.position.x;
    const inRange = rectangularCollision({
        rectangle1: enemy,
        rectangle2: player
    });

    const inDanger =
        player.isAttacking &&
        rectangularCollision({
            rectangle1: player,
            rectangle2: enemy
        });

    keys.ArrowLeft.pressed = false;
    keys.ArrowRight.pressed = false;

    if (inDanger && Math.random() < cpu.blockChance) {
        cpu.blockTimer = 35;
        return;
    }

    if (!inRange) {
        if (playerIsRight) {
            keys.ArrowRight.pressed = true;
        } else {
            keys.ArrowLeft.pressed = true;
        }
    } else if (
        cpu.attackCooldown === 0 &&
        Math.random() < cpu.attackChance
    ) {
        enemy.attack();
        playSound(swordSound);
        cpu.attackCooldown = 60;
    } else if (Math.random() < 0.2) {
        if (playerIsRight) {
            keys.ArrowLeft.pressed = true;
        } else {
            keys.ArrowRight.pressed = true;
        }
    }

    if (
        cpu.jumpCooldown === 0 &&
        Math.random() < cpu.jumpChance &&
        enemy.position.y + enemy.height >= GROUND_Y
    ) {
        enemy.velocity.y = -18;
        playSound(jumpSound);
        cpu.jumpCooldown = 120;
    }
}

// GAME UPDATE

function gameFrame() {
    if (online && !isHost && gameStarted) {
        return;
    }

    // FACE EACH OTHER

    const playerWantsLeft = player.position.x > enemy.position.x;

    if (!player.dead && player.health > 0) {
        player.facingLeft = playerWantsLeft === player.facesRight;
    }

    if (!enemy.dead && enemy.health > 0) {
        enemy.facingLeft = !playerWantsLeft === enemy.facesRight;
    }

    player.update();
    enemy.update();

    // RELEASE HELD KEYS WHEN THE GAME IS OVER

    if (gameOver) {
        keys.a.pressed = false;
        keys.d.pressed = false;
        keys.e.pressed = false;
        keys.ArrowLeft.pressed = false;
        keys.ArrowRight.pressed = false;
        keys.slash.pressed = false;
    }

    // CPU

    if (cpuMode && gameStarted && !gameOver) {
        runCPU();
    }

    // BLOCKING

    player.isBlocking =
        keys.e.pressed &&
        !player.dead &&
        player.health > 0 &&
        player.position.y + player.height >= GROUND_Y - 1 &&
        player.image !== player.sprites.attack1.image &&
        player.image !== player.sprites.takeHit.image;

    enemy.isBlocking =
        keys.slash.pressed &&
        !enemy.dead &&
        enemy.health > 0 &&
        enemy.position.y + enemy.height >= GROUND_Y - 1 &&
        enemy.image !== enemy.sprites.attack1.image &&
        enemy.image !== enemy.sprites.takeHit.image;

    // PLAYER MOVEMENT

    player.velocity.x = 0;

    if (!player.dead && player.health > 0) {
        const speed = player.isBlocking ? BLOCK_SPEED : 8;

        if (keys.a.pressed) {
            player.velocity.x = -speed;
        } else if (keys.d.pressed) {
            player.velocity.x = speed;
        }

        if (player.isBlocking) {
            player.switchSprite('block');
        } else {
            if (keys.a.pressed || keys.d.pressed) {
                player.switchSprite('run');
            } else {
                player.switchSprite('idle');
            }

            if (player.velocity.y < 0) {
                player.switchSprite('jump');
            } else if (player.velocity.y > 0) {
                player.switchSprite('fall');
            }
        }
    }

    // ENEMY MOVEMENT

    enemy.velocity.x = 0;

    if (!enemy.dead && enemy.health > 0) {
        const speed = enemy.isBlocking ? BLOCK_SPEED : 8;

        if (keys.ArrowLeft.pressed) {
            enemy.velocity.x = -speed;
        } else if (keys.ArrowRight.pressed) {
            enemy.velocity.x = speed;
        }

        if (enemy.isBlocking) {
            enemy.switchSprite('block');
        } else {
            if (keys.ArrowLeft.pressed || keys.ArrowRight.pressed) {
                enemy.switchSprite('run');
            } else {
                enemy.switchSprite('idle');
            }

            if (enemy.velocity.y < 0) {
                enemy.switchSprite('jump');
            } else if (enemy.velocity.y > 0) {
                enemy.switchSprite('fall');
            }
        }
    }

    // PLAYER ATTACK COLLISION

    if (
        rectangularCollision({ rectangle1: player, rectangle2: enemy }) &&
        player.isAttacking &&
        player.frameCurrent === player.hitFrame &&
        enemy.health > 0
    ) {
        player.isAttacking = false;

        if (!enemy.isBlocking) {
            enemy.health = Math.max(0, enemy.health - 20);
            enemy.takeHit();
            playSound(hitSound);

            document.querySelector('#enemyHealth').style.width =
                enemy.health + "%";

            if (enemy.health === 0) {
                playSound(deathSound);
                gameOver = true;

                clearTimeout(gameOverTimeoutId);

                gameOverTimeoutId = setTimeout(() => {
                    if (gameOver) {
                        findWinner({ player, enemy });
                    }
                }, 1500);
            }
        }
    }

    // PLAYER MISSES

    if (player.isAttacking && player.frameCurrent === player.hitFrame) {
        player.isAttacking = false;
    }

    // ENEMY ATTACK COLLISION

    if (
        rectangularCollision({ rectangle1: enemy, rectangle2: player }) &&
        enemy.isAttacking &&
        enemy.frameCurrent === enemy.hitFrame &&
        player.health > 0
    ) {
        enemy.isAttacking = false;

        if (!player.isBlocking) {
            player.health = Math.max(0, player.health - 20);
            player.takeHit();
            playSound(hitSound);

            document.querySelector('#playerHealth').style.width =
                player.health + "%";

            if (player.health === 0) {
                playSound(deathSound);
                gameOver = true;

                clearTimeout(gameOverTimeoutId);

                gameOverTimeoutId = setTimeout(() => {
                    if (gameOver) {
                        findWinner({ player, enemy });
                    }
                }, 1500);
            }
        }
    }

    // ENEMY MISSES

    if (enemy.isAttacking && enemy.frameCurrent === enemy.hitFrame) {
        enemy.isAttacking = false;
    }
}

// RENDER

function renderFrame() {
    if (online && !isHost && gameStarted) interpolatePositions();

    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    background.update();
    shop.update();

    player.draw();
    enemy.draw();
}

// FIXED 144 UPDATES PER SECOND

const STEP = 1000 / 144;

let lastTime = 0;
let accumulator = 0;

function animate(now) {
    window.requestAnimationFrame(animate);

    if (lastTime === 0) {
        lastTime = now;
        renderFrame();
        return;
    }

    const elapsed = Math.min(now - lastTime, 250);
    lastTime = now;

    accumulator += elapsed;

    while (accumulator >= STEP) {
        gameFrame();
        accumulator -= STEP;
    }

    renderFrame();

    // ONLINE: SEND AT A FIXED RATE (host sends state, guest sends input)

    if (online && gameStarted) {
        netAcc += elapsed;

        if (netAcc >= NET_STEP) {
            netAcc %= NET_STEP;

            if (isHost) sendState();
            else sendGuestInput();
        }
    }
}

window.requestAnimationFrame(animate);

// KEYDOWN

window.addEventListener('keydown', (event) => {
    if (!gameStarted || gameOver) return;

    const key = event.key.toLowerCase();

    if (key === "/") event.preventDefault();

    if (online && !isHost) {
        sendGuestKey(key, true, event.repeat);
        return;
    }

    if (!player.dead && player.health > 0) {
        switch (key) {
            case "d":
                keys.d.pressed = true;
                break;

            case "a":
                keys.a.pressed = true;
                break;

            case "e":
                keys.e.pressed = true;
                break;

            case "w":
                if (
                    !player.isBlocking &&
                    player.position.y + player.height >= GROUND_Y
                ) {
                    player.velocity.y = -18;
                    playSound(jumpSound);
                }
                break;

            case "s":
                if (!player.isBlocking) {
                    player.attack();
                    if (!event.repeat) playSound(swordSound);
                }
                break;
        }
    }

    if (!cpuMode && !online && !enemy.dead && enemy.health > 0) {
        switch (key) {
            case "arrowleft":
                keys.ArrowLeft.pressed = true;
                break;

            case "arrowright":
                keys.ArrowRight.pressed = true;
                break;

            case "/":
                keys.slash.pressed = true;
                break;

            case "arrowup":
                if (
                    !enemy.isBlocking &&
                    enemy.position.y + enemy.height >= GROUND_Y
                ) {
                    enemy.velocity.y = -18;
                    playSound(jumpSound);
                }
                break;

            case "arrowdown":
                if (!enemy.isBlocking) {
                    enemy.attack();
                    if (!event.repeat) playSound(swordSound);
                }
                break;
        }
    }
});

// KEYUP

window.addEventListener('keyup', (event) => {
    const k = event.key.toLowerCase();

    if (online && !isHost) {
        sendGuestKey(k, false, false);
        return;
    }

    if (
        (cpuMode || online) &&
        (k === "arrowleft" || k === "arrowright" || k === "/")
    ) {
        return;
    }

    switch (k) {
        case "d":
            keys.d.pressed = false;
            break;

        case "a":
            keys.a.pressed = false;
            break;

        case "e":
            keys.e.pressed = false;
            break;

        case "arrowleft":
            keys.ArrowLeft.pressed = false;
            break;

        case "arrowright":
            keys.ArrowRight.pressed = false;
            break;

        case "/":
            keys.slash.pressed = false;
            break;
    }
});

// RESTART

document.querySelector('#restartBtn').addEventListener('click', () => {
    if (online) {
        requestOnlineRematch();
        return;
    }

    // Offline restart returns to the main menu.
    stopTimer();
    clearTimeout(gameOverTimeoutId);
    gameOverTimeoutId = null;

    gameStarted = false;
    gameOver = false;
    cpuMode = false;

    music.pause();
    music.currentTime = 0;

    document.querySelector('#gameOver').style.display = 'none';
    document.querySelector('#restartBtn').textContent = 'Restart';

    showScreen('menu');
});

// ONLINE REMATCH

function tryStartOnlineRematch() {
    if (!online || !isHost || !net) return;

    if (localRematchReady && remoteRematchReady) {
        // Tell the guest to return to character selection.
        net.send('rematch-start');

        // The host performs the same reset locally.
        beginOnlineRematch();
    }
}

function requestOnlineRematch() {
    if (!online || !net || !gameOver || localRematchReady) return;

    localRematchReady = true;

    document.querySelector('#restartBtn').textContent =
        'Waiting for friend...';

    net.send('rematch-ready');

    if (isHost) {
        tryStartOnlineRematch();
    }
}

function beginOnlineRematch() {
    if (!online || !net) return;

    // Stop anything left over from the previous match.
    stopTimer();
    clearTimeout(gameOverTimeoutId);
    gameOverTimeoutId = null;

    // Clear all held controls.
    keys.a.pressed = false;
    keys.d.pressed = false;
    keys.e.pressed = false;
    keys.ArrowLeft.pressed = false;
    keys.ArrowRight.pressed = false;
    keys.slash.pressed = false;

    // Reset match and synchronization state.
    gameStarted = false;
    gameOver = false;
    cpuMode = false;

    stateSeq = 0;
    lastState = 0;
    overSent = false;

    hostPick = null;
    guestPick = null;
    picked = false;

    localRematchReady = false;
    remoteRematchReady = false;

    // Reset the display while the players choose again.
    resetTimer();

    document.querySelector('#playerHealth').style.width = '100%';
    document.querySelector('#enemyHealth').style.width = '100%';
    document.querySelector('#gameOver').style.display = 'none';
    document.querySelector('#restartBtn').textContent = 'Restart';

    music.pause();
    music.currentTime = 0;

    // Keep the existing PeerJS connection. Do NOT call leave().
    openSelect('online');
}

// SCREENS

function showScreen(name) {
    document.querySelectorAll('.screen').forEach((s) => {
        s.style.display = 'none';
    });

    if (name) {
        document.querySelector('#' + name + 'Screen').style.display = 'flex';
    }

    document.querySelector('.hud').style.visibility =
        name ? 'hidden' : 'visible';
}

// START A MATCH

function startMatch(mode, p1Key, p2Key) {
    player = createFighter(p1Key, 'left');
    enemy = createFighter(p2Key, 'right');

    stopTimer();
    clearTimeout(gameOverTimeoutId);
    gameOverTimeoutId = null;
    resetTimer();

    gameOver = false;
    document.querySelector('#gameOver').style.display = 'none';
    document.querySelector('#restartBtn').textContent = 'Restart';

    document.querySelector('#playerHealth').style.width = '100%';
    document.querySelector('#enemyHealth').style.width = '100%';

    cpuMode = mode === 'arcade';
    gameStarted = true;
    stateSeq = 0;
    overSent = false;

    showScreen(null);

    music.play().catch(() => { });

    decreaseTimer({
        player,
        enemy,
        onTimeUp: () => {
            gameOver = true;
        }
    });
}

// ONLINE ACTIONS

const ACTIONS = {
    a: 'left',
    arrowleft: 'left',
    d: 'right',
    arrowright: 'right',
    w: 'jump',
    arrowup: 'jump',
    s: 'attack',
    arrowdown: 'attack',
    e: 'block',
    '/': 'block'
};

function sendGuestInput() {
    if (!net) return;
    gSeq = (gSeq + 1) & 0xFFFF;
    net.sendFast(packInput(gSeq, gMask, gJumps, gAttacks));
}

function sendGuestKey(key, down, repeat) {
    const action = ACTIONS[key];

    if (!action || !net) return;

    const bit = { left: BTN.LEFT, right: BTN.RIGHT, block: BTN.BLOCK }[action];

    if (bit) {
        gMask = down ? (gMask | bit) : (gMask & ~bit);
    } else if (down && !repeat) {
        // jump and attack are counters: a lost packet can't swallow them
        if (action === 'jump') gJumps = (gJumps + 1) & 255;
        if (action === 'attack') gAttacks = (gAttacks + 1) & 255;
    } else {
        return;
    }

    sendGuestInput();
}

// HOST: handle a packet from the fast channel
function onFastMessage(buf) {
    const type = new DataView(buf).getUint8(0);

    if (type === T_INPUT && isHost) {
        const i = unpackInput(buf);
        if (!isNewer(i.seq, gIn.seq)) return;
        gIn.seq = i.seq;

        applyGuestInput('left', !!(i.mask & BTN.LEFT));
        applyGuestInput('right', !!(i.mask & BTN.RIGHT));
        applyGuestInput('block', !!(i.mask & BTN.BLOCK));

        if (i.jumps !== gIn.jumps) {
            gIn.jumps = i.jumps;
            applyGuestInput('jump', true);
        }

        if (i.attacks !== gIn.attacks) {
            gIn.attacks = i.attacks;
            applyGuestInput('attack', true);
        }
    } else if (type === T_STATE && !isHost) {
        applyState(unpackState(buf));
    }
}

// let go of every key if the window loses focus (no stuck keys)
window.addEventListener('blur', () => {
    keys.a.pressed = false;
    keys.d.pressed = false;
    keys.e.pressed = false;

    if (online && !isHost) {
        gMask = 0;
        sendGuestInput();
    }
});

// DEBUG: press F2 to show ping and connection type (relay = slow, host/srflx = direct)
const netInfo = document.createElement('div');
netInfo.style.cssText =
    'position:fixed;top:4px;right:6px;z-index:50;display:none;pointer-events:none;' +
    'color:#fff;background:rgba(0,0,0,.55);font:12px monospace;padding:2px 6px;';
document.body.appendChild(netInfo);

window.addEventListener('keydown', (event) => {
    if (event.key === 'F2') {
        event.preventDefault();
        netInfo.style.display = netInfo.style.display === 'none' ? 'block' : 'none';
    }
});

setInterval(async () => {
    if (netInfo.style.display === 'none' || !online || !net) return;

    try {
        const info = await net.getInfo();
        netInfo.textContent = info ? info.rtt + ' ms | ' + info.type : '...';
    } catch (e) { }
}, 1000);

function applyGuestInput(action, down) {
    const canAct =
        gameStarted &&
        !gameOver &&
        !enemy.dead &&
        enemy.health > 0;

    switch (action) {
        case 'left':
            keys.ArrowLeft.pressed = down && canAct;
            break;

        case 'right':
            keys.ArrowRight.pressed = down && canAct;
            break;

        case 'block':
            keys.slash.pressed = down && canAct;
            break;

        case 'jump':
            if (
                down &&
                canAct &&
                !enemy.isBlocking &&
                enemy.position.y + enemy.height >= GROUND_Y
            ) {
                enemy.velocity.y = -18;
                playSound(jumpSound);
            }
            break;

        case 'attack':
            if (down && canAct && !enemy.isBlocking) {
                enemy.attack();
                playSound(swordSound);
            }
            break;
    }
}

// HOST STATE

function fighterState(f) {
    return {
        x: Math.round(f.position.x),
        y: Math.round(f.position.y),
        h: f.health,
        l: f.facingLeft ? 1 : 0,
        s: f.spriteName(),
        f: f.frameCurrent,
        d: f.dead ? 1 : 0
    };
}

function sendState() {
    stateSeq = (stateSeq + 1) & 0xFFFF;

    net.sendFast(
        packState(
            stateSeq,
            Number(document.querySelector('#timer').textContent),
            fighterState(player),
            fighterState(enemy)
        ),
        true
    );

    if (
        gameOver &&
        !overSent &&
        getComputedStyle(document.querySelector('#gameOver')).display !== 'none'
    ) {
        overSent = true;
        net.send('over', document.querySelector('#gameOverText').textContent);
    }
}

// GUEST STATE

function applyFighterState(f, s) {
    f.health = s.h;
    f.facingLeft = s.l === 1;
    f.dead = s.d === 1;

    f.setSpriteByName(s.s, s.f);
}

function applyState(s) {
    if (!gameStarted || !isNewer(s.n, lastState)) return;

    lastState = s.n;

    snaps.push({ t: performance.now(), p: s.p, e: s.e });
    if (snaps.length > 30) snaps.shift();

    applyFighterState(player, s.p);
    applyFighterState(enemy, s.e);

    document.querySelector('#playerHealth').style.width = s.p.h + '%';
    document.querySelector('#enemyHealth').style.width = s.e.h + '%';
    document.querySelector('#timer').textContent = s.t;
}

// GUEST: smooth movement by drawing positions slightly in the past
function interpolatePositions() {
    if (!snaps.length) return;

    const target = performance.now() - INTERP_MS;

    let a = snaps[0];
    let b = null;

    for (let i = snaps.length - 1; i >= 0; i--) {
        if (snaps[i].t <= target) {
            a = snaps[i];
            b = snaps[i + 1] || null;
            break;
        }
    }

    const k = b ? Math.min(1, Math.max(0, (target - a.t) / (b.t - a.t))) : 0;

    // a big jump (new match) snaps instead of sliding
    const lerp = (from, to) => (Math.abs(to - from) > 300 ? to : from + (to - from) * k);

    for (const [f, key] of [[player, 'p'], [enemy, 'e']]) {
        const from = a[key];
        const to = (b || a)[key];

        f.position.x = lerp(from.x, to.x);
        f.position.y = lerp(from.y, to.y);
    }
}

function startGuestMatch(p1Key, p2Key) {
    player = createFighter(p1Key, 'left');
    enemy = createFighter(p2Key, 'right');

    stopTimer();
    clearTimeout(gameOverTimeoutId);
    gameOverTimeoutId = null;
    resetTimer();

    document.querySelector('#gameOver').style.display = 'none';
    document.querySelector('#restartBtn').textContent = 'Restart';

    document.querySelector('#playerHealth').style.width = '100%';
    document.querySelector('#enemyHealth').style.width = '100%';

    lastState = 0;
    snaps.length = 0;
    gMask = 0;
    gameOver = false;
    gameStarted = true;

    showScreen(null);

    music.play().catch(() => { });
}

function showGuestOver(text) {
    gameOver = true;

    document.querySelector('#gameOverText').textContent = text;
    document.querySelector('#gameOver').style.display = 'flex';
}

// ONLINE HOST

function tryStartOnline() {
    if (!hostPick || !guestPick) return;

    net.send('start', {
        p1: hostPick,
        p2: guestPick
    });

    startMatch('online', hostPick, guestPick);
}

function onlinePick(key) {
    if (picked) return;

    picked = true;

    document.querySelector('#selectTitle').textContent =
        'Waiting for your friend...';

    if (isHost) {
        hostPick = key;
        tryStartOnline();
    } else {
        net.send('pick', key);
    }
}

function onGameMessage(type, data) {
    switch (type) {
        case 'pick':
            if (isHost) {
                guestPick = data;
                tryStartOnline();
            }
            break;

        case 'start':
            if (!isHost) {
                startGuestMatch(data.p1, data.p2);
            }
            break;

        case 'sfx':
            if (!isHost && soundByName[data]) {
                playSound(soundByName[data]);
            }
            break;

        case 'over':
            if (!isHost) {
                showGuestOver(data);
            }
            break;

        case 'rematch-ready':
            if (isHost) {
                remoteRematchReady = true;
                tryStartOnlineRematch();
            }
            break;

        case 'rematch-start':
            if (!isHost) {
                beginOnlineRematch();
            }
            break;
    }
}

function onConnectionLost() {
    if (!online) return;

    if (gameStarted && !gameOver) {
        gameOver = true;

        document.querySelector('#gameOverText').textContent =
            'Friend disconnected';

        document.querySelector('#gameOver').style.display = 'flex';
    } else if (!gameStarted) {
        online = false;

        const menuNote = document.querySelector('#menuNote');
        if (menuNote) {
            menuNote.textContent = 'Connection lost.';
        }

        showScreen('menu');
    } else {
        online = false;

        document.querySelector('#gameOverText').textContent =
            'Friend disconnected';

        document.querySelector('#restartBtn').textContent = 'Main Menu';
    }
}

// CHARACTER SELECT

let selectMode = null;
let p1Pick = null;

function openSelect(mode) {
    selectMode = mode;
    p1Pick = null;
    picked = false;

    document.querySelector('#selectTitle').textContent =
        mode === 'online'
            ? 'Choose your fighter'
            : 'Player 1: choose your fighter';

    showScreen('select');
}

// CHARACTER PICK

function pickCharacter(key) {
    if (selectMode === 'online') {
        onlinePick(key);
        return;
    }

    if (!p1Pick) {
        p1Pick = key;

        if (selectMode === 'arcade') {
            const names = Object.keys(CHARACTERS);
            const cpuKey = names[Math.floor(Math.random() * names.length)];

            startMatch('arcade', p1Pick, cpuKey);
        } else {
            document.querySelector('#selectTitle').textContent =
                'Player 2: choose your fighter';
        }

        return;
    }

    startMatch('versus', p1Pick, key);
}

// CHARACTER CARDS

function buildCards() {
    const list = document.querySelector('#cardList');

    for (const key in CHARACTERS) {
        const c = CHARACTERS[key];

        const card = document.createElement('div');
        card.className = 'card';

        const preview = document.createElement('canvas');
        preview.width = 80;
        preview.height = 80;

        const name = document.createElement('p');
        name.textContent = c.name;

        card.append(preview, name);
        card.addEventListener('click', () => pickCharacter(key));

        list.append(card);

        const img = new Image();

        img.onload = () => {
            const pctx = preview.getContext('2d');
            pctx.imageSmoothingEnabled = false;

            if (!c.facesRight) {
                pctx.translate(80, 0);
                pctx.scale(-1, 1);
            }

            pctx.drawImage(
                img,
                c.preview.x,
                c.preview.y,
                80,
                80,
                0,
                0,
                80,
                80
            );
        };

        img.src = c.sprites.idle.imageSrc;
    }
}

buildCards();

// MENU BUTTONS

document.querySelector('#arcadeBtn').addEventListener('click', () => {
    openSelect('arcade');
});

document.querySelector('#versusBtn').addEventListener('click', () => {
    openSelect('versus');
});

document.querySelector('#backBtn').addEventListener('click', () => {
    if (selectMode === 'online') {
        onlineApi.leave();
        online = false;
    }

    showScreen('menu');
});

// ONLINE MENU

const onlineApi = setupOnline({
    showScreen,

    onConnected: (role, connection) => {
        online = true;
        isHost = role === 'host';
        net = connection;

        gSeq = 0;
        gMask = 0;
        gJumps = 0;
        gAttacks = 0;
        gIn = { seq: 0, jumps: 0, attacks: 0 };
        stateSeq = 0;
        lastState = 0;
        snaps.length = 0;

        hostPick = null;
        guestPick = null;
        localRematchReady = false;
        remoteRematchReady = false;

        openSelect('online');
    },

    onMessage: onGameMessage,
    onFast: onFastMessage,
    onClose: onConnectionLost
});