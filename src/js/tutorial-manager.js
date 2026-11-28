/**
 * tutorial-manager.js
 * Manages tutorial progress persistence.
 * Abstracts storage access so TutorialEngine has no direct DBManager dependency.
 */

const TutorialManager = {
    /**
     * Save progress for a tutorial: the step's index and its id, so an
     * update that adds or removes steps still finds it (Issue #447)
     * @param {string} tutorialId
     * @param {number} currentStep
     * @param {boolean} completed
     */
    async saveProgress(tutorialId, currentStep, completed) {
        await DBManager.put(APP_CONFIG.STORES.TUTORIAL_PROGRESS, {
            id: tutorialId,
            currentStep,
            stepId: TUTORIAL_REGISTRY.tutorials[tutorialId]?.steps[currentStep]?.id ?? null,
            completed,
            updatedAt: Date.now()
        });
    },

    /**
     * The index of the step a tutorial's progress was saved at, in the
     * tutorial as it is now: found by the step's id, so steps added or
     * removed before it don't move it. A step that's gone, or an old record
     * (no stepId) whose index is past the end, starts from step 1 (Issue #447)
     * @param {Object} tutorial
     * @param {Object|null} progress
     * @returns {number}
     */
    savedStepIndex(tutorial, progress) {
        if (!progress || progress.completed) return 0;
        if (progress.stepId) return Math.max(0, tutorial.steps.findIndex(s => s.id === progress.stepId));
        const index = progress.currentStep;
        return Number.isInteger(index) && index >= 0 && index < tutorial.steps.length ? index : 0;
    },

    /**
     * Load progress for a tutorial
     * @param {string} tutorialId
     * @returns {Object|null}
     */
    async loadProgress(tutorialId) {
        return await DBManager.get(APP_CONFIG.STORES.TUTORIAL_PROGRESS, tutorialId);
    },

    /**
     * The tutorials in the order they're meant to be taken: the nextTutorial
     * chain from Getting Started, then any not on it, so a broken link can't
     * hide one (Issue #448)
     */
    tutorialsInOrder() {
        const tutorials = TUTORIAL_REGISTRY.tutorials;
        const ordered = [];
        for (let id = 'getting-started'; tutorials[id] && !ordered.includes(tutorials[id]); id = tutorials[id].nextTutorial) {
            ordered.push(tutorials[id]);
        }
        return [...ordered, ...Object.values(tutorials).filter(t => !ordered.includes(t))];
    },

    /**
     * Find the most recently updated in-progress tutorial across all registered tutorials.
     * Returns the tutorial object or null if none are in progress.
     */
    async findInProgressTutorial() {
        const ids = Object.keys(TUTORIAL_REGISTRY.tutorials);
        let best = null;

        for (const id of ids) {
            const progress = await this.loadProgress(id);
            if (this.savedStepIndex(TUTORIAL_REGISTRY.tutorials[id], progress) > 0) {
                if (!best || progress.updatedAt > best.progress.updatedAt) {
                    best = { tutorial: TUTORIAL_REGISTRY.tutorials[id], progress };
                }
            }
        }

        return best ? best.tutorial : null;
    }

};
