/**
 * fov-calculations.js
 * Field of View calculations for telescope/sensor combinations
 */

const FOVCalculations = {

    /**
     * Calculate effective focal length with reducer/barlow
     * @param {number} focalLength - Base focal length in mm
     * @param {number} multiplier - Reducer/barlow multiplier (e.g., 0.63, 2.0)
     * @returns {number} Effective focal length in mm
     */
    getEffectiveFocalLength(focalLength, multiplier) {
        return focalLength * multiplier;
    },

    /**
     * Calculate sensor dimensions in mm
     * @param {number} resolutionX - Horizontal resolution in pixels
     * @param {number} resolutionY - Vertical resolution in pixels
     * @param {number} pixelSizeX - Horizontal pixel size in micrometers
     * @param {number} pixelSizeY - Vertical pixel size in micrometers
     * @returns {object} {width: mm, height: mm}
     */
    getSensorDimensions(resolutionX, resolutionY, pixelSizeX, pixelSizeY) {
        return {
            width: (resolutionX * pixelSizeX) / 1000, // Convert µm to mm
            height: (resolutionY * pixelSizeY) / 1000
        };
    },

    /**
     * Calculate field of view in degrees
     * @param {number} sensorSize - Sensor dimension in mm
     * @param {number} effectiveFocalLength - Effective focal length in mm
     * @returns {number} FOV in degrees
     */
    getFOVDegrees(sensorSize, effectiveFocalLength) {
        // FOV = 2 * arctan(sensor / (2 * focal_length))
        const fovRadians = 2 * Math.atan(sensorSize / (2 * effectiveFocalLength));
        return fovRadians * (180 / Math.PI);
    },

    /**
     * A sensor side's extent on the tangent plane the sky image is drawn on,
     * in arcminutes of plane (the plane's unit distance read as radians): the
     * true sensor / focal length, where the frame's angle is 2 atan of half
     * of it. The two agree for a long lens and differ by 4% of the edge at
     * 50 mm, 29% at 14 mm (Issue #433)
     * @param {number} sensorSize - Sensor dimension in mm
     * @param {number} effectiveFocalLength - Effective focal length in mm
     * @returns {number}
     */
    getTangentExtentArcmin(sensorSize, effectiveFocalLength) {
        return sensorSize / effectiveFocalLength * (180 / Math.PI) * 60;
    },

    /**
     * Calculate resolution in arcseconds per pixel
     * @param {number} pixelSize - Pixel size in micrometers
     * @param {number} effectiveFocalLength - Effective focal length in mm
     * @returns {number} Resolution in arcseconds per pixel
     */
    getResolution(pixelSize, effectiveFocalLength) {
        // Resolution = (pixel_size / focal_length) * 206265
        // 206265 is conversion factor from radians to arcseconds
        return (pixelSize / 1000 / effectiveFocalLength) * 206265;
    },

    // Plate scale ("/px) of a telescope and sensor from the equipment
    // lists, through the reducer or Barlow; null without the figures
    // (Issue #336). Log Analysis' equipment line, dither conversion and
    // guiding bands use it (Issue #410)
    plateScale(tel, sen) {
        if (!tel || !sen || !tel.focalLength || sen.pixelSizeX == null || sen.pixelSizeY == null) return null;
        const effectiveFocalLength = this.getEffectiveFocalLength(tel.focalLength, tel.multiplier ?? 1);
        return this.getResolution((sen.pixelSizeX + sen.pixelSizeY) / 2, effectiveFocalLength);
    },

    /**
     * How far a frame's corners are from its center, whatever its rotation (Issue #531)
     * @returns {number} Degrees
     */
    getCornerRadiusDegrees(telescope, sensor) {
        const { width, height } = this.getSensorDimensions(
            sensor.resolutionX, sensor.resolutionY, sensor.pixelSizeX, sensor.pixelSizeY);
        const focalLength = this.getEffectiveFocalLength(telescope.focalLength, telescope.multiplier ?? 1);
        return this.getFOVDegrees(Math.hypot(width, height), focalLength) / 2;
    },

    /**
     * Calculate Dawes limit in arcseconds
     * @param {number} aperture - Telescope aperture in mm
     * @returns {number} Dawes limit in arcseconds
     */
    getDawesLimit(aperture) {
        // Dawes limit = 116 / aperture_mm
        return 116 / aperture;
    },

    /**
     * Calculate complete FOV data for telescope/sensor combination
     * @param {object} telescope - {focalLength, aperture, multiplier}
     * @param {object} sensor - {resolutionX, resolutionY, pixelSizeX, pixelSizeY}
     * @returns {object} Complete FOV calculation results
     */
    calculateFOV(telescope, sensor) {
        const effectiveFocalLength = this.getEffectiveFocalLength(
            telescope.focalLength,
            telescope.multiplier
        );

        const sensorDimensions = this.getSensorDimensions(
            sensor.resolutionX,
            sensor.resolutionY,
            sensor.pixelSizeX,
            sensor.pixelSizeY
        );

        const fovWidth = this.getFOVDegrees(sensorDimensions.width, effectiveFocalLength);
        const fovHeight = this.getFOVDegrees(sensorDimensions.height, effectiveFocalLength);

        const fovWidthArcmin = fovWidth * 60;
        const fovHeightArcmin = fovHeight * 60;

        // Use average pixel size for resolution calculation
        const avgPixelSize = (sensor.pixelSizeX + sensor.pixelSizeY) / 2;
        const resolution = this.getResolution(avgPixelSize, effectiveFocalLength);

        const dawesLimit = this.getDawesLimit(telescope.aperture);

        return {
            effectiveFocalLength,
            sensorDimensions,
            fovWidth,
            fovHeight,
            fovWidthArcmin,
            fovHeightArcmin,
            tanWidthArcmin: this.getTangentExtentArcmin(sensorDimensions.width, effectiveFocalLength),
            tanHeightArcmin: this.getTangentExtentArcmin(sensorDimensions.height, effectiveFocalLength),
            resolution,
            dawesLimit,
            telescopeName: telescope.name,
            sensorName: sensor.name
        };
    },


    /**
     * Get full moon diameter in arcminutes (average)
     */
    getFullMoonDiameter() {
        return 31.0; // Average full moon diameter in arcminutes
    },

    /**
     * Where a target sits relative to a frame's center, in arcminutes.
     * sky: north up, east left (x right, y down), as the sky image is drawn
     * before the camera turns it. frame: the same point with the camera
     * turned by cameraAngleDeg, so the sky turns the other way (Issue #96).
     * Gnomonic, as the frame's sky image is projected (Issue #390)
     * @param {{raDeg: number, decDeg: number}} frameCenter
     * @param {{ra: number, dec: number}} target - RA in hours, Dec in degrees
     * @param {number} cameraAngleDeg
     * @returns {{skyX: number, skyY: number, frameX: number, frameY: number}}
     */
    getTargetFrameOffset(frameCenter, target, cameraAngleDeg) {
        // The frame's sky image is a gnomonic projection about its center, so
        // the target is placed by the same projection (Issue #390); one on
        // the far side of the sky is nowhere in the frame
        const rad = Math.PI / 180;
        const plane = FOVHips.skyToTan(frameCenter.raDeg * rad, frameCenter.decDeg * rad, target.ra * 15 * rad, target.dec * rad);
        if (!plane) return { skyX: Infinity, skyY: Infinity, frameX: Infinity, frameY: Infinity };
        // Arcminutes, east left and north up as the canvas draws them
        const skyX = -plane.xi / rad * 60;
        const skyY = -plane.eta / rad * 60;
        const skyAngle = -cameraAngleDeg * Math.PI / 180;
        return {
            skyX,
            skyY,
            frameX: skyX * Math.cos(skyAngle) - skyY * Math.sin(skyAngle),
            frameY: skyX * Math.sin(skyAngle) + skyY * Math.cos(skyAngle)
        };
    },

    /**
     * Which way an object's major axis runs in a frame, from its position
     * angle: a short step along the angle, placed by the same projection
     * as the object, so the axis follows the sky image wherever the object
     * sits in it (Issue #467)
     * @param {{raDeg: number, decDeg: number}} frameCenter
     * @param {{ra: number, dec: number}} target - RA in hours, Dec in degrees
     * @param {number} positionAngleDeg - north through east
     * @param {number} cameraAngleDeg
     * @returns {{sky: number, frame: number}} radians from canvas x toward
     *     canvas y, before (sky) and after (frame) the camera turns the sky
     */
    getAxisAngles(frameCenter, target, positionAngleDeg, cameraAngleDeg) {
        const from = this.getTargetFrameOffset(frameCenter, target, cameraAngleDeg);
        const to = this.getTargetFrameOffset(frameCenter, offsetByPositionAngle(target.ra, target.dec,
            APP_CONFIG.FOV_AXIS_STEP_ARCMIN / 60, positionAngleDeg), cameraAngleDeg);
        return {
            sky: Math.atan2(to.skyY - from.skyY, to.skyX - from.skyX),
            frame: Math.atan2(to.frameY - from.frameY, to.frameX - from.frameX)
        };
    },

    /**
     * A camera rotation in the one range the Viewfinder shows, (−180°, 180°],
     * whether set by typing, ↺/↻ or read for the caption (Issue #433)
     * @param {number} deg
     * @returns {number}
     */
    normalizeRotation(deg) {
        const angle = ((deg % 360) + 360) % 360;
        return angle > 180 ? angle - 360 : angle;
    },

    /**
     * Whether a frame offset (from getTargetFrameOffset, on the tangent
     * plane) falls inside the frame (Issue #433: the frame's plane extent)
     */
    isInFrame(offset, fovData) {
        return Math.abs(offset.frameX) <= fovData.tanWidthArcmin / 2
            && Math.abs(offset.frameY) <= fovData.tanHeightArcmin / 2;
    },

    /**
     * How an asteroid's path crosses a frame (Issue #531)
     * @param {{raDeg: number, decDeg: number}} frameCenter
     * @param {{ra: number, dec: number}[]} track - its places in time order
     * @param {number} cameraAngleDeg
     * @param {Object} fovData - from calculateFOV
     * @returns {{inFrame: string, outsideArcmin: number}} inFrame 'all',
     *     'part' or 'none' of the track; how far outside the frame's edge
     *     it is at its closest, 0 when it's ever inside
     */
    getFramePassage(frameCenter, track, cameraAngleDeg, fovData) {
        const outside = track.map(place => {
            const { frameX, frameY } = this.getTargetFrameOffset(frameCenter, place, cameraAngleDeg);
            return Math.hypot(Math.max(0, Math.abs(frameX) - fovData.tanWidthArcmin / 2),
                Math.max(0, Math.abs(frameY) - fovData.tanHeightArcmin / 2));
        });
        const inside = outside.filter(distance => distance === 0).length;
        return {
            inFrame: inside === track.length ? 'all' : inside > 0 ? 'part' : 'none',
            outsideArcmin: Math.min(...outside)
        };
    },

    /**
     * Whether a frame offset is within margin (a fraction of the frame's
     * half-width or half-height) of an edge, or out of the frame (Issue #469)
     */
    isNearEdge(offset, fovData, margin) {
        return Math.abs(offset.frameX) >= fovData.tanWidthArcmin / 2 * (1 - margin)
            || Math.abs(offset.frameY) >= fovData.tanHeightArcmin / 2 * (1 - margin);
    },

    /**
     * The frame scaled so its long side spans longSideArcmin of the tangent
     * plane, its shape kept: the 15° field, whatever the equipment. Only the
     * plane extents change; the rest still describes the equipment (Issue #469)
     */
    scaleToLongSide(fovData, longSideArcmin) {
        const k = longSideArcmin / Math.max(fovData.tanWidthArcmin, fovData.tanHeightArcmin);
        return { ...fovData, tanWidthArcmin: fovData.tanWidthArcmin * k, tanHeightArcmin: fovData.tanHeightArcmin * k };
    }
};
