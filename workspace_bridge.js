// Companion for dictionary_workspace.html. The original v10.5 page remains available.
(() => {
    'use strict';
    const CHANNEL = 'dictionary-workspace-v1';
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
            reply('favorite-state', { word, saved: hasFavorite(word) });
            return result;
        };
    }

    window.addEventListener('message', event => {
        if (event.source !== window.parent || event.data?.channel !== CHANNEL) return;
        const message = event.data;
        try {
            if (message.type === 'query') {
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
        if (typeof MutationObserver === 'function') {
            const observer = new MutationObserver(sendUiState);
            const accountLabel = document.querySelector?.('.account-button-label');
            const readingSize = document.getElementById('readingSizeValue');
            if (accountLabel) observer.observe(accountLabel, { childList: true, characterData: true, subtree: true });
            if (readingSize) observer.observe(readingSize, { childList: true, characterData: true, subtree: true });
            if (document.documentElement) observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once: true });
    else ready();
})();
