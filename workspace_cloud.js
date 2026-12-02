import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
    collection, doc, getDocFromServer, getDocsFromServer, onSnapshot, runTransaction } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

const firebaseConfig = {
    apiKey: 'AIzaSyCwnIOgEkgavgJ8QYuZB2gzoRwtqEzK2TU',
    authDomain: 'lexicon-studio.firebaseapp.com',
    projectId: 'lexicon-studio',
    storageBucket: 'lexicon-studio.firebasestorage.app',
    messagingSenderId: '540845354358',
    appId: '1:540845354358:web:472e4f0479a70f4c5f1e57'
};

const core = window.WorkspaceSyncCore;
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
let db;
try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
catch { db = getFirestore(app); }
const status = document.getElementById('cloudStatus');
const CLAIMED_KEY = 'dictionary_workspace_guest_claimed_v1';
let activeUid = '';
let ready = false;
let generation = 0;
let stops = [];
let remote = { lists: new Map(), buckets: new Map() };
let queued = Promise.resolve();
let timer = 0;
let retryTimer = 0;
let retryAttempt = 0;
let uploading = false;
let connectionToken = -1;

function setStatus(message, state = '', detail = message) {
    status.textContent = message;
    status.dataset.state = state;
    status.title = detail;
}
const paths = uid => ({
    lists: collection(db, 'users', uid, 'wordlists'),
    buckets: collection(db, 'users', uid, 'wordlistChunks')
});
const queryId = word => btoa(String.fromCharCode(...new TextEncoder().encode(word.toLowerCase().trim())))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
window.lexiconWorkspaceCloud = {
    async getQuery(word) {
        const uid = activeUid;
        if (!uid || auth.currentUser?.uid !== uid) return { status: 'guest' };
        try {
            const snapshot = await getDocFromServer(doc(collection(db, 'users', uid, 'queries'), queryId(word)));
            if (auth.currentUser?.uid !== uid) return { status: 'error', message: '账号已切换' };
            if (!snapshot.exists() || snapshot.data().deleted) return { status: 'missing', source: 'server' };
            return { status: 'found', record: snapshot.data().record, source: 'server' };
        } catch (error) {
            return { status: 'error', message: error.message, code: error.code || 'unknown' };
        }
    }
};
const clean = value => JSON.parse(JSON.stringify(value));
const current = token => token === generation && auth.currentUser?.uid === activeUid;

async function workspace() {
    if (window.WordlistWorkspace) return window.WordlistWorkspace;
    return new Promise(resolve => window.addEventListener('wordlist:ready', () => resolve(window.WordlistWorkspace), { once: true }));
}

async function fetchRemote(uid) {
    const path = paths(uid);
    const [lists, buckets] = await Promise.all([getDocsFromServer(path.lists), getDocsFromServer(path.buckets)]);
    return core.fromDocuments(lists.docs, buckets.docs);
}

async function uploadDifferences(uid, target, token) {
    const path = paths(uid);
    const jobs = [];
    for (const [id, value] of target.lists) {
        if (!core.same(remote.lists.get(id), value)) jobs.push({ ref: path.lists, id, value, merge: core.mergeList, kind: 'lists' });
    }
    for (const [id, value] of target.buckets) {
        if (!core.same(remote.buckets.get(id), value)) jobs.push({ ref: path.buckets, id, value, merge: core.mergeBucket, kind: 'buckets' });
    }
    const groups = [];
    for (let start = 0; start < jobs.length; start += 20) groups.push(jobs.slice(start, start + 20));
    let index = 0;
    let completed = 0;
    const workers = Array.from({ length: Math.min(4, groups.length) }, async () => {
        while (index < groups.length && current(token)) {
            const group = groups[index++];
            const merged = await runTransaction(db, async transaction => {
                const references = group.map(job => doc(job.ref, job.id));
                // Firestore transactions require every read to finish before the first write.
                const previous = await Promise.all(references.map(reference => transaction.get(reference)));
                const values = group.map((job, offset) => {
                    const old = previous[offset];
                    const value = clean(job.merge(old.exists() ? old.data() : null, job.value));
                    if (job.kind === 'buckets' && new TextEncoder().encode(JSON.stringify(value)).length > core.MAX_DOCUMENT_BYTES)
                        throw new Error('合并后的词表分片超过安全大小，请缩短过长的备注');
                    if (!old.exists() || !core.same(old.data(), value)) transaction.set(references[offset], value);
                    return value;
                });
                return values;
            });
            if (!current(token)) return;
            group.forEach((job, offset) => remote[job.kind].set(job.id, merged[offset]));
            completed += group.length;
            if (jobs.length > 20) setStatus(`词表同步中 · ${completed}/${jobs.length}`);
        }
    });
    await Promise.all(workers);
    return jobs.length;
}

