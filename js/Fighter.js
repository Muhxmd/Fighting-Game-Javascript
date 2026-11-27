import Sprite from "./Sprites.js";

export default class Fighter extends Sprite {
    constructor({
        canvas,
        ctx,
        position,
        velocity,
        color = 'Red',
        imageSrc,
        scale = 1,
        framesMax = 1,
        offset = { x: 0, y: 0 },
        sprites,
        gravity = 0.5,
        attackBox = { offset: {}, width: undefined, height: undefined },
        frameHold = 5,
        hitFrame = 2,
        facesRight = true
    }) {
        super({ ctx, position, imageSrc, scale, framesMax, offset });

        this.canvas = canvas;
        this.velocity = velocity;
        this.gravity = gravity;
        this.width = 130;
        this.height = 490;
        this.isAttacking = false;
        this.facingLeft = false;
        this.isBlocking = false;
        this.hitFrame = hitFrame;
        this.facesRight = facesRight;
        this.baseAttackOffsetX = attackBox.offset.x;

        this.attackbox = {
            position: {
                x: this.position.x,
                y: this.position.y
            },
            offset: attackBox.offset,
            width: attackBox.width,
            height: attackBox.height
        };

        this.color = color;
        this.health = 100;
        this.frameCurrent = 0;
        this.frameElapsed = 0;
        this.frameHold = 10;
        this.sprites = sprites;
        this.dead = false;

        for (const sprite in this.sprites) {
            this.sprites[sprite].image = new Image();

            this.sprites[sprite].image.onerror = () =>
                console.error(
                    'Image failed to load (check path/filename/case):',
                    this.sprites[sprite].imageSrc
                );

            this.sprites[sprite].image.src =
                this.sprites[sprite].imageSrc;
        }
    }

    draw() {
        if (!this.image.complete || this.image.naturalWidth === 0) return;

        if (this.facingLeft) {
            this.ctx.save();
            this.ctx.scale(-1, 1);
            this.ctx.drawImage(
                this.image,
                this.frameCurrent * (this.image.width / this.framesMax),
                0,
                this.image.width / this.framesMax,
                this.image.height,
                -this.position.x - this.offset.x - this.width,
                this.position.y - this.offset.y,
                (this.image.width / this.framesMax) * this.scale,
                this.image.height * this.scale
            );
            this.ctx.restore();
        } else {
            super.draw();
        }
    }

    update() {
        this.draw();

        // FREEZE ON LAST DEATH FRAME
        if (
            this.health <= 0 &&
            this.image === this.sprites.death.image &&
            this.frameCurrent >= this.sprites.death.framesMax - 1
        ) {
            this.dead = true;
        }

        if (!this.dead) {
            this.animateFrame();
        }

        // ATTACK BOX (mirrored when facing left)

        this.attackbox.position.x = this.facingLeft
            ? this.position.x + this.width - this.baseAttackOffsetX - this.attackbox.width
            : this.position.x + this.baseAttackOffsetX;

        this.attackbox.position.y =
            this.position.y + this.attackbox.offset.y;

        // drawing of attack Box
        // this.ctx.fillRect(
        //     this.attackbox.position.x,
        //     this.attackbox.position.y,
        //     this.attackbox.width,
        //     this.attackbox.height
        // );

        // STOP MOVEMENT AFTER DEATH
        if (this.dead || this.health <= 0) {
            this.velocity.x = 0;
            this.velocity.y = 0;
            return;
        }

        this.position.y += this.velocity.y;
        this.position.x += this.velocity.x;

        if (this.position.x < 0) {
            this.position.x = 0;
        }

        if (this.position.x + this.width > this.canvas.width) {
            this.position.x = this.canvas.width - this.width;
        }

        const groundY = this.canvas.height - 122;

        if (
            this.position.y + this.height + this.velocity.y >=
            groundY
        ) {
            this.velocity.y = 0;
            this.position.y = groundY - this.height;
        } else {
            this.velocity.y += this.gravity;
        }
    }

    attack() {
        if (this.dead || this.health <= 0 || this.isBlocking) return;

        this.switchSprite('attack1');
        this.isAttacking = true;
    }

    takeHit() {
        if (this.health <= 0) {
            if (this.image !== this.sprites.death.image) {
                this.isAttacking = false;
                this.image = this.sprites.death.image;
                this.framesMax = this.sprites.death.framesMax;
                this.frameCurrent = 0;
                this.frameElapsed = 0;
            }
        } else {
            this.switchSprite('takeHit');
        }
    }

    // ONLINE: which animation is playing right now? ("idle", "run", "block"...)
    spriteName() {
        for (const name in this.sprites) {
            if (this.sprites[name].image === this.image) return name;
        }
        return 'idle';
    }

    // ONLINE: show a given animation frame (the guest uses this to copy the host)
    setSpriteByName(name, frame) {
        const s = this.sprites[name];
        if (!s) return;
        this.image = s.image;
        this.framesMax = s.framesMax;
        this.frameCurrent = frame;
    }

    switchSprite(sprite) {

        // DEATH ANIMATION PROTECTION
        if (this.image === this.sprites.death.image) {
            if (
                this.frameCurrent >=
                this.sprites.death.framesMax - 1
            ) {
                this.dead = true;
            }

            return;
        }

        // ATTACK ANIMATION PROTECTION
        if (
            this.image === this.sprites.attack1.image &&
            this.frameCurrent <
            this.sprites.attack1.framesMax - 1
        ) return;

        // TAKE HIT ANIMATION PROTECTION
        if (
            this.image === this.sprites.takeHit.image &&
            this.frameCurrent <
            this.sprites.takeHit.framesMax - 1
        ) return;

        switch (sprite) {
            case 'idle':
                if (this.image !== this.sprites.idle.image) {
                    this.image = this.sprites.idle.image;
                    this.framesMax = this.sprites.idle.framesMax;
                    this.frameCurrent = 0;
                }
                break;

            case 'run':
                if (this.image !== this.sprites.run.image) {
                    this.image = this.sprites.run.image;
                    this.framesMax = this.sprites.run.framesMax;
                    this.frameCurrent = 0;
                }
                break;

            case 'jump':
                if (this.image !== this.sprites.jump.image) {
                    this.image = this.sprites.jump.image;
                    this.framesMax = this.sprites.jump.framesMax;
                    this.frameCurrent = 0;
                }
                break;

            case 'fall':
                if (this.image !== this.sprites.fall.image) {
                    this.image = this.sprites.fall.image;
                    this.framesMax = this.sprites.fall.framesMax;
                    this.frameCurrent = 0;
                }
                break;

            case 'block':
                if (this.image !== this.sprites.block.image) {
                    this.image = this.sprites.block.image;
                    this.framesMax = this.sprites.block.framesMax;
                    this.frameCurrent = 0;
                }
                break;

            case 'attack1':
                if (this.image !== this.sprites.attack1.image) {
                    this.image = this.sprites.attack1.image;
                    this.framesMax = this.sprites.attack1.framesMax;
                    this.frameCurrent = 0;
                }
                break;

            case 'takeHit':
                if (this.image !== this.sprites.takeHit.image) {
                    this.image = this.sprites.takeHit.image;
                    this.framesMax = this.sprites.takeHit.framesMax;
                    this.frameCurrent = 0;
                }
                break;

            case 'death':
                if (this.image !== this.sprites.death.image) {
                    this.image = this.sprites.death.image;
                    this.framesMax = this.sprites.death.framesMax;
                    this.frameCurrent = 0;
                    this.frameElapsed = 0;
                }
                break;
        }
    }
}