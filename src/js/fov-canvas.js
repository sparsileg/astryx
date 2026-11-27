/**
 * fov-canvas.js
 * Canvas rendering for Field of View visualization
 */

const FOVCanvas = {
    canvas: null,
    ctx: null,
    showMoon: false,
    showCrosshair: false,
    dssImage: null,
    largeMode: false,
    dragBox: null,       // {x, y, width, height} in canvas pixels
    dragBoxAngle: 0,     // rotation in degrees, 0 = north up
    isDragging: false,
    dragOffsetX: 0,
    dragOffsetY: 0,
    colors: null,        // the theme's overlay colors, read by clear() (Issue #407)

    /**
     * Initialize canvas
     * @param {string} canvasId - Canvas element ID
     */
    init(canvasId) {
        this.canvas = document.getElementById(canvasId);
        if (!this.canvas) {
            console.error('Canvas element not found:', canvasId);
            return false;
        }
        this.ctx = this.canvas.getContext('2d');
        return true;
    },

    /**
     * Set moon visibility
     * @param {boolean} show - Show moon overlay
     */
    setShowMoon(show) {
        this.showMoon = show;
    },

    /**
     * Draw the Wider mode sky image over the whole canvas
     * @param {HTMLImageElement} img - Image to draw as background
     */
    renderBackground(img) {
        if (!this.ctx || !img) return;
        this.ctx.drawImage(img, 0, 0, this.canvas.width, this.canvas.height);
    },

    /**
     * Read the theme's overlay colors (Issue #407)
     * @returns {object} Color for each overlay, and the markers' blend mode
     */
    readColors() {
        const styles = getComputedStyle(document.documentElement);
        const read = name => styles.getPropertyValue(`--fov-${name}`).trim();
        return {
            background: read('background'),
            frame: read('frame'),
            marker: read('marker'),
            markerBlend: read('marker-blend'),
            outlineShadow: read('outline-shadow'),
            targetFill: read('target-fill'),
            targetOutline: read('target-outline'),
            moonFill: read('moon-fill'),
            moonRing: read('moon-ring'),
            moonDash: read('moon-dash'),
            widerShade: read('wider-shade'),
        };
    },

    /**
     * Clear canvas. Every draw starts here, so it reads the theme's colors
     * for the rest of the draw
     */
    clear() {
        if (!this.ctx) return;
        this.colors = this.readColors();
        this.ctx.fillStyle = this.colors.background;
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    },

    /**
     * Size the canvas to the sensor's shape: as wide as its container
     * allows, no taller than FOV_VIEW_MAX_HEIGHT_VH. A drag box keeps its
     * place relative to the canvas.
     * @param {object} fovData - FOV calculation results
     */
    sizeToFrame(fovData) {
        if (!this.canvas) return;
        const aspect = fovData.fovWidth / fovData.fovHeight;
        const maxWidth = this.canvas.parentElement.clientWidth;
        const maxHeight = window.innerHeight * APP_CONFIG.FOV_VIEW_MAX_HEIGHT_VH / 100;
        const width = Math.round(Math.min(maxWidth, maxHeight * aspect));
        const height = Math.round(width / aspect);
        if (width === this.canvas.width && height === this.canvas.height) return;

        if (this.dragBox) {
            const sx = width / this.canvas.width;
            const sy = height / this.canvas.height;
            this.dragBox = {
                x: this.dragBox.x * sx,
                y: this.dragBox.y * sy,
                width: this.dragBox.width * sx,
                height: this.dragBox.height * sy
            };
        }
        this.canvas.width = width;
        this.canvas.height = height;
    },

    /**
     * Render the Actual view. The canvas is the sensor frame; turning the
     * camera turns the sky (image, target, moon, N marker) inside it.
     * @param {object} fovData - FOV calculation results
     * @param {object} target - Target object with size_max and size_min, and
     *   skyX/skyY: its offset from the frame's center in arcminutes, or null
     */
    render(fovData, target) {
        if (!this.ctx) return;

        this.clear();

        const width = this.canvas.width;
        const height = this.canvas.height;
        const skyAngle = -(this.dragBoxAngle || 0) * Math.PI / 180;
        const scale = width / fovData.fovWidthArcmin;     // pixels per arcminute

        this.ctx.save();
        this.ctx.translate(width / 2, height / 2);
        this.ctx.rotate(skyAngle);

        // The sky image is a square covering the frame's diagonal, so it
        // fills the frame at any angle
        if (this.dssImage) {
            const side = Math.hypot(fovData.fovWidthArcmin, fovData.fovHeightArcmin) * scale;
            this.ctx.drawImage(this.dssImage, -side / 2, -side / 2, side, side);
        }

        if (target && target.size_max && target.size_min) {
            this.drawTarget(target.skyX * scale, target.skyY * scale, target.size_max * scale, target.size_min * scale);
        }

        if (this.showMoon) {
            const moonRadius = FOVCalculations.getFullMoonDiameter() * scale / 2;
            this.drawMoon(0, 0, moonRadius, moonRadius);
        }
        this.ctx.restore();

        this.drawFOVBorder(width, height);
        if (this.showCrosshair) this.drawCenterCrosshair();
        this.drawNorthMarker(skyAngle);
    },

    /**
     * Remove all drag listeners by replacing canvas with a clone
     */
    removeDragListeners() {
        if (!this.canvas) return;
        const newCanvas = this.canvas.cloneNode(true);
        this.canvas.parentNode.replaceChild(newCanvas, this.canvas);
        this.canvas = newCanvas;
        this.ctx = newCanvas.getContext('2d');
        this.dragBox = null;
        this.isDragging = false;
        this.largeImage = null;
        this.canvas.style.cursor = 'default';
    },

    /**
     * Setup drag event listeners on canvas for larger mode
     */
    setupDragListeners(onDragCallback) {
        // Once per canvas: Wider reloads its image on every telescope, sensor
        // or Sky Image change, and only the latest callback runs (Issue #331)
        this._onDrag = onDragCallback;
        if (this._dragListenersOn === this.canvas) return;
        this._dragListenersOn = this.canvas;

        this.canvas.addEventListener('mousedown', (e) => {
            if (!this.dragBox) return;
            const rect = this.canvas.getBoundingClientRect();
            const mx = (e.clientX - rect.left) * (this.canvas.width / rect.width);
            const my = (e.clientY - rect.top) * (this.canvas.height / rect.height);
            const { x, y, width, height } = this.dragBox;
            if (mx >= x && mx <= x + width && my >= y && my <= y + height) {
                this.isDragging = true;
                this.dragOffsetX = mx - x;
                this.dragOffsetY = my - y;
                this.canvas.style.cursor = 'grabbing';

                const onMouseMove = (e) => {
                    if (!this.isDragging || !this.dragBox) return;
                    const rect = this.canvas.getBoundingClientRect();
                    const mx = (e.clientX - rect.left) * (this.canvas.width / rect.width);
                    const my = (e.clientY - rect.top) * (this.canvas.height / rect.height);
                    this.dragBox.x = mx - this.dragOffsetX;
                    this.dragBox.y = my - this.dragOffsetY;
                    this.clampDragBox();
                    if (this._onDrag) this._onDrag();
                };

                const onMouseUp = () => {
                    this.isDragging = false;
                    this.canvas.style.cursor = 'grab';
                    document.removeEventListener('mousemove', onMouseMove);
                    document.removeEventListener('mouseup', onMouseUp);
                };

                document.addEventListener('mousemove', onMouseMove);
                document.addEventListener('mouseup', onMouseUp);
            }
        });

        // Show grab cursor when hovering over box
        this.canvas.addEventListener('mousemove', (e) => {
            if (this.isDragging || !this.dragBox) return;
            const rect = this.canvas.getBoundingClientRect();
            const mx = (e.clientX - rect.left) * (this.canvas.width / rect.width);
            const my = (e.clientY - rect.top) * (this.canvas.height / rect.height);
            const { x, y, width, height } = this.dragBox;
            this.canvas.style.cursor = (mx >= x && mx <= x + width && my >= y && my <= y + height)
                ? 'grab' : 'default';
        });
    },

    /**
     * Draw static crosshair at canvas center for Actual mode
     */
    drawCenterCrosshair() {
        const cx = this.canvas.width / 2;
        const cy = this.canvas.height / 2;
        const armLen = 14;
        const gapLen = 4;
        this.ctx.save();
        this.ctx.globalCompositeOperation = this.colors.markerBlend;
        this.ctx.strokeStyle = this.colors.marker;
        this.ctx.lineWidth = 2;
        this.ctx.beginPath();
        this.ctx.moveTo(cx - armLen, cy);
        this.ctx.lineTo(cx - gapLen, cy);
        this.ctx.moveTo(cx + gapLen, cy);
        this.ctx.lineTo(cx + armLen, cy);
        this.ctx.moveTo(cx, cy - armLen);
        this.ctx.lineTo(cx, cy - gapLen);
        this.ctx.moveTo(cx, cy + gapLen);
        this.ctx.lineTo(cx, cy + armLen);
        this.ctx.stroke();
        this.ctx.beginPath();
        this.ctx.arc(cx, cy, 2.5, 0, 2 * Math.PI);
        this.ctx.fillStyle = this.colors.marker;
        this.ctx.fill();
        this.ctx.restore();
    },

    /**
     * Draw the N marker just inside the frame edge, in the direction of north
     * @param {number} skyAngle - Sky rotation in radians, 0 = north up
     */
    drawNorthMarker(skyAngle) {
        const inset = 12;                 // pixels from the frame edge to the marker's center
        const ux = Math.sin(skyAngle);
        const uy = -Math.cos(skyAngle);
        const halfW = this.canvas.width / 2 - inset;
        const halfH = this.canvas.height / 2 - inset;
        const reach = Math.min(
            Math.abs(ux) > 1e-9 ? halfW / Math.abs(ux) : Infinity,
            Math.abs(uy) > 1e-9 ? halfH / Math.abs(uy) : Infinity
        );
        this.ctx.save();
        this.ctx.globalCompositeOperation = this.colors.markerBlend;
        this.ctx.fillStyle = this.colors.marker;
        this.ctx.font = `bold ${SettingsManager.scaledPx(13)}px sans-serif`;
        this.ctx.textAlign = 'center';
        this.ctx.textBaseline = 'middle';
        this.ctx.fillText('N', this.canvas.width / 2 + ux * reach, this.canvas.height / 2 + uy * reach);
        this.ctx.restore();
    },

    /**
     * Draw FOV border rectangle
     * @param {number} width - Canvas width
     * @param {number} height - Canvas height
     */
    drawFOVBorder(width, height) {
        this.ctx.strokeStyle = this.colors.frame;
        this.ctx.lineWidth = 2;
        this.ctx.strokeRect(0, 0, width, height);
    },

    /**
     * Draw target shape (ellipse or circle)
     * @param {number} centerX - Center X position
     * @param {number} centerY - Center Y position
     * @param {number} width - Target width in pixels
     * @param {number} height - Target height in pixels
     */
    drawTarget(centerX, centerY, width, height) {
        const radiusX = width / 2;
        const radiusY = height / 2;

        // Draw filled ellipse
        this.ctx.beginPath();
        this.ctx.ellipse(centerX, centerY, radiusX, radiusY, Math.PI / 4, 0, 2 * Math.PI);
        this.ctx.fillStyle = this.colors.targetFill;
        this.ctx.fill();

        // Layered outline: dark outer, dashed center (the gaps show the dark outer)
        // Dark outer
        this.ctx.beginPath();
        this.ctx.ellipse(centerX, centerY, radiusX, radiusY, Math.PI / 4, 0, 2 * Math.PI);
        this.ctx.strokeStyle = this.colors.outlineShadow;
        this.ctx.lineWidth = 5;
        this.ctx.setLineDash([]);
        this.ctx.stroke();

        // Dashed center
        this.ctx.beginPath();
        this.ctx.ellipse(centerX, centerY, radiusX, radiusY, Math.PI / 4, 0, 2 * Math.PI);
        this.ctx.strokeStyle = this.colors.targetOutline;
        this.ctx.lineWidth = 3;
        this.ctx.setLineDash([12, 8]);
        this.ctx.stroke();

        // Reset dash
        this.ctx.setLineDash([]);
    },

    /**
     * Draw draggable FOV box with crosshair for larger mode
     */
    drawDragBox() {
        if (!this.dragBox) return;
        const { x, y, width, height } = this.dragBox;
        const cx = x + width / 2;
        const cy = y + height / 2;
        const angle = (this.dragBoxAngle || 0) * Math.PI / 180;

        // Semi-transparent overlay outside the box: the canvas with the
        // rotated box punched out by the even-odd fill rule
        this.ctx.save();
        this.ctx.fillStyle = this.colors.widerShade;
        this.ctx.beginPath();
        this.ctx.rect(0, 0, this.canvas.width, this.canvas.height);
        this.ctx.save();
        this.ctx.translate(cx, cy);
        this.ctx.rotate(angle);
        this.ctx.rect(-width / 2, -height / 2, width, height);
        this.ctx.restore();
        this.ctx.fill('evenodd');
        this.ctx.restore();

        // FOV box border — rotated around center, in the markers' blend
        this.ctx.save();
        this.ctx.translate(cx, cy);
        this.ctx.rotate(angle);
        this.ctx.globalCompositeOperation = this.colors.markerBlend;
        this.ctx.strokeStyle = this.colors.marker;
        this.ctx.lineWidth = 2;
        this.ctx.setLineDash([6, 3]);
        this.ctx.strokeRect(-width / 2, -height / 2, width, height);
        this.ctx.setLineDash([]);
        this.ctx.restore();

        // Crosshair at center — in the markers' blend, rotated with box
        if (this.showCrosshair) {
            const armLen = 14;
            const gapLen = 4;
            this.ctx.save();
            this.ctx.translate(cx, cy);
            this.ctx.rotate(angle);
            this.ctx.globalCompositeOperation = this.colors.markerBlend;
            this.ctx.strokeStyle = this.colors.marker;
            this.ctx.lineWidth = 2;
            this.ctx.beginPath();
            this.ctx.moveTo(-armLen, 0);
            this.ctx.lineTo(-gapLen, 0);
            this.ctx.moveTo(gapLen, 0);
            this.ctx.lineTo(armLen, 0);
            this.ctx.moveTo(0, -armLen);
            this.ctx.lineTo(0, -gapLen);
            this.ctx.moveTo(0, gapLen);
            this.ctx.lineTo(0, armLen);
            this.ctx.stroke();

            // Center dot
            this.ctx.beginPath();
            this.ctx.arc(0, 0, 2.5, 0, 2 * Math.PI);
            this.ctx.fillStyle = this.colors.marker;
            this.ctx.fill();
            this.ctx.restore();
        }
    },

    /**
     * Initialize the drag box at the canvas center. The box is the sensor
     * frame, a third of the Wider image each way.
     */
    initDragBox() {
        const boxW = Math.round(this.canvas.width / 3);
        const boxH = Math.round(this.canvas.height / 3);
        const cx = this.canvas.width / 2;
        const cy = this.canvas.height / 2;
        this.dragBox = {
            x: Math.round(cx - boxW / 2),
            y: Math.round(cy - boxH / 2),
            width: boxW,
            height: boxH
        };
    },

    /**
     * Constrain drag box within canvas bounds
     */
    clampDragBox() {
        if (!this.dragBox) return;
        const halfW = this.dragBox.width / 2;
        const halfH = this.dragBox.height / 2;
        // Constrain center point within canvas bounds
        const cx = Math.max(0, Math.min(this.canvas.width, this.dragBox.x + halfW));
        const cy = Math.max(0, Math.min(this.canvas.height, this.dragBox.y + halfH));
        this.dragBox.x = cx - halfW;
        this.dragBox.y = cy - halfH;
    },

    /**
     * Draw draggable moon overlay. parameters are in pixels
     */
    drawMoon(centerX, centerY, radiusX, radiusY) {
        // Draw filled circle (moon is circular)
        const radius = Math.max(radiusX, radiusY); // Use larger dimension

        this.ctx.beginPath();
        this.ctx.arc(centerX, centerY, radius, 0, 2 * Math.PI);
        this.ctx.fillStyle = this.colors.moonFill;
        this.ctx.fill();

        // Dark outer
        this.ctx.beginPath();
        this.ctx.arc(centerX, centerY, radius, 0, 2 * Math.PI);
        this.ctx.strokeStyle = this.colors.outlineShadow;
        this.ctx.lineWidth = 5;
        this.ctx.setLineDash([]);
        this.ctx.stroke();

        // Ring
        this.ctx.beginPath();
        this.ctx.arc(centerX, centerY, radius, 0, 2 * Math.PI);
        this.ctx.strokeStyle = this.colors.moonRing;
        this.ctx.lineWidth = 3;
        this.ctx.setLineDash([]);
        this.ctx.stroke();

        // Dashed center
        this.ctx.beginPath();
        this.ctx.arc(centerX, centerY, radius, 0, 2 * Math.PI);
        this.ctx.strokeStyle = this.colors.moonDash;
        this.ctx.lineWidth = 3;
        this.ctx.setLineDash([12, 8]);
        this.ctx.stroke();

        // Reset dash
        this.ctx.setLineDash([]);
    }
};
