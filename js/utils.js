
export function rectangularCollision({ rectangle1, rectangle2 }) {
    return (
        rectangle1.attackbox.position.x + rectangle1.attackbox.width >= rectangle2.position.x &&
        rectangle1.attackbox.position.x <= rectangle2.position.x + rectangle2.width &&
        rectangle1.attackbox.position.y + rectangle1.attackbox.height >= rectangle2.position.y &&
        rectangle1.attackbox.position.y <= rectangle2.position.y + rectangle2.height
    );
}

let timer = 60;
let timeId;

export function findWinner({ player, enemy }) {
    clearTimeout(timeId);

    const gameOverEl = document.querySelector('#gameOver');
    const textEl = document.querySelector('#gameOverText');
    gameOverEl.style.display = "flex";

    if (player.health === enemy.health) {
        textEl.innerHTML = 'Tie';
    } else if (player.health > enemy.health) {
        textEl.innerHTML = 'Player 1 wins';
    } else {
        textEl.innerHTML = 'Player 2 wins';
    }
}

export function decreaseTimer({ player, enemy, onTimeUp }) {

    // STOP TIMER WHEN EITHER FIGHTER DIES
    if (player.health <= 0 || enemy.health <= 0) {
        clearTimeout(timeId);
        return;
    }

    if (timer > 0) {
        timeId = setTimeout(() => decreaseTimer({ player, enemy, onTimeUp }), 1000);
        timer--;
        document.querySelector("#timer").innerHTML = timer;
    }

    if (timer === 0) {
        findWinner({ player, enemy });
        if (onTimeUp) onTimeUp();
    }
}