async function reconcile(token) {
    if (!ready || !current(token) || uploading) return;
    uploading = true;
    try {
        setStatus('词表同步中…');
        const api = await workspace();
        const before = api.getSnapshot();
        const local = core.pack(before);
        const merged = core.mergePacked(local, remote);
        const snapshot = core.unpack(merged, before.selected);
        if (!core.sameSnapshot(before, snapshot)) await api.applySnapshot(snapshot);
        if (!current(token)) return;
        await uploadDifferences(activeUid, merged, token);
        if (!current(token)) return;
        const after = api.getSnapshot();
        const finalSnapshot = core.unpack(core.mergePacked(core.pack(after), remote), after.selected);
        if (!core.sameSnapshot(after, finalSnapshot)) await api.applySnapshot(finalSnapshot);
        setStatus(`词表已同步 · ${finalSnapshot.lists.length} 份`, 'synced');
    } catch (error) {
        ready = false;
        connectionError(error, token);
    } finally { uploading = false; }
}

function schedule(token, delay = 350) {
    clearTimeout(timer);
    if (!ready || !current(token)) return;
    timer = setTimeout(() => { queued = queued.catch(() => {}).then(() => reconcile(token)); }, delay);
}

function watch(uid, token) {
    const path = paths(uid);
    const observe = (ref, kind) => onSnapshot(ref, snapshot => {
        if (!current(token) || snapshot.metadata?.fromCache) return;
        remote[kind] = new Map(snapshot.docs.map(item => [item.id, item.data()]));
        schedule(token, 80);
    }, error => setStatus(`云端订阅失败：${error.message}`, 'error'));
    stops = [observe(path.lists, 'lists'), observe(path.buckets, 'buckets')];
}

async function connect(user, token) {
    const api = await workspace();
    if (!current(token)) return;
    setStatus('正在读取云端词表…');
    const claimed = localStorage.getItem(CLAIMED_KEY);
    const mayClaimGuest = !claimed || claimed === user.uid;
    const guest = mayClaimGuest ? await api.readArchive('workspace') : core.empty();
    if (!current(token)) return;
    await api.activateArchive(`user:${user.uid}`, mayClaimGuest ? guest : undefined);
    if (!current(token)) return;
    if (mayClaimGuest && Array.isArray(guest.lists) && guest.lists.length) {
        const merged = core.unpack(core.mergePacked(core.pack(api.getSnapshot()), core.pack(guest)), api.getSnapshot().selected);
        await api.applySnapshot(merged);
    }
    remote = await fetchRemote(user.uid);
    if (!current(token)) return;
    ready = true;
    await reconcile(token);
    if (!ready || !current(token)) return;
    watch(user.uid, token);
    clearTimeout(retryTimer);
    retryAttempt = 0;
    if (mayClaimGuest) {
        localStorage.setItem(CLAIMED_KEY, user.uid);
        await api.writeArchive('workspace', core.empty());
    }
}

async function connectOnce(user, token) {
    if (!user || connectionToken === token) return;
    connectionToken = token;
    try { await connect(user, token); }
    finally { if (connectionToken === token) connectionToken = -1; }
}

function connectionError(error, token) {
    if (!current(token)) return;
    const code = error?.code || 'unknown';
    if (['unavailable', 'deadline-exceeded', 'aborted'].includes(code)) {
        const delay = Math.min(60000, 5000 * 2 ** Math.min(retryAttempt++, 4));
        setStatus(`云端暂不可达 · 本机词表已保留 · ${delay / 1000} 秒后重试`, 'error', `${code}: ${error.message}`);
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => {
            retryTimer = 0;
            if (current(token) && !ready && document.visibilityState === 'visible') void connectOnce(auth.currentUser, token).catch(next => connectionError(next, token));
        }, delay);
    } else {
        setStatus(`词表同步失败（${code}）`, 'error', error?.message || String(error));
    }
}

function resumeConnection(user, token) {
    clearTimeout(retryTimer);
    retryTimer = 0;
    return connectOnce(user, token).catch(error => connectionError(error, token));
}

onAuthStateChanged(auth, async user => {
    const token = ++generation;
    clearTimeout(timer);
    clearTimeout(retryTimer);
    retryTimer = 0;
    retryAttempt = 0;
    stops.forEach(stop => stop());
    stops = [];
    ready = false;
    activeUid = user?.uid || '';
    const api = await workspace();
    if (token !== generation) return;
    if (!user) {
        await api.activateArchive('workspace');
        setStatus('未登录 · 词表仅保存在本机');
        return;
    }
    await resumeConnection(user, token);
});

window.addEventListener('wordlist:changed', () => schedule(generation));
window.addEventListener('online', () => {
    if (!activeUid) return;
    if (!ready) void resumeConnection(auth.currentUser, generation);
    else schedule(generation, 100);
});
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !activeUid) return;
    if (ready) schedule(generation, 100);
    else void resumeConnection(auth.currentUser, generation);
});
