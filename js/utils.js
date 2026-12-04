// utils.js: hit detection, the timer, and the winner screen

export function rectangularCollision({ rectangle1, rectangle2 }) {
    return (
        rectangle1.attackbox.position.x + rectangle1.attackbox.width >= rectangle2.position.x &&
        rectangle1.attackbox.position.x <= rectangle2.position.x + rectangle2.width &&
        rectangle1.attackbox.position.y + rectangle1.attackbox.height >= rectangle2.position.y &&
        rectangle1.attackbox.position.y <= rectangle2.position.y + rectangle2.height
    );
}

let timer = 60;
let timerId;

// show the game-over screen with the winner
export function findWinner({ player, enemy }) {
    clearTimeout(timerId);

    const overlay = document.querySelector('#gameOver');
    const text = document.querySelector('#gameOverText');
    overlay.style.display = 'flex';

    if (player.health === enemy.health) {
        text.innerHTML = 'Tie';
    } else if (player.health > enemy.health) {
        text.innerHTML = 'Player 1 wins';
    } else {
        text.innerHTML = 'Player 2 wins';
    }
}

// count down from 60. When it reaches 0, tell the game and show the winner.
export function decreaseTimer({ player, enemy, onTimeUp }) {
    // stop the clock if somebody already died
    if (player.health <= 0 || enemy.health <= 0) {
        clearTimeout(timerId);
        return;
    }

    if (timer > 0) {
        timerId = setTimeout(() => decreaseTimer({ player, enemy, onTimeUp }), 1000);
        timer--;
        document.querySelector('#timer').innerHTML = timer;
    }

    if (timer === 0) {
        if (onTimeUp) onTimeUp();
        findWinner({ player, enemy });
    }
}
