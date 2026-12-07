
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

// Stop the current countdown
export function stopTimer() {
    clearTimeout(timerId);
    timerId = null;
}

// Reset the countdown for a new match
export function resetTimer() {
    stopTimer();
    timer = 60;
    document.querySelector('#timer').textContent = timer;
}

// Show the game-over screen with the winner
export function findWinner({ player, enemy }) {
    stopTimer();

    const overlay = document.querySelector('#gameOver');
    const text = document.querySelector('#gameOverText');

    overlay.style.display = 'flex';

    if (player.health === enemy.health) {
        text.textContent = 'Tie';
    } else if (player.health > enemy.health) {
        text.textContent = 'Player 1 wins';
    } else {
        text.textContent = 'Player 2 wins';
    }
}

// Count down from 60
export function decreaseTimer({ player, enemy, onTimeUp }) {
    if (player.health <= 0 || enemy.health <= 0) {
        stopTimer();
        return;
    }

    if (timer > 0) {
        timerId = setTimeout(() => {
            decreaseTimer({ player, enemy, onTimeUp });
        }, 1000);

        timer--;

        document.querySelector('#timer').textContent = timer;
    }

    if (timer === 0) {
        stopTimer();

        if (onTimeUp) onTimeUp();

        findWinner({ player, enemy });
    }
}
