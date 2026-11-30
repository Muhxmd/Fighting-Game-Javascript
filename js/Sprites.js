// Sprites.js: draws one picture (or one animated strip of frames)

export default class Sprite {
    constructor({
        ctx,
        position,
        imageSrc,
        scale = 1,
        framesMax = 1,
        offset = { x: 0, y: 0 },
        frameHold = 5
    }) {
        this.ctx = ctx;
        this.position = position;
        this.width = 50;
        this.height = 150;
        this.image = new Image();
        this.image.src = imageSrc;
        this.scale = scale;
        this.framesMax = framesMax;
        this.frameCurrent = 0;
        this.frameElapsed = 0;
        this.frameHold = frameHold;
        this.offset = offset;
    }

    draw() {
        if (!this.image.complete || this.image.naturalWidth === 0) return;

        this.ctx.drawImage(
            this.image,
            this.frameCurrent * (this.image.width / this.framesMax),
            0,
            this.image.width / this.framesMax,
            this.image.height,
            this.position.x - this.offset.x,
            this.position.y - this.offset.y,
            (this.image.width / this.framesMax) * this.scale,
            this.image.height * this.scale
        );
    }

    // move to the next frame of the strip every "frameHold" game frames
    animateFrame() {
        this.frameElapsed++;

        if (this.frameElapsed % this.frameHold === 0) {
            if (this.frameCurrent < this.framesMax - 1) {
                this.frameCurrent++;
            } else {
                this.frameCurrent = 0;
            }
        }
    }

    update() {
        this.draw();
        this.animateFrame();
    }
}