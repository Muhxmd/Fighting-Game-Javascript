import Sprite from "./Sprites.js";
import Fighter from "./Fighter.js";
import { rectangularCollision, findWinner, decreaseTimer } from "./utils.js";
import { CHARACTERS } from "./characters.js";
import { setupOnline } from "./online.js";

const canvas = document.querySelector("canvas");
const ctx = canvas.getContext("2d");

canvas.width = 1920;
canvas.height = 1080;

ctx.fillRect(0, 0, canvas.width, canvas.height);

const GROUND_Y = canvas.height - 122;
const BLOCK_SPEED = 4;

// ONLINE STATE (declared first so everything below can use it)

let online = false;        // are we in an online game?
let isHost = false;        // true = we run the game, false = we only show it
let net = null;            // the connection to the other player
let stateSeq = 0;          // host: numbers the pictures it sends
let lastState = 0;         // guest: the newest picture we have shown
let overSent = false;      // host: did we already tell the guest the game ended?
let hostPick = null;       // the host's chosen character
let guestPick = null;      // the guest's chosen character
let picked = false;        // did I already choose on the online select screen?

// SOUNDS

const music = new Audio('./sounds/music.mp3');
music.loop = true;
music.volume = 0.3;

const jumpSound = new Audio('./sounds/jump.mp3');
const swordSound = new Audio('./sounds/sword.mp3');
const hitSound = new Audio('./sounds/hit.mp3');
const deathSound = new Audio('./sounds/death.mp3');

// names let the host tell the guest which sound to play
const soundByName = { jump: jumpSound, sword: swordSound, hit: hitSound, death: deathSound };
const soundNames = new Map(Object.entries(soundByName).map(([name, sound]) => [sound, name]));

