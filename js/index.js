let fpsFrames = 0, fpsLast = performance.now(), fpsValue = 0;
import Sprite from "./Sprites.js";
import Fighter from "./Fighter.js";
import { rectangularCollision, findWinner, decreaseTimer } from "./utils.js";

const canvas = document.querySelector("canvas");
const ctx = canvas.getContext("2d");

canvas.width = 1920;
canvas.height = 1080;

ctx.fillRect(0, 0, canvas.width, canvas.height);

const GROUND_Y = canvas.height - 122;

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
    ArrowRight: { pressed: false },
    ArrowLeft: { pressed: false }
};

let gameOver = false;
let gameStarted = false;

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
        keys.ArrowLeft.pressed = false;
        keys.ArrowRight.pressed = false;
    }

    // PLAYER MOVEMENT

    player.velocity.x = 0;

    if (!player.dead && player.health > 0) {
        if (keys.a.pressed) {
            player.velocity.x = -8;
            player.switchSprite('run');
        } else if (keys.d.pressed) {
            player.velocity.x = 8;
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

    // ENEMY MOVEMENT

    enemy.velocity.x = 0;

    if (!enemy.dead && enemy.health > 0) {
        if (keys.ArrowLeft.pressed) {
            enemy.velocity.x = -8;
            enemy.switchSprite('run');
        } else if (keys.ArrowRight.pressed) {
            enemy.velocity.x = 8;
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

    // DETECT COLLISION

    if (
        rectangularCollision({ rectangle1: player, rectangle2: enemy }) &&
        player.isAttacking &&
        player.frameCurrent === 4 &&
        enemy.health > 0
    ) {
        player.isAttacking = false;

        // REDUCE ENEMY HEALTH FIRST
        enemy.health = Math.max(0, enemy.health - 20);

        // TRIGGER ENEMY ANIMATION + HIT SOUND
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

    // IF PLAYER MISSES

    if (player.isAttacking && player.frameCurrent === 4) {
        player.isAttacking = false;
    }

    // ENEMY ATTACK COLLISION

    if (
        rectangularCollision({ rectangle1: enemy, rectangle2: player }) &&
        enemy.isAttacking &&
        enemy.frameCurrent === 2 &&
        player.health > 0
    ) {
        enemy.isAttacking = false;

        // REDUCE PLAYER HEALTH FIRST
        player.health = Math.max(0, player.health - 20);

        // TRIGGER PLAYER ANIMATION + HIT SOUND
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

    if (!player.dead && player.health > 0) {
        switch (key) {
            case "d":
                keys.d.pressed = true;
                break;
            case "a":
                keys.a.pressed = true;
                break;
            case "w":
                if (player.position.y + player.height >= GROUND_Y) {
                    player.velocity.y = -18;
                    playSound(jumpSound);
                }
                break;
            case "s":
                player.attack();
                if (!event.repeat) playSound(swordSound);
                break;
        }
    }

    if (!enemy.dead && enemy.health > 0) {
        switch (key) {
            case "arrowleft":
                keys.ArrowLeft.pressed = true;
                break;
            case "arrowright":
                keys.ArrowRight.pressed = true;
                break;
            case "arrowup":
                if (enemy.position.y + enemy.height >= GROUND_Y) {
                    enemy.velocity.y = -18;
                    playSound(jumpSound);
                }
                break;
            case "arrowdown":
                enemy.attack();
                if (!event.repeat) playSound(swordSound);
                break;
        }
    }
});

// KEYUP

window.addEventListener('keyup', (event) => {
    switch (event.key.toLowerCase()) {
        case "d":
            keys.d.pressed = false;
            break;

        case "a":
            keys.a.pressed = false;
            break;

        case "arrowleft":
            keys.ArrowLeft.pressed = false;
            break;

        case "arrowright":
            keys.ArrowRight.pressed = false;
            break;
    }
});

// RESTART

document.querySelector('#restartBtn').addEventListener('click', () => {
    location.reload();
});

// START

document.querySelector('#startBtn').addEventListener('click', () => {
    gameStarted = true;
    document.querySelector('#startScreen').style.display = 'none';

    music.play().catch(() => { });

    decreaseTimer({
        player,
        enemy,
        onTimeUp: () => { gameOver = true; }
    });
});