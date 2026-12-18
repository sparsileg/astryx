/**
 * tutorial-manager.js
 * Manages tutorial progress persistence.
 * Abstracts storage access so TutorialEngine has no direct DBManager dependency.
 */

const TutorialManager = {
    /**
     * Bookmark a tutorial's step: the step's index and its id, so an update
     * that adds or removes steps still finds it (Issue #447). There is one
     * bookmark, so saving one tutorial's step drops any other's (Issue #503).
     * @param {string} tutorialId
     * @param {number} currentStep
     */
    async saveProgress(tutorialId, currentStep) {
        await DBManager.put(APP_CONFIG.STORES.TUTORIAL_PROGRESS, {
            id: APP_CONFIG.TUTORIAL_BOOKMARK_ID,
            tutorialId,
            currentStep,
            stepId: TUTORIAL_REGISTRY.tutorials[tutorialId]?.steps[currentStep]?.id ?? null,
            updatedAt: Date.now()
        });
    },

    /** A finished tutorial leaves no bookmark (Issue #503) */
    async clearProgress() {
        await DBManager.delete(APP_CONFIG.STORES.TUTORIAL_PROGRESS, APP_CONFIG.TUTORIAL_BOOKMARK_ID);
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
        if (!progress) return 0;
        if (progress.stepId) return Math.max(0, tutorial.steps.findIndex(s => s.id === progress.stepId));
        const index = progress.currentStep;
        return Number.isInteger(index) && index >= 0 && index < tutorial.steps.length ? index : 0;
    },

    /** The bookmark, or undefined when there is none (Issue #503) */
    async loadBookmark() {
        return await DBManager.get(APP_CONFIG.STORES.TUTORIAL_PROGRESS, APP_CONFIG.TUTORIAL_BOOKMARK_ID);
    },

    /**
     * Load progress for a tutorial: the bookmark if it is this tutorial's,
     * else none, and the tutorial starts at step 1 (Issue #503)
     * @param {string} tutorialId
     * @returns {Object|null}
     */
    async loadProgress(tutorialId) {
        const bookmark = await this.loadBookmark();
        return bookmark?.tutorialId === tutorialId ? bookmark : null;
    },

    /**
     * Once per database: the progress records an older Astryx kept, one per
     * tutorial, become the bookmark (the most recent one in progress) and
     * are removed. A database without them reads one record per tutorial and
     * writes nothing (Issue #503).
     */
    async adoptPerTutorialProgress() {
        const store = APP_CONFIG.STORES.TUTORIAL_PROGRESS;
        const found = [];
        let latest = null;
        for (const [id, tutorial] of Object.entries(TUTORIAL_REGISTRY.tutorials)) {
            const record = await DBManager.get(store, id);
            if (!record) continue;
            found.push(id);
            if (this.savedStepIndex(tutorial, record) > 0 && (!latest || record.updatedAt > latest.updatedAt)) {
                latest = record;
            }
        }
        if (found.length === 0) return;
        if (latest && !await this.loadBookmark()) {
            await DBManager.put(store, {
                id: APP_CONFIG.TUTORIAL_BOOKMARK_ID,
                tutorialId: latest.id,
                currentStep: latest.currentStep,
                stepId: latest.stepId ?? null,
                updatedAt: latest.updatedAt
            });
        }
        for (const id of found) await DBManager.delete(store, id);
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
     * The bookmarked tutorial, if it has a step to resume at; else null
     */
    async findInProgressTutorial() {
        const bookmark = await this.loadBookmark();
        const tutorial = TUTORIAL_REGISTRY.tutorials[bookmark?.tutorialId];
        return tutorial && this.savedStepIndex(tutorial, bookmark) > 0 ? tutorial : null;
    }

};
