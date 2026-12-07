/**
 * todo-manager.js
 * Manages the To Do List of targets to image
 */

const ToDoManager = {
    toDoList: [],

    /**
     * Initialize - load To Do list from database
     */
    async init() {
        await this.loadToDoList();
    },

    /**
     * Load To Do list from database
     */
    async loadToDoList() {
        try {
            this.toDoList = await DBManager.getAll(APP_CONFIG.STORES.TODO_TARGETS);
        } catch (error) {
            console.error('Error loading To Do list:', error);
            this.toDoList = [];
        }
    },

    /**
     * Get To Do list target IDs only
     * @returns {Array} Array of target ID strings
     */
    getToDoTargetIds() {
        return this.toDoList.map(entry => entry.targetId);
    },

    /**
     * Get full target objects for To Do list
     * @returns {Array} Array of target objects
     */
    getToDoTargets() {
        // An entry saved under a target's former name lists the target (Issue #477)
        const names = new Set(this.getToDoTargetIds().map(id => DataManager.currentTargetName(id)));
        return DataManager.getTargets().filter(target => names.has(target.object));
    },

    /**
     * The To Do entry for a target, saved under this name or, for a target
     * renamed since, under its former one (Issue #477)
     * @param {string} targetId - Target identifier
     */
    toDoEntry(targetId) {
        const name = DataManager.currentTargetName(targetId);
        return this.toDoList.find(entry => DataManager.currentTargetName(entry.targetId) === name);
    },

    /**
     * Check if target is in To Do list
     * @param {string} targetId - Target identifier
     * @returns {boolean}
     */
    isInToDoList(targetId) {
        return this.toDoEntry(targetId) !== undefined;
    },

    /**
     * Add target to To Do list
     * @param {string} targetId - Target identifier
     */
    async addToToDoList(targetId) {
        if (this.isInToDoList(targetId)) {
            return;
        }

        // Generate date string (YYYYMMDD)
        const now = new Date();
        const addedDate = now.getUTCFullYear().toString() +
            (now.getUTCMonth() + 1).toString().padStart(2, '0') +
            now.getUTCDate().toString().padStart(2, '0');

        const entry = {
            targetId: targetId,
            addedDate: addedDate
        };

        await DBManager.put(APP_CONFIG.STORES.TODO_TARGETS, entry);
        this.toDoList.push(entry);

        // Dispatch event
        document.dispatchEvent(new CustomEvent('todo-list-updated'));
    },

    /**
     * Remove target from To Do list
     * @param {string} targetId - Target identifier
     */
    async removeFromToDoList(targetId) {
        const saved = this.toDoEntry(targetId)?.targetId;
        if (saved === undefined) {
            return;
        }

        await DBManager.delete(APP_CONFIG.STORES.TODO_TARGETS, saved);
        this.toDoList = this.toDoList.filter(entry => entry.targetId !== saved);

        // Dispatch event
        document.dispatchEvent(new CustomEvent('todo-list-updated'));
    }
};
