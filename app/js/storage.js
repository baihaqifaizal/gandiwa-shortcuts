const Storage = {
    /**
     * Load cached data from chrome.storage.local.
     * Only seed from bookmarks-data.json when local storage is still empty,
     * so user edits are never overwritten and new tabs do no disk writes.
     * @returns {Promise<Object>} The merged data object
     */
    async load() {
        try {
            const localItems = await new Promise((resolve) => chrome.storage.local.get(null, resolve));
            if (localItems && Array.isArray(localItems.categories) && localItems.categories.length > 0) {
                return localItems;
            }

            const response = await fetch(chrome.runtime.getURL('bookmarks-data.json'));
            if (response.ok) {
                const fileData = await response.json();
                if (localItems && localItems.settings && localItems.settings.wallpaper) {
                    fileData.settings = fileData.settings || {};
                    fileData.settings.wallpaper = localItems.settings.wallpaper;
                }
                await new Promise((resolve) => chrome.storage.local.set(fileData, resolve));
                return fileData;
            }
            return localItems || { settings: { viewMode: 'grid' }, categories: [] };
        } catch (err) {
            console.error('[Storage.load] Load error:', err);
            return new Promise((resolve) => chrome.storage.local.get(null, resolve));
        }
    },

    /**
     * Save data directly to chrome.storage.local
     * @param {Object} data The data to save
     * @returns {Promise<void>}
     */
    async save(data) {
        await new Promise((resolve) => {
            chrome.storage.local.set(data, () => {
                if (chrome.runtime.lastError) {
                    console.error('[Storage.save] ERROR Local Storage:', chrome.runtime.lastError);
                    alert('Warning: Could not save cache locally! ' + chrome.runtime.lastError.message);
                }
                resolve();
            });
        });
    },

    /**
     * Update a specific setting
     * @param {string} key The setting key
     * @param {any} value The new value
     */
    async updateSetting(key, value) {
        const data = await this.load();
        data.settings[key] = value;
        await this.save(data);
    },

    /**
     * Export current data as downloadable bookmarks-data.json file
     */
    async exportJSON() {
        const data = await this.load();
        const exportData = JSON.parse(JSON.stringify(data));
        if (exportData.settings) {
            delete exportData.settings.wallpaper;
        }
        const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'bookmarks-data.json';
        a.click();
        URL.revokeObjectURL(url);
    }
};

/**
 * Wallpaper is kept as a WebP blob in Cache Storage (not base64 in chrome.storage.local).
 */
const Wallpaper = {
    CACHE_NAME: 'gandiwa-wallpaper',
    CACHE_KEY: 'https://gandiwa.local/wallpaper.webp',
    _objectUrl: null,

    async _cache() {
        return caches.open(this.CACHE_NAME);
    },

    async get() {
        try {
            const cache = await this._cache();
            const res = await cache.match(this.CACHE_KEY);
            if (!res) return null;
            const blob = await res.blob();
            return blob && blob.size > 0 ? blob : null;
        } catch (err) {
            console.error('[Wallpaper.get] Error:', err);
            return null;
        }
    },

    async saveBlob(blob) {
        const cache = await this._cache();
        await cache.put(this.CACHE_KEY, new Response(blob, {
            headers: { 'Content-Type': blob.type || 'image/webp' }
        }));
    },

    async convert(source) {
        const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source;
        const bitmap = await createImageBitmap(blob);
        const maxSide = Math.min(2560, Math.max(1920, Math.round(
            Math.max(screen.width, screen.height) * Math.min(window.devicePixelRatio || 1, 2)
        )));
        const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
        if (bitmap.close) bitmap.close();
        let out = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.82));
        if (!out) out = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
        return out;
    },

    apply(blob) {
        this.revoke();
        this._objectUrl = URL.createObjectURL(blob);
        document.body.style.backgroundImage = `url("${this._objectUrl}")`;
        document.body.style.backgroundSize = 'cover';
        document.body.style.backgroundPosition = 'center';
    },

    revoke() {
        if (this._objectUrl) {
            URL.revokeObjectURL(this._objectUrl);
            this._objectUrl = null;
        }
    }
};
