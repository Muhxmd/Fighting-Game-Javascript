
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

decreaseTimer({
    player,
    enemy,
    onTimeUp: () => { gameOver = true; }
});

// ANIMATION

function animate() {
    window.requestAnimationFrame(animate);

    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    background.update();
    shop.update();
    player.update();
    enemy.update();

    // PLAYER MOVEMENT

    player.velocity.x = 0;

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

    // ENEMY MOVEMENT

    enemy.velocity.x = 0;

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

    // DETECT COLLISION

    if (
        rectangularCollision({ rectangle1: player, rectangle2: enemy }) &&
        player.isAttacking &&
        player.frameCurrent === 4
    ) {
        player.isAttacking = false;
        enemy.takeHit();
        enemy.health = Math.max(0, enemy.health - 20);

        document.querySelector('#enemyHealth').style.width =
            enemy.health + "%";

        // STOP TIMER WHEN ENEMY DIES
        if (enemy.health === 0) {
            gameOver = true;
        }
    }

    // if player misses

    if (player.isAttacking && player.frameCurrent === 4) {
        player.isAttacking = false;
    }

    if (
        rectangularCollision({ rectangle1: enemy, rectangle2: player }) &&
        enemy.isAttacking &&
        enemy.frameCurrent === 2
    ) {
        enemy.isAttacking = false;
        player.takeHit();
        player.health = Math.max(0, player.health - 20);

        document.querySelector('#playerHealth').style.width =
            player.health + "%";

        // STOP TIMER WHEN PLAYER DIES
        if (player.health === 0) {
            gameOver = true;
        }
    }

    // if enemy misses

    if (enemy.isAttacking && enemy.frameCurrent === 2) {
        enemy.isAttacking = false;
    }

    fpsFrames++;
    const fpsNow = performance.now();

    if (fpsNow - fpsLast >= 1000) {
        fpsValue = fpsFrames;
        fpsFrames = 0;
        fpsLast = fpsNow;
    }

    ctx.fillStyle = "white";
    ctx.font = "40px Arial";
    ctx.fillText("FPS: " + fpsValue, 20, 60);
}

animate();

// KEYDOWN

window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();

    if (!player.dead) {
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
                }
                break;
            case "s":
                player.attack();
                break;
        }
    }

    if (!enemy.dead) {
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
                }
                break;
            case "arrowdown":
                enemy.attack();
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
