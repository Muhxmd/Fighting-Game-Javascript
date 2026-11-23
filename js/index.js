import Sprite from "./Sprites.js";
import Fighter from "./Fighter.js";
import { rectangularCollision, findWinner, decreaseTimer } from "./utils.js";

const canvas = document.querySelector("canvas");
const ctx = canvas.getContext("2d");

canvas.width = 1920;
canvas.height = 1080;

ctx.fillRect(0, 0, canvas.width, canvas.height);

const GROUND_Y = canvas.height - 122;
const BLOCK_SPEED = 4;

// SOUNDS

const music = new Audio('./sounds/music.mp3');
music.loop = true;
music.volume = 0.3;

const jumpSound = new Audio('./sounds/jump.mp3');
const swordSound = new Audio('./sounds/sword.mp3');
const hitSound = new Audio('./sounds/hit.mp3');
const deathSound = new Audio('./sounds/death.mp3');

function playSound(sound) {
    sound.currentTime = 0;
    sound.play().catch(() => { });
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

// PLAYER

const player = new Fighter({
    canvas,
    ctx,
    position: { x: 0, y: 0 },
    velocity: { x: 0, y: 0 },
    imageSrc: './images/hero1/idle.png',
    framesMax: 8,
    scale: 7,
    offset: { x: 615, y: 360 },

    sprites: {
        idle: { imageSrc: './images/hero1/idle.png', framesMax: 8 },
        run: { imageSrc: './images/hero1/Run.png', framesMax: 8 },
        jump: { imageSrc: './images/hero1/Jump.png', framesMax: 2 },
        fall: { imageSrc: './images/hero1/Fall.png', framesMax: 2 },
        block: { imageSrc: './images/hero1/Block.png', framesMax: 4 },
        attack1: { imageSrc: './images/hero1/Attack1.png', framesMax: 6 },
        takeHit: {
            imageSrc: './images/hero1/Take hit - white silhouette.png',
            framesMax: 4
        },
        death: {
            imageSrc: './images/hero1/Death.png',
            framesMax: 6
        }
    },
    attackBox: {
        offset: {
            x: 200,
            y: 250
        },
        width: 470,
        height: 150
    },
});

// ENEMY

const enemy = new Fighter({
    canvas,
    ctx,
    position: { x: 1500, y: 100 },
    velocity: { x: 0, y: 0 },
    color: 'blue',
    imageSrc: './images/hero2/Idle.png',
    framesMax: 4,
    scale: 7,
    offset: { x: 615, y: 396 },

    sprites: {
        idle: { imageSrc: './images/hero2/Idle.png', framesMax: 4 },
        run: { imageSrc: './images/hero2/Run.png', framesMax: 8 },
        jump: { imageSrc: './images/hero2/Jump.png', framesMax: 2 },
        fall: { imageSrc: './images/hero2/Fall.png', framesMax: 2 },
        block: { imageSrc: './images/hero2/Block.png', framesMax: 4 },
        attack1: {
            imageSrc: './images/hero2/Attack1.png',
            framesMax: 4
        },
        takeHit: {
            imageSrc: './images/hero2/Take hit.png',
            framesMax: 3
        },
        death: {
            imageSrc: './images/hero2/Death.png',
            framesMax: 7
        }
    },
    attackBox: {
        offset: {
            x: -480,
            y: 250
        },
        width: 470,
        height: 150
    },
});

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

    // FACE EACH OTHER (flip both when the player crosses to the right of the enemy)
    const crossed = player.position.x > enemy.position.x;
    if (!player.dead && player.health > 0) player.facingLeft = crossed;
    if (!enemy.dead && enemy.health > 0) enemy.facingLeft = crossed;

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
        player.frameCurrent === 4 &&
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

    if (player.isAttacking && player.frameCurrent === 4) {
        player.isAttacking = false;
    }

    // ENEMY ATTACK COLLISION (enemy hits player)

    if (
        rectangularCollision({ rectangle1: enemy, rectangle2: player }) &&
        enemy.isAttacking &&
        enemy.frameCurrent === 2 &&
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

    if (enemy.isAttacking && enemy.frameCurrent === 2) {
        enemy.isAttacking = false;
    }
}

animate();

// KEYDOWN

window.addEventListener('keydown', (event) => {
    if (!gameStarted || gameOver) return;

    const key = event.key.toLowerCase();

    // stop "/" from opening the browser's quick-find
    if (key === "/") event.preventDefault();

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

    // the enemy is only keyboard-controlled in 1v1 (the CPU drives it in Arcade)
    if (!cpuMode && !enemy.dead && enemy.health > 0) {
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

    // in Arcade mode the arrow keys and "/" belong to the CPU, so ignore them
    if (cpuMode && (k === "arrowleft" || k === "arrowright" || k === "/")) return;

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

// START

function startGame(mode) {
    cpuMode = mode === 'arcade';
    gameStarted = true;
    document.querySelector('#startScreen').style.display = 'none';

    music.play().catch(() => { });

    decreaseTimer({
        player,
        enemy,
        onTimeUp: () => { gameOver = true; }
    });
}

document.querySelector('#arcadeBtn').addEventListener('click', () => startGame('arcade'));
document.querySelector('#versusBtn').addEventListener('click', () => startGame('versus'));