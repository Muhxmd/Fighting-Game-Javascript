// characters.js: one "recipe" per character

export const CHARACTERS = {
    ronin: {
        name: 'Ronin',
        scale: 7,
        offset: { x: 615, y: 360 },
        hitFrame: 4,            // the attack frame on which the sword connects
        facesRight: true,       // which way the artwork looks
        preview: { x: 54, y: 55 },
        sprites: {
            idle: { imageSrc: './images/hero1/idle.png', framesMax: 8 },
            run: { imageSrc: './images/hero1/Run.png', framesMax: 8 },
            jump: { imageSrc: './images/hero1/Jump.png', framesMax: 2 },
            fall: { imageSrc: './images/hero1/Fall.png', framesMax: 2 },
            block: { imageSrc: './images/hero1/Block.png', framesMax: 4 },
            attack1: { imageSrc: './images/hero1/Attack1.png', framesMax: 6 },
            takeHit: { imageSrc: './images/hero1/Take hit - white silhouette.png', framesMax: 4 },
            death: { imageSrc: './images/hero1/Death.png', framesMax: 6 }
        },
        attackBox: { offset: { x: 200, y: 250 }, width: 470, height: 150 }
    },

    oni: {
        name: 'Oni',
        scale: 7,
        offset: { x: 615, y: 396 },
        hitFrame: 2,
        facesRight: false,
         preview: { x: 62, y: 60 }, 
        sprites: {
            idle: { imageSrc: './images/hero2/Idle.png', framesMax: 4 },
            run: { imageSrc: './images/hero2/Run.png', framesMax: 8 },
            jump: { imageSrc: './images/hero2/Jump.png', framesMax: 2 },
            fall: { imageSrc: './images/hero2/Fall.png', framesMax: 2 },
            block: { imageSrc: './images/hero2/Block.png', framesMax: 4 },
            attack1: { imageSrc: './images/hero2/Attack1.png', framesMax: 4 },
            takeHit: { imageSrc: './images/hero2/Take hit.png', framesMax: 3 },
            death: { imageSrc: './images/hero2/Death.png', framesMax: 7 }
        },
        attackBox: { offset: { x: -480, y: 250 }, width: 470, height: 150 }
    }
};