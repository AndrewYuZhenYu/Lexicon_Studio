// Companion for the generated right-hand dictionary page.
(() => {
    'use strict';
    const CHANNEL = 'dictionary-workspace-v1';
    const favoriteShortcut = document.getElementById('quickFavorite');
    let quickVocabularyWord = '';
    let quickVocabularyButton = null;
    function currentWorkspaceWord() {
        return String((typeof activeQueryWord !== 'undefined' && activeQueryWord) ||
            (typeof currentResultWord !== 'undefined' && currentResultWord) ||
            document.getElementById('wordInput')?.value || '').trim();
    }
    function updateQuickVocabulary() {
        if (!quickVocabularyButton) return;
        const word = currentWorkspaceWord();
        if (word === quickVocabularyWord) return;
        quickVocabularyWord = word;
        quickVocabularyButton.setAttribute('aria-pressed', 'false');
        quickVocabularyButton.setAttribute('aria-label', word ? `将 ${word} 加入生词表` : '加入生词表');
        quickVocabularyButton.dataset.tooltip = '加入生词表';
        if (word) reply('get-vocabulary-state', { word });
    }
    if (favoriteShortcut?.before && document.createElement) {
        const style = document.createElement('style');
        style.textContent = `.quick-vocabulary { bottom: max(200px, calc(env(safe-area-inset-bottom) + 192px));
            border-color: rgba(111, 87, 180, .24); background: rgba(235, 230, 252, .88); color: #7057b2; }
            .quick-vocabulary[aria-pressed="true"] { border-color: rgba(76, 157, 109, .2); background: rgba(232, 249, 237, .92); color: #3b9069; }
            .quick-vocabulary .added-mark { display: none; }
            .quick-vocabulary[aria-pressed="true"] .add-mark { display: none; }
            .quick-vocabulary[aria-pressed="true"] .added-mark { display: initial; }
            [data-theme="dark"] .quick-vocabulary { border-color: rgba(167, 143, 232, .3); background: rgba(68, 55, 108, .84); color: #d5c6ff; }
            [data-theme="dark"] .quick-vocabulary[aria-pressed="true"] { border-color: rgba(116, 194, 145, .25); background: rgba(37, 83, 60, .82); color: #b8eccb; }`;
        document.head.appendChild(style);
        quickVocabularyButton = document.createElement('button');
        quickVocabularyButton.type = 'button';
        quickVocabularyButton.id = 'quickVocabulary';
        quickVocabularyButton.className = 'quick-search-jump quick-vocabulary';
        quickVocabularyButton.setAttribute('aria-label', '加入生词表');
        quickVocabularyButton.setAttribute('aria-pressed', 'false');
        quickVocabularyButton.setAttribute('aria-hidden', 'true');
        quickVocabularyButton.tabIndex = -1;
        quickVocabularyButton.dataset.tooltip = '加入生词表';
        quickVocabularyButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="add-mark" d="M12 5v14M5 12h14"/><path class="added-mark" d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
        favoriteShortcut.before(quickVocabularyButton);
        quickVocabularyButton.addEventListener('click', () => {
            if (typeof consumeQuickActionLongPress === 'function' && consumeQuickActionLongPress(quickVocabularyButton)) return;
            const word = currentWorkspaceWord();
            if (word) reply('toggle-vocabulary', { word });
            else if (typeof showStatus === 'function') showStatus('请先查询一个词条', 'error');
        });
    }
    function centerWorkspaceSearch() {
        const panel = document.querySelector?.('.search-surface');
        const input = document.getElementById('wordInput');
        const target = panel && panel.getBoundingClientRect().height <= window.innerHeight * .9 ? panel : input;
        target?.scrollIntoView?.({
            block: 'center',
            behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
        });
    }
    window.centerWorkspaceSearch = centerWorkspaceSearch;
    function centerWorkspaceResult() {
        const result = document.getElementById('result');
        if (result?.style.display !== 'block') return;
        result.scrollIntoView?.({
            block: 'start',
            behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
        });
    }
    window.centerWorkspaceResult = centerWorkspaceResult;
    const reply = (type, data = {}) => {
        if (window.parent !== window) window.parent.postMessage({ channel: CHANNEL, type, ...data }, '*');
    };
    // A lookup started inside the dictionary is independent of the selected word-list row.
    document.addEventListener?.('click', event => {
        if (event.target.closest?.('#searchBtn, #pasteSearchBtn, .history-item, .clickable-word')) reply('independent-query');
    }, true);
    document.addEventListener?.('keydown', event => {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.target.id === 'wordInput') reply('independent-query');
    }, true);
    function sendUiState() {
        reply('ui-state', {
            accountLabel: document.querySelector?.('.account-button-label')?.textContent?.trim() || '登录同步',
            readingSize: document.getElementById('readingSizeValue')?.textContent?.trim() || '110%',
            canDecrease: !document.getElementById('readingSizeDown')?.disabled,
            canIncrease: !document.getElementById('readingSizeUp')?.disabled,
            theme: document.documentElement?.dataset?.theme === 'dark' ? 'dark' : 'light'
        });
    }
    const originalToggleFavorite = window.toggleFavoriteWord || toggleFavoriteWord;
    if (typeof originalToggleFavorite === 'function') {
        window.toggleFavoriteWord = function (word) {
            const result = originalToggleFavorite(word);
            reply('favorite-state', { word, saved: hasFavorite(word),
                addedAt: typeof favoriteEntries === 'undefined' ? 0 : favoriteEntries[word]?.added_at || 0 });
            return result;
        };
    }

    window.addEventListener('message', event => {
        if (event.source !== window.parent || event.data?.channel !== CHANNEL) return;
        const message = event.data;
        try {
            if (message.type === 'vocabulary-state') {
                if (quickVocabularyButton && message.word === quickVocabularyWord) {
                    const added = !!message.added;
                    quickVocabularyButton.setAttribute('aria-pressed', String(added));
                    quickVocabularyButton.setAttribute('aria-label', `将 ${quickVocabularyWord} ${added ? '移出生词表' : '加入生词表'}`);
                    quickVocabularyButton.dataset.tooltip = added ? '移出生词表' : '加入生词表';
                }
            } else if (message.type === 'query') {
                const word = String(message.word || '').trim();
                if (!word || word.length > 200) throw new Error('词条为空或过长');
                document.getElementById('wordInput').value = word;
                manualSearch();
                reply('query-accepted', { word });
            } else if (message.type === 'focus-search') {
                centerWorkspaceSearch();
            } else if (message.type === 'focus-result') {
                centerWorkspaceResult();
            } else if (message.type === 'open-account') {
                document.getElementById('accountButton')?.click();
            } else if (message.type === 'open-vocab') {
                window.openVocabBook();
            } else if (message.type === 'adjust-reading-size') {
                window.adjustReadingSize(message.direction === -1 ? -1 : 1);
                sendUiState();
            } else if (message.type === 'toggle-theme') {
                window.toggleTheme();
                sendUiState();
            } else if (message.type === 'get-favorites') {
                if (message.all) {
                    reply('favorites-snapshot', { entries: Object.entries(typeof favoriteEntries === 'undefined' ? {} : favoriteEntries)
                        .map(([word, entry]) => [word, Number.isFinite(entry?.added_at) ? entry.added_at : 0]) });
                    return;
                }
                const words = Array.isArray(message.words) ? message.words.slice(0, 5000) : [];
                reply('favorites', { entries: words.filter(word => typeof word === 'string')
                    .map(word => [word, hasFavorite(word)]) });
            } else if (message.type === 'set-favorite') {
                const word = String(message.word || '').trim();
                if (!word || word.length > 200) throw new Error('词条为空或过长');
                const desired = !!message.desired;
                if (hasFavorite(word) !== desired) window.toggleFavoriteWord(word);
                else reply('favorite-state', { word, saved: desired });
            }
        } catch (error) { reply('error', { text: error.message || '右侧操作失败' }); }
    });

    const ready = () => {
        reply('ready');
        sendUiState();
        updateQuickVocabulary();
        document.getElementById('wordInput')?.addEventListener?.('input', updateQuickVocabulary);
        if (typeof MutationObserver === 'function') {
            const observer = new MutationObserver(sendUiState);
            const accountLabel = document.querySelector?.('.account-button-label');
            const readingSize = document.getElementById('readingSizeValue');
            if (accountLabel) observer.observe(accountLabel, { childList: true, characterData: true, subtree: true });
            if (readingSize) observer.observe(readingSize, { childList: true, characterData: true, subtree: true });
            if (document.documentElement) observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
            if (favoriteShortcut) new MutationObserver(updateQuickVocabulary).observe(favoriteShortcut, {
                attributes: true, attributeFilter: ['aria-label']
            });
        }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once: true });
    else ready();
})();