function playSound(sound) {
    sound.currentTime = 0;
    sound.play().catch(() => { });

    // online host: the guest hears the same sound
    if (online && isHost && net) net.send('sfx', soundNames.get(sound));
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

    // each fighter needs its OWN copy of the sprite list,
    // because Fighter attaches an Image to every entry
    const sprites = {};
    for (const name in c.sprites) {
        sprites[name] = { ...c.sprites[name] };
    }

    const start = side === 'left' ? { x: 0, y: 0 } : { x: 1500, y: 100 };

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

// these two are rebuilt when a match starts (see startMatch below).
// Until then they are just the fighters you see behind the menu.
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

// CPU playerr

const cpu = {
    thinkTimer: 0,       // frames until the next decision
    attackCooldown: 0,   // frames before it may attack again
    blockTimer: 0,       // frames it keeps its shield up
    jumpCooldown: 0,

    // difficulty of the arcade wala
    reaction: 14,        // lower = faster reactions
    blockChance: 0.35,   // chance to block when the player swings
    attackChance: 0.7,   // chance to attack when in range
    jumpChance: 0.04     // chance to jump on each decision
};

function runCPU() {
    // do nothing if either fighter is down
    if (enemy.dead || enemy.health <= 0 || player.health <= 0) {
        keys.ArrowLeft.pressed = false;
        keys.ArrowRight.pressed = false;
        keys.slash.pressed = false;
        return;
    }

    // count timers down
    if (cpu.attackCooldown > 0) cpu.attackCooldown--;
    if (cpu.jumpCooldown > 0) cpu.jumpCooldown--;
    if (cpu.thinkTimer > 0) cpu.thinkTimer--;

    // keep the shield up until the block timer runs out
    if (cpu.blockTimer > 0) {
        cpu.blockTimer--;
        keys.slash.pressed = true;
        keys.ArrowLeft.pressed = false;
        keys.ArrowRight.pressed = false;
        return;
    }
    keys.slash.pressed = false;

    // only decide every few frames, like a human reaction time
    if (cpu.thinkTimer > 0) return;
    cpu.thinkTimer = cpu.reaction;

    const playerIsRight = player.position.x > enemy.position.x;
    const inRange = rectangularCollision({ rectangle1: enemy, rectangle2: player });
    const inDanger =
        player.isAttacking &&
        rectangularCollision({ rectangle1: player, rectangle2: enemy });

    keys.ArrowLeft.pressed = false;
    keys.ArrowRight.pressed = false;

    // 1) DEFEND
    if (inDanger && Math.random() < cpu.blockChance) {
        cpu.blockTimer = 35;
        return;
    }

    if (!inRange) {
        // 2) APPROACH
        if (playerIsRight) keys.ArrowRight.pressed = true;
        else keys.ArrowLeft.pressed = true;
    } else if (cpu.attackCooldown === 0 && Math.random() < cpu.attackChance) {
        // 3) ATTACK
        enemy.attack();
        playSound(swordSound);
        cpu.attackCooldown = 60;
    } else if (Math.random() < 0.2) {
        // 4) STEP BACK
        if (playerIsRight) keys.ArrowLeft.pressed = true;
        else keys.ArrowRight.pressed = true;
    }

    // 5) JUMP sometimes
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

// ANIMATION

function animate() {
    window.requestAnimationFrame(animate);

    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // ONLINE GUEST: no game rules run here, we only draw what the host sends
    if (online && !isHost && gameStarted) {
        background.update();
        shop.update();
        player.draw();
        enemy.draw();
        return;
    }

    // FACE EACH OTHER
    // "wantsLeft" = which way this fighter SHOULD look.
    // It is flipped only when that differs from the way its artwork already looks.
    const playerWantsLeft = player.position.x > enemy.position.x;
    if (!player.dead && player.health > 0) {
        player.facingLeft = playerWantsLeft === player.facesRight;
    }
    if (!enemy.dead && enemy.health > 0) {
        enemy.facingLeft = !playerWantsLeft === enemy.facesRight;
    }

    background.update();
    shop.update();
    player.update();
    enemy.update();

    // release held keys when the game is over
    if (gameOver) {
        keys.a.pressed = false;
        keys.d.pressed = false;
        keys.e.pressed = false;
        keys.ArrowLeft.pressed = false;
        keys.ArrowRight.pressed = false;
        keys.slash.pressed = false;
    }

    // CPU decides what to do this frame (Arcade mode only)
    if (cpuMode && gameStarted && !gameOver) runCPU();

    // BLOCKING: only while the block key is held, on the ground,
    // and not in the middle of an attack or a hit reaction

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
            // keep the shield up, even while walking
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

    // DETECT COLLISION (player hits enemy)

    if (
        rectangularCollision({ rectangle1: player, rectangle2: enemy }) &&
        player.isAttacking &&
        player.frameCurrent === player.hitFrame &&
        enemy.health > 0
    ) {
        player.isAttacking = false;

        // only deal damage if the enemy is NOT blocking
        if (!enemy.isBlocking) {
            enemy.health = Math.max(0, enemy.health - 20);

            enemy.takeHit();
            playSound(hitSound);

            document.querySelector('#enemyHealth').style.width =
                enemy.health + "%";

            // STOP TIMER WHEN ENEMY DIES
            if (enemy.health === 0) {
                playSound(deathSound);
                gameOver = true;
                setTimeout(() => findWinner({ player, enemy }), 1500);
            }
        }
    }

    // IF PLAYER MISSES

    if (player.isAttacking && player.frameCurrent === player.hitFrame) {
        player.isAttacking = false;
    }

    // ENEMY ATTACK COLLISION (enemy hits player)

    if (
        rectangularCollision({ rectangle1: enemy, rectangle2: player }) &&
        enemy.isAttacking &&
        enemy.frameCurrent === enemy.hitFrame &&
        player.health > 0
    ) {
        enemy.isAttacking = false;

        // only deal damage if the player is NOT blocking
        if (!player.isBlocking) {
            player.health = Math.max(0, player.health - 20);

            player.takeHit();
            playSound(hitSound);

            document.querySelector('#playerHealth').style.width =
                player.health + "%";

            // STOP TIMER WHEN PLAYER DIES
            if (player.health === 0) {
                playSound(deathSound);
                gameOver = true;
                setTimeout(() => findWinner({ player, enemy }), 1500);
            }
        }
    }

    // IF ENEMY MISSES

    if (enemy.isAttacking && enemy.frameCurrent === enemy.hitFrame) {
        enemy.isAttacking = false;
    }

    // ONLINE HOST: send the guest a picture of the game, every frame
    if (online && isHost && gameStarted) sendState();
}

animate();

// KEYDOWN

window.addEventListener('keydown', (event) => {
    if (!gameStarted || gameOver) return;

    const key = event.key.toLowerCase();

    // stop "/" from opening the browser's quick-find
    if (key === "/") event.preventDefault();

    // ONLINE GUEST: don't run the game, just send the key to the host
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
                if (!player.isBlocking && player.position.y + player.height >= GROUND_Y) {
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

    // the enemy is only keyboard-controlled in local 1v1
    // (the CPU drives it in Arcade, the other player drives it online)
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
                if (!enemy.isBlocking && enemy.position.y + enemy.height >= GROUND_Y) {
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

    // ONLINE GUEST: tell the host the key was released
    if (online && !isHost) {
        sendGuestKey(k, false, false);
        return;
    }

    // the arrow keys and "/" belong to the CPU (Arcade) or to the other player (Online)
    if ((cpuMode || online) && (k === "arrowleft" || k === "arrowright" || k === "/")) return;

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
    location.reload();
});

// SCREENS

function showScreen(name) {
    document.querySelectorAll('.screen').forEach((s) => { s.style.display = 'none'; });
    if (name) document.querySelector('#' + name + 'Screen').style.display = 'flex';

    // the health bars and timer only show during a match
    document.querySelector('.hud').style.visibility = name ? 'hidden' : 'visible';
}

// START A MATCH
// mode: 'arcade', 'versus' or 'online'   p1Key / p2Key: character names from characters.js

function startMatch(mode, p1Key, p2Key) {
    // build brand-new fighters for the chosen characters
    player = createFighter(p1Key, 'left');
    enemy = createFighter(p2Key, 'right');

    document.querySelector('#playerHealth').style.width = '100%';
    document.querySelector('#enemyHealth').style.width = '100%';

    cpuMode = mode === 'arcade';
    gameStarted = true;
    stateSeq = 0;
    overSent = false;
    showScreen(null);        // hide every menu

    music.play().catch(() => { });

    decreaseTimer({
        player,
        enemy,
        onTimeUp: () => { gameOver = true; }
    });
}

// ---------------------------------------------------------------
// ONLINE: the HOST runs the whole game. The GUEST only sends keys
// and draws the picture the host sends back.
// ---------------------------------------------------------------

// which action each key means (the guest can use WASD+E or the arrow keys+/)
const ACTIONS = {
    a: 'left', arrowleft: 'left',
    d: 'right', arrowright: 'right',
    w: 'jump', arrowup: 'jump',
    s: 'attack', arrowdown: 'attack',
    e: 'block', '/': 'block'
};

// GUEST: send one key press (or release) to the host
function sendGuestKey(key, down, repeat) {
    const action = ACTIONS[key];
    if (!action || !net || repeat) return;

    // jump and attack are one-time presses, so there is nothing to release
    if (!down && (action === 'jump' || action === 'attack')) return;

    net.send('input', { a: action, d: down });
}

// HOST: the guest controls the "enemy" fighter. Apply their key presses.
function applyGuestInput(action, down) {
    const canAct = gameStarted && !gameOver && !enemy.dead && enemy.health > 0;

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
            if (down && canAct && !enemy.isBlocking && enemy.position.y + enemy.height >= GROUND_Y) {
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

// HOST: a small summary of one fighter (short names keep messages tiny)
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

// HOST: send the picture of the game to the guest (called every frame)
function sendState() {
    net.sendState({
        n: ++stateSeq,
        p: fighterState(player),
        e: fighterState(enemy),
        t: document.querySelector('#timer').textContent
    });

    // when the game-over screen appears, tell the guest once
    if (
        gameOver &&
        !overSent &&
        getComputedStyle(document.querySelector('#gameOver')).display !== 'none'
    ) {
        overSent = true;
        net.send('over', document.querySelector('#gameOverText').textContent);
    }
}

// GUEST: copy one fighter's summary onto our fighter
function applyFighterState(f, s) {
    f.position.x = s.x;
    f.position.y = s.y;
    f.health = s.h;
    f.facingLeft = s.l === 1;
    f.dead = s.d === 1;
    f.setSpriteByName(s.s, s.f);
}

// GUEST: show the picture the host sent
function applyState(s) {
    if (!gameStarted || s.n <= lastState) return;   // ignore old pictures
    lastState = s.n;

    applyFighterState(player, s.p);
    applyFighterState(enemy, s.e);

    document.querySelector('#playerHealth').style.width = s.p.h + '%';
    document.querySelector('#enemyHealth').style.width = s.e.h + '%';
    document.querySelector('#timer').textContent = s.t;
}

// GUEST: the host told us to start a match
function startGuestMatch(p1Key, p2Key) {
    player = createFighter(p1Key, 'left');
    enemy = createFighter(p2Key, 'right');

    document.querySelector('#playerHealth').style.width = '100%';
    document.querySelector('#enemyHealth').style.width = '100%';

    lastState = 0;
    gameOver = false;
    gameStarted = true;
    showScreen(null);

    music.play().catch(() => { });
}

// GUEST: the host told us the match is over
function showGuestOver(text) {
    gameOver = true;
    document.querySelector('#gameOverText').textContent = text;
    document.querySelector('#gameOver').style.display = 'flex';
}

// HOST: start once both players have chosen a character
function tryStartOnline() {
    if (!hostPick || !guestPick) return;
    net.send('start', { p1: hostPick, p2: guestPick });
    startMatch('online', hostPick, guestPick);
}

// both players: choose your own character
function onlinePick(key) {
    if (picked) return;
    picked = true;
    document.querySelector('#selectTitle').textContent = 'Waiting for your friend...';

    if (isHost) {
        hostPick = key;
        tryStartOnline();
    } else {
        net.send('pick', key);
    }
}

// every message from the other player arrives here
function onGameMessage(type, data) {
    switch (type) {
        case 'pick':    // host: the guest chose a character
            if (isHost) {
                guestPick = data;
                tryStartOnline();
            }
            break;
        case 'start':   // guest: the host started the match
            if (!isHost) startGuestMatch(data.p1, data.p2);
            break;
        case 'input':   // host: a key press from the guest
            if (isHost) applyGuestInput(data.a, data.d);
            break;
        case 'sfx':     // guest: play a sound the host played
            if (!isHost && soundByName[data]) playSound(soundByName[data]);
            break;
        case 'state':   // guest: the picture of the game
            if (!isHost) applyState(data);
            break;
        case 'over':    // guest: the match ended
            if (!isHost) showGuestOver(data);
            break;
    }
}

// the other player left or the connection broke
function onConnectionLost() {
    if (!online) return;

    if (gameStarted && !gameOver) {
        gameOver = true;
        document.querySelector('#gameOverText').textContent = 'Friend disconnected';
        document.querySelector('#gameOver').style.display = 'flex';
    } else if (!gameStarted) {
        online = false;
        document.querySelector('#menuNote').textContent = 'Connection lost.';
        showScreen('menu');
    }
}

// CHARACTER SELECT

let selectMode = null;   // 'arcade', 'versus' or 'online'
let p1Pick = null;       // Player 1's choice, once they have made it

function openSelect(mode) {
    selectMode = mode;
    p1Pick = null;
    picked = false;
    document.querySelector('#selectTitle').textContent =
        mode === 'online' ? 'Choose your fighter' : 'Player 1: choose your fighter';
    showScreen('select');
}

function pickCharacter(key) {
    if (selectMode === 'online') {
        onlinePick(key);
        return;
    }

    // first click = Player 1
    if (!p1Pick) {
        p1Pick = key;

        if (selectMode === 'arcade') {
            // the CPU gets a random character
            const names = Object.keys(CHARACTERS);
            const cpuKey = names[Math.floor(Math.random() * names.length)];
            startMatch('arcade', p1Pick, cpuKey);
        } else {
            document.querySelector('#selectTitle').textContent = 'Player 2: choose your fighter';
        }
        return;
    }

    // second click = Player 2 (1 vs 1 only)
    startMatch('versus', p1Pick, key);
}

// build one card for every character in characters.js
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

        // draw the first frame of the idle animation onto the card
        const img = new Image();
        img.onload = () => {
            const pctx = preview.getContext('2d');
            pctx.imageSmoothingEnabled = false;

            // make every card face right, whichever way the artwork looks
            if (!c.facesRight) {
                pctx.translate(80, 0);
                pctx.scale(-1, 1);
            }

            pctx.drawImage(img, c.preview.x, c.preview.y, 80, 80, 0, 0, 80, 80);
        };
        img.src = c.sprites.idle.imageSrc;
    }
}

buildCards();

// MENU BUTTONS

document.querySelector('#arcadeBtn').addEventListener('click', () => openSelect('arcade'));
document.querySelector('#versusBtn').addEventListener('click', () => openSelect('versus'));

document.querySelector('#backBtn').addEventListener('click', () => {
    if (selectMode === 'online') {
        onlineApi.leave();     // hang up the connection
        online = false;
    }
    showScreen('menu');
});

// ONLINE MENU (the host / join screens live in online.js)

const onlineApi = setupOnline({
    showScreen,
    onConnected: (role, connection) => {
        online = true;
        isHost = role === 'host';
        net = connection;
        hostPick = null;
        guestPick = null;
        openSelect('online');
    },
    onMessage: onGameMessage,
    onClose: onConnectionLost
});