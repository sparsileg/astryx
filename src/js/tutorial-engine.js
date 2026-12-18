/**
 * tutorial-engine.js
 * Drives tutorial playback for Astryx.
 * Handles step rendering, progress persistence, and user interactions.
 */

const TutorialEngine = {

    _currentTutorial: null,
    _currentStepIndex: 0,
    _overlayEl: null,
    _highlightEl: null,
    _panelEl: null,
    _removeWaitListener: null, // removes the listener a waitFor: click step added (Issue #338)
    _stepTimer: null,          // a delayed advance or scroll settle, cancelled by _teardown (Issue #448)
    _removeRepositionListeners: null, // the callout's scroll and resize listeners (Issue #448)
    _resumeTo: null,

    // -------------------------------------------------------------------------
    // Public API
    // -------------------------------------------------------------------------

    // The tutorial to resume after a reload it caused (Issue #415)
    RESUME_AFTER_RELOAD_KEY: 'resumeTutorialAfterReload',

    /**
     * Start a tutorial, or resume it from its saved progress
     * @param {string} tutorialId
     * @param {object} [options]
     * @param {boolean} [options.atSavedStep] - resume at the saved step itself,
     *   not the way-in step before it: after a reload the tutorial caused,
     *   when the saved step needs no view or dialog (Issue #415)
     */
    async start(tutorialId, { atSavedStep = false } = {}) {
        const tutorial = TUTORIAL_REGISTRY.tutorials[tutorialId];
        if (!tutorial) {
            console.error(`TutorialEngine: unknown tutorial "${tutorialId}"`);
            return;
        }

        // Always clean up any existing state before starting
        this._teardown();
        this._currentTutorial = null;
        this._currentStepIndex = 0;

        this._currentTutorial = tutorial;

        const progress = await this._loadProgress(tutorialId);
        const saved = TutorialManager.savedStepIndex(tutorial, progress);
        const { index, resumeTo } = (atSavedStep && this._stepReady(tutorial.steps[saved]))
            ? { index: saved, resumeTo: null }
            : this._resumePlan(tutorial, saved);
        this._currentStepIndex = index;
        this._resumeTo = resumeTo;

        this._showStep(this._currentStepIndex);
    },

    advance(delayed = false) {
        Log.debug('advance: _panelEl before teardown:', this._panelEl);
        this._teardown();
        this._currentStepIndex++;
        const tutorial = this._currentTutorial;
        if (this._currentStepIndex >= tutorial.steps.length) {
            this._complete();
            return;
        }
        const show = () => {
            this._takeResumeJump();
            this._saveProgress(tutorial.id, this._currentStepIndex);
            this._showStep(this._currentStepIndex);
        };
        if (delayed) {
            this._stepTimer = setTimeout(show, APP_CONFIG.TUTORIAL_ADVANCE_DELAY_MS);
        } else {
            show();
        }
    },

    /**
     * Before a reload the tutorial causes (a restore): save the step it's on,
     * which a click step's delayed advance may not have saved yet, and flag
     * the tutorial to resume there after the reload (Issue #415)
     */
    async saveForReload() {
        if (!this._currentTutorial) return;
        await this._saveProgress(this._currentTutorial.id, this._currentStepIndex);
        localStorage.setItem(this.RESUME_AFTER_RELOAD_KEY, this._currentTutorial.id);
    },

    skipStep() {
        this.advance();
    },

    async exit() {
        // Issue #327: exiting from the way-in step of a resume keeps the step it was resuming
        await this._saveProgress(this._currentTutorial.id, this._resumeTo ?? this._currentStepIndex);
        this._teardown();
        this._currentTutorial = null;
        this._currentStepIndex = 0;
        this._resumeTo = null;
        const inProgressTutorial = await TutorialManager.findInProgressTutorial();
        UIManager.updateTutorialMenuItems(inProgressTutorial);
    },

    // -------------------------------------------------------------------------
    // Resuming (Issue #327)
    // -------------------------------------------------------------------------

    /** A click that gets the user to a view or the system menu from anywhere in the app. */
    _isWayIn(step) {
        return step.waitFor === 'click' && (['#setup-menu-btn', '#help-menu-btn'].includes(step.target) || (step.target ?? '').startsWith('#sidebar-'));
    },

    /** The step's control is on screen, or it has none to need. */
    _stepReady(step) {
        return !step.target || this._findTarget(step.target) !== null;
    },

    /**
     * Where a resumed tutorial starts. The saved step may need a view or a
     * dialog the user isn't on, so it starts at the last way-in step before
     * it and returns to the saved step after that click (_takeResumeJump).
     * With no way-in step, a saved step whose control isn't showing restarts
     * the tutorial.
     */
    _resumePlan(tutorial, saved) {
        if (saved === 0) return { index: 0, resumeTo: null };
        const wayIn = tutorial.steps.slice(0, saved + 1).findLastIndex(step => this._isWayIn(step));
        if (wayIn === saved) return { index: saved, resumeTo: null };
        if (wayIn >= 0) return { index: wayIn, resumeTo: saved };
        return { index: this._stepReady(tutorial.steps[saved]) ? saved : 0, resumeTo: null };
    },

    /**
     * After the way-in step of a resume: back to the saved step if its control
     * is now showing, otherwise on through the steps that open its tab or dialog.
     */
    _takeResumeJump() {
        if (this._resumeTo === null) return;
        const to = this._resumeTo;
        this._resumeTo = null;
        if (this._stepReady(this._currentTutorial.steps[to])) this._currentStepIndex = to;
    },

    // -------------------------------------------------------------------------
    // Step rendering
    // -------------------------------------------------------------------------

    _showStep(index) {
        const step = this._currentTutorial.steps[index];
        const total = this._currentTutorial.steps.length;
        Log.debug(`TutorialEngine: step ${index + 1}/${total} — type=${step.type} id=${step.id}`);
        // Optional: bring the target into view first, e.g. a Settings group (Issue #365)
        step.before?.();
        if (step.type === 'modal') {
            this._showModal(step, index, total);
        } else if (step.type === 'callout') {
            this._showCallout(step, index, total);
        }
    },

    _showModal(step, index, total) {
        // Overlay — light so user can interact with app behind it
        const overlay = document.createElement('div');
        overlay.className = 'tutorial-overlay tutorial-overlay-light';
        document.body.appendChild(overlay);
        this._overlayEl = overlay;

        // Panel
        const panel = document.createElement('div');
        panel.className = 'tutorial-modal';
        panel.innerHTML = `
            <div class="tutorial-modal-header">
                <span class="tutorial-modal-title">${step.title}</span>
                <span class="tutorial-modal-progress">Step ${index + 1} of ${total}</span>
            </div>
            <div class="tutorial-modal-body">${step.body}</div>
            <div class="tutorial-modal-footer">
                <button class="tutorial-btn-exit">Exit Tutorial</button>
                <button class="tutorial-btn-next">Next</button>
            </div>
        `;

        panel.querySelector('.tutorial-btn-next').addEventListener('click', () => { Log.debug('Next clicked, step:', this._currentStepIndex); this.advance(); });
        panel.querySelector('.tutorial-btn-exit').addEventListener('click', () => this.exit());

        document.body.appendChild(panel);
        this._panelEl = panel;
        this._positionModal(panel, step.position);
    },

    _positionModal(panel, position) {
        if (!position) {
            // Default — centered
            panel.style.top = '50%';
            panel.style.left = '50%';
            panel.style.transform = 'translate(-50%, -50%)';
            return;
        }

        const margin = APP_CONFIG.TUTORIAL_PANEL_MARGIN_PX;
        const pw = panel.offsetWidth;
        const ph = Math.min(panel.offsetHeight, window.innerHeight - margin * 2);

        switch (position) {
        case 'top':
            panel.style.top = `${margin}px`;
            panel.style.left = '50%';
            panel.style.transform = 'translateX(-50%)';
            break;
        case 'bottom':
            panel.style.top = `${Math.max(margin, window.innerHeight - ph - margin)}px`;
            panel.style.left = '50%';
            panel.style.transform = 'translateX(-50%)';
            break;
        case 'left':
            panel.style.top = '50%';
            panel.style.left = `${margin}px`;
            panel.style.transform = 'translateY(-50%)';
            break;
        case 'right':
            panel.style.top = '50%';
            panel.style.left = `${window.innerWidth - pw - margin}px`;
            panel.style.transform = 'translateY(-50%)';
            break;
        case 'center':
        default:
            panel.style.top = '50%';
            panel.style.left = '50%';
            panel.style.transform = 'translate(-50%, -50%)';
            break;
        }
    },

    /**
     * First element matching the selector that is actually shown. A hidden
     * match (e.g. the static modal's Close button after the modal has closed)
     * counts as missing, so the step falls back to a centered callout with Next.
     */
    _findTarget(selector) {
        return [...document.querySelectorAll(selector)].find(el =>
            el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden') ?? null;
    },

    _showCallout(step, index, total) {
        const targetEl = step.target ? this._findTarget(step.target) : null;

        // Scroll target into view if explicitly requested, then wait for scroll to settle
        if (targetEl && step.scrollTo) {
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            this._stepTimer = setTimeout(() => this._renderCallout(step, index, total, targetEl),
                APP_CONFIG.TUTORIAL_SCROLL_SETTLE_MS);
            return;
        }
        this._renderCallout(step, index, total, targetEl);
    },

    _renderCallout(step, index, total, targetEl) {
        // Highlight border around target element — no overlay for callout steps
        if (step.highlight && targetEl) {
            const highlight = document.createElement('div');
            if (step.highlight === 'flash') {
                highlight.className = 'tutorial-highlight-flash';
                highlight.addEventListener('animationend', () => highlight.remove(), { once: true });
            } else {
                highlight.className = 'tutorial-highlight';
                this._highlightEl = highlight;
            }
            this._placeHighlight(highlight, targetEl);
            document.body.appendChild(highlight);
        }

        // Panel
        const panel = document.createElement('div');
        panel.className = 'tutorial-callout';

        const showNext = step.waitFor === 'next';
        panel.innerHTML = `
            <div class="tutorial-callout-header">
                <span class="tutorial-callout-title">${step.title}</span>
                <span class="tutorial-callout-progress">Step ${index + 1} of ${total}</span>
            </div>
            <div class="tutorial-callout-body">${step.body}</div>
            <div class="tutorial-callout-footer">
                <button class="tutorial-btn-exit">Exit Tutorial</button>
                ${showNext ? '<button class="tutorial-btn-next">Next</button>' : '<button class="tutorial-btn-skip">Skip</button>'}
            </div>
        `;

        panel.querySelector('.tutorial-btn-exit').addEventListener('click', () => this.exit());
        if (showNext) {
            panel.querySelector('.tutorial-btn-next').addEventListener('click', () => this.advance());
        } else {
            panel.querySelector('.tutorial-btn-skip').addEventListener('click', () => this.skipStep());
        }

        document.body.appendChild(panel);
        this._panelEl = panel;

        if (step.width) panel.style.width = step.width;

        // Position callout relative to target, and again when the view
        // scrolls (capture: a modal body's scroll too) or the window
        // resizes, so neither is left where the target was (Issue #448)
        this._positionCallout(panel, targetEl, step.position);
        if (targetEl) {
            const reposition = () => {
                if (this._highlightEl) this._placeHighlight(this._highlightEl, targetEl);
                if (this._panelEl) this._positionCallout(this._panelEl, targetEl, step.position);
            };
            document.addEventListener('scroll', reposition, true);
            window.addEventListener('resize', reposition);
            this._removeRepositionListeners = () => {
                document.removeEventListener('scroll', reposition, true);
                window.removeEventListener('resize', reposition);
            };
        }

        // waitFor: click — advance when user clicks the target element
        // If target doesn't exist, fall back to Next button
        if (step.waitFor === 'click' && step.target) {
            if (targetEl) {
                const selector = step.target;
                const isFileInput = (targetEl.tagName === 'INPUT' && targetEl.type === 'file') ||
                                     targetEl.tagName === 'SELECT';
                if (isFileInput) {
                    const handler = () => {
                        this._teardown();
                        this.advance(true);
                    };
                    targetEl.addEventListener('change', handler, { once: true });
                    this._removeWaitListener = () => targetEl.removeEventListener('change', handler);
                } else {
                    const handler = (e) => {
                        if (e.target.matches(selector) || e.target.closest(selector)) {
                            this._teardown();
                            this.advance(true);
                        }
                    };
                    document.addEventListener('click', handler, true);
                    this._removeWaitListener = () => document.removeEventListener('click', handler, true);
                }
                // The control can go another way, e.g. Esc or a click outside closes its dialog:
                // the step then moves on instead of waiting for a click that can't come (Issue #448)
                const removeClickListener = this._removeWaitListener;
                const observer = new MutationObserver(() => {
                    if (!this._findTarget(selector)) this.advance(true);
                });
                observer.observe(document.body, { childList: true, subtree: true, attributes: true,
                    attributeFilter: ['class', 'style', 'hidden'] });
                this._removeWaitListener = () => {
                    removeClickListener();
                    observer.disconnect();
                };
            } else {
                // Target not found or not shown — add Next button dynamically
                const footer = panel.querySelector('.tutorial-callout-footer');
                const nextBtn = document.createElement('button');
                nextBtn.className = 'tutorial-btn-next';
                nextBtn.textContent = 'Next';
                footer.appendChild(nextBtn);
                nextBtn.addEventListener('click', () => this.advance());
            }
        }
    },

    /** The highlight's border around the target, where the target is now. */
    _placeHighlight(highlight, targetEl) {
        const rect = targetEl.getBoundingClientRect();
        const pad = APP_CONFIG.TUTORIAL_HIGHLIGHT_PADDING_PX;
        highlight.style.top    = `${rect.top - pad}px`;
        highlight.style.left   = `${rect.left - pad}px`;
        highlight.style.width  = `${rect.width + pad * 2}px`;
        highlight.style.height = `${rect.height + pad * 2}px`;
    },

    _positionCallout(panel, targetEl, position) {
        if (!targetEl) {
            // No target — center on screen using pixel values
            const pw = panel.offsetWidth;
            const ph = panel.offsetHeight;
            panel.style.top  = `${(window.innerHeight - ph) / 2}px`;
            panel.style.left = `${(window.innerWidth - pw) / 2}px`;
            panel.style.transform = 'none';
            return;
        }

        const rect = targetEl.getBoundingClientRect();
        const gap  = APP_CONFIG.TUTORIAL_CALLOUT_GAP_PX;

        // Temporarily place off-screen to measure panel size
        panel.style.visibility = 'hidden';
        panel.style.top  = '0px';
        panel.style.left = '0px';
        const pw = panel.offsetWidth;
        const ph = panel.offsetHeight;
        panel.style.visibility = '';

        let top, left;

        switch (position) {
            case 'right':
                top  = rect.top + rect.height / 2 - ph / 2;
                left = rect.right + gap;
                break;
            case 'left':
                top  = rect.top + rect.height / 2 - ph / 2;
                left = rect.left - pw - gap;
                break;
            case 'bottom':
                top  = rect.bottom + gap;
                left = rect.left + rect.width / 2 - pw / 2;
                break;
            case 'top':
            default:
                top  = rect.top - ph - gap;
                left = rect.left + rect.width / 2 - pw / 2;
                break;
        }

        // Clamp to viewport
        const margin = APP_CONFIG.TUTORIAL_PANEL_MARGIN_PX;
        top  = Math.max(margin, Math.min(top,  window.innerHeight - ph - margin));
        left = Math.max(margin, Math.min(left, window.innerWidth  - pw - margin));

        panel.style.top  = `${top}px`;
        panel.style.left = `${left}px`;
    },

    _teardown() {
        // A pending step from before can't show after this (Issue #448)
        clearTimeout(this._stepTimer);
        this._stepTimer = null;
        if (this._removeRepositionListeners) {
            this._removeRepositionListeners();
            this._removeRepositionListeners = null;
        }
        if (this._overlayEl) {
            this._overlayEl.remove();
            this._overlayEl = null;
        }
        if (this._highlightEl) {
            this._highlightEl.remove();
            this._highlightEl = null;
        }
        if (this._panelEl) {
            this._panelEl.remove();
            this._panelEl = null;
        }
        if (this._removeWaitListener) {
            this._removeWaitListener();
            this._removeWaitListener = null;
        }
    },

    async _complete() {
        try {
            await TutorialManager.clearProgress();
        } catch (e) {
            console.error('TutorialEngine: failed to clear progress', e);
        }
        const nextId = this._currentTutorial.nextTutorial;
        const nextTutorial = nextId ? TUTORIAL_REGISTRY.tutorials[nextId] : null;
        this._teardown();
        this._showCompletionModal(this._currentTutorial.title, nextTutorial);
        this._currentTutorial = null;
        this._currentStepIndex = 0;
        const inProgressTutorial = await TutorialManager.findInProgressTutorial();
        UIManager.updateTutorialMenuItems(inProgressTutorial);
    },

    _showCompletionModal(tutorialTitle, nextTutorial) {
        const overlay = document.createElement('div');
        overlay.className = 'tutorial-overlay tutorial-overlay-light';
        document.body.appendChild(overlay);
        this._overlayEl = overlay;

        const panel = document.createElement('div');
        panel.className = 'tutorial-modal';
        panel.innerHTML = `
            <div class="tutorial-modal-header">
                <span class="tutorial-modal-title">Tutorial Complete</span>
            </div>
            <div class="tutorial-modal-body">
                <strong>${tutorialTitle}</strong> is complete. Well done!
                ${nextTutorial ? `<p class="tutorial-modal-next">Ready to continue? The next tutorial is <strong>${nextTutorial.title}</strong>.</p>` : ''}
            </div>
            <div class="tutorial-modal-footer">
                <button class="tutorial-btn-exit">Close</button>
                ${nextTutorial ? '<button class="tutorial-btn-next">Start Next Tutorial</button>' : ''}
            </div>
        `;

        panel.querySelector('.tutorial-btn-exit').addEventListener('click', () => {
            this._teardown();
        });

        if (nextTutorial) {
            panel.querySelector('.tutorial-btn-next').addEventListener('click', () => {
                this._teardown();
                this.start(nextTutorial.id);
            });
        }

        document.body.appendChild(panel);
        this._panelEl = panel;

        // Position centered
        panel.style.top = '50%';
        panel.style.left = '50%';
        panel.style.transform = 'translate(-50%, -50%)';
    },

    // -------------------------------------------------------------------------
    // Progress persistence
    // -------------------------------------------------------------------------

    async _saveProgress(tutorialId, currentStep) {
        try {
            await TutorialManager.saveProgress(tutorialId, currentStep);
        } catch (e) {
            console.error('TutorialEngine: failed to save progress', e);
        }
    },

    async _loadProgress(tutorialId) {
        try {
            return await TutorialManager.loadProgress(tutorialId);
        } catch (e) {
            return null;
        }
    },


    // -------------------------------------------------------------------------
    // Validation — call from console during tutorial authoring
    // -------------------------------------------------------------------------

    validate(tutorialId) {
        const tutorials = tutorialId
            ? { [tutorialId]: TUTORIAL_REGISTRY.tutorials[tutorialId] }
            : TUTORIAL_REGISTRY.tutorials;

        let issueCount = 0;

        Object.entries(tutorials).forEach(([id, tutorial]) => {
            if (!tutorial) {
                console.error(`[Tutorial] Unknown tutorial: "${id}"`);
                issueCount++;
                return;
            }

            console.group(`[Tutorial] Validating: "${id}"`);

            // Check required top-level fields
            ['id', 'title', 'steps'].forEach(field => {
                if (!tutorial[field]) {
                    console.error(`  Missing field: "${field}"`);
                    issueCount++;
                }
            });

            // Check nextTutorial reference
            if (tutorial.nextTutorial && !TUTORIAL_REGISTRY.tutorials[tutorial.nextTutorial]) {
                console.error(`  nextTutorial "${tutorial.nextTutorial}" not found in registry`);
                issueCount++;
            }

            // Check each step
            tutorial.steps.forEach((step, index) => {
                const prefix = `  Step ${index + 1} (${step.id || 'no-id'})`;

                // Required fields
                ['id', 'type', 'title', 'body', 'waitFor'].forEach(field => {
                    if (step[field] === undefined || step[field] === null || step[field] === '') {
                        console.error(`${prefix}: missing field "${field}"`);
                        issueCount++;
                    }
                });

                // Valid type
                if (!['modal', 'callout'].includes(step.type)) {
                    console.error(`${prefix}: unknown type "${step.type}"`);
                    issueCount++;
                }

                // Valid waitFor: the two the engine implements (Issue #448)
                if (!['next', 'click'].includes(step.waitFor)) {
                    console.error(`${prefix}: unknown waitFor "${step.waitFor}"`);
                    issueCount++;
                }

                // Callout-specific checks
                if (step.type === 'callout') {
                    if (!step.target) {
                        console.warn(`${prefix}: callout has no target — will center on screen`);
                    } else {
                        step.before?.();
                        // As the engine finds it: a hidden match is missing (Issue #448)
                        if (!this._findTarget(step.target)) {
                            console.warn(`${prefix}: target "${step.target}" not shown in the current DOM — may be in a modal`);
                        }
                    }
                    if (!step.position) {
                        console.warn(`${prefix}: no position specified — will default to top`);
                    }
                }

                // click waitFor requires a target
                if (step.waitFor === 'click' && !step.target) {
                    console.error(`${prefix}: waitFor="click" requires a target`);
                    issueCount++;
                }
            });

            console.groupEnd();
        });

        if (issueCount === 0) {
            console.log(`[Tutorial] Validation passed — no issues found`);
        } else {
            console.warn(`[Tutorial] Validation complete — ${issueCount} issue(s) found`);
        }
    }

};
