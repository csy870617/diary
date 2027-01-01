import { state, saveCategoriesToLocal } from './state.js';
import { saveEntries, loadEntries, setEntriesMergedHandler, mergeByModifiedAt } from './storage.js';
import { renderEntries, renderTrash, renderFolders, renderTabs, restoreCategory } from './ui.js';
import { syncSoon } from './drive.js';
import { getCleanBodyHtml, isUnchangedSinceOpen } from './editor.js';

// 같은 밀리초에 여러 번 호출돼도 충돌하지 않도록 임의 접미사를 붙인 ID 생성
// (drive.js의 동기화 충돌 사본 생성에서도 같은 규칙을 쓰도록 export)
export function genEntryId() {
    return Date.now().toString() + '_' + Math.random().toString(36).slice(2, 7);
}

// 다른 탭(창)이 그사이 저장한 글을 저장소가 합쳐 썼을 때, 이 탭의 목록에도 들인다.
// 들이지 않으면 이 탭의 다음 저장이 그 글들을 다시 빼고 써 버린다. (storage.js의 설명 참고)
setEntriesMergedHandler((storedList) => {
    const m = mergeByModifiedAt(state.entries, storedList);
    if (!m.changed) return;
    state.entries = m.list;
    renderEntries();
});

// 같은 알림이 반복해서 뜨지 않도록 한 번만 안내한다.
let quotaAlertShown = false;

// 글 목록은 IndexedDB에 저장한다(용량 한도가 훨씬 큼). storage.js가 저장·이전·대체를 담당.
function safeLocalSave() {
    saveEntries(state.entries).then(ok => {
        if (ok) { quotaAlertShown = false; return; }
        if (quotaAlertShown) return;
        quotaAlertShown = true;
        // 로그인(동기화)하지 않았으면 드라이브에도 없다. 예전에는 누구에게나 '드라이브에 저장되니 괜찮다'고 안내했다.
        const synced = localStorage.getItem('is_faith_logged_in') === 'true';
        alert("이 기기의 저장 공간이 가득 찼습니다.\n\n" +
              (synced
                ? "글은 구글 드라이브에 계속 저장되니 내용이 사라지지는 않습니다.\n"
                : "지금 쓴 내용이 이 기기에 저장되지 않았습니다. 창을 닫으면 사라질 수 있으니,\n위의 '동기화'로 구글 드라이브에 보관하거나 공간을 먼저 확보해 주세요.\n") +
              "사진이 많은 오래된 글을 정리하거나, 브라우저 저장 공간을 확보해 주세요.");
    }).catch(err => console.error("로컬 저장 실패:", err));
    return true;
}

export async function loadDataFromLocal() {
    try {
        state.entries = await loadEntries();
    } catch(e) {
        console.error("로컬 데이터 로드 실패:", e);
        state.entries = [];
    }
}

export async function saveEntry() {
    const titleEl = document.getElementById('edit-title');
    const bodyEl = document.getElementById('editor-body');
    const subtitleEl = document.getElementById('edit-subtitle');
    
    if(!titleEl || !bodyEl) return;
    
    const title = titleEl.value;
    // 책 모드에서 입혀진 임시 크기(data-book-*)가 원본을 덮어쓰지 않도록 정리 후 저장
    const body = getCleanBodyHtml(bodyEl);
    const subtitle = subtitleEl ? subtitleEl.value : '';
    const nowISO = new Date().toISOString(); 

    // 이미지·표·스티커만 있는 글도 저장되도록 텍스트 외 콘텐츠 존재 여부도 확인 (소제목만 있어도 저장)
    if(!(title || '').trim() && !(subtitle || '').trim() && !bodyEl.innerText.trim() && !bodyEl.querySelector('img, table')) return;

    if (!state.editingId) state.editingId = genEntryId();
    const index = state.entries.findIndex(e => e.id === state.editingId);

    // 핵심 수정: 현재 에디터에 적용된 폰트 정보를 metadata로 명확히 저장
    if(index === -1) {
        const newEntry = {
            id: state.editingId,
            title: title || '제목 없음',
            subtitle: subtitle,
            body: body,
            date: new Date().toLocaleDateString('ko-KR'),
            timestamp: nowISO,
            modifiedAt: nowISO,
            category: state.currentCategory,
            isDeleted: false,
            isPurged: false,
            fontFamily: state.currentFontFamily,
            fontSize: state.currentFontSize
        };
        state.entries.unshift(newEntry);
    } else {
        const old = state.entries[index];
        // 실제로 바뀐 것이 없으면 수정 시각을 건드리지 않는다.
        // 건드리면 (1) 올릴 내용이 달라져 쓸데없는 업로드가 생기고,
        // (2) 다른 기기와 병합할 때 이 기기가 부당하게 '더 최신'으로 이겨
        //     저쪽의 진짜 수정 내용을 밀어낼 수 있다.
        if (old.title === title && old.subtitle === subtitle && old.body === body
            && old.fontFamily === state.currentFontFamily && old.fontSize === state.currentFontSize) {
            return;
        }
        // 읽기만 하고 닫은 경우: 열면서 화면에만 붙은 것(링크 표시·기본 글꼴 등) 때문에 달라 보일 뿐이다
        if (isUnchangedSinceOpen(old, title, subtitle, body)) return;
        state.entries[index] = {
            ...old,
            title, subtitle, body,
            modifiedAt: nowISO,
            fontFamily: state.currentFontFamily,
            fontSize: state.currentFontSize
        };
    }
    
    safeLocalSave();
    // 글쓰기 화면이 열려 있는 동안에는 뒤의 목록을 다시 그리지 않는다 (보이지 않으며, 매 자동저장마다
    // 전체 목록을 재생성하면 타이핑이 끊김 → 목록은 닫을 때 closeAllModals에서 갱신됨)
    const writeModal = document.getElementById('write-modal');
    if (!writeModal || writeModal.classList.contains('hidden')) renderEntries();
}

export async function saveData() {
    safeLocalSave();
    syncSoon();
}

export async function updateEntryField(id, fields) {
    const entry = state.entries.find(e => e.id === id);
    if(entry) {
        Object.assign(entry, fields);
        entry.modifiedAt = new Date().toISOString();
        safeLocalSave();
        renderEntries();
        renderTrash();
        syncSoon();
    }
}

export async function moveToTrash(id) {
    if(confirm('휴지통으로 이동하시겠습니까?')) {
        const entry = state.entries.find(e => e.id === id);
        if(entry) {
            entry.isDeleted = true;
            entry.modifiedAt = new Date().toISOString();
            safeLocalSave();
            renderEntries();
            syncSoon();
        }
    }
}

export async function restoreEntry(id) {
    const entry = state.entries.find(e => e.id === id);
    if(entry) {
        entry.isDeleted = false;
        entry.modifiedAt = new Date().toISOString();
        // 주제도 휴지통에 있으면 함께 되살린다. 글만 되살리면 어느 목록에도 보이지 않아 사라진 것 같았다.
        const cat = state.allCategories.find(c => c.id === entry.category);
        if (cat && cat.isDeleted) restoreCategory(cat.id);
        safeLocalSave();
        renderTrash();
        renderEntries();
        syncSoon();
    }
}

// 영구 삭제: 동기화용 표식(isPurged)만 남기고 내용은 비운다.
// 예전에는 표식만 바꿔 '영구 삭제'한 글의 본문·사진이 기기와 드라이브 파일에 계속 남았다.
function purgeEntry(e, nowISO) {
    e.isPurged = true;
    e.modifiedAt = nowISO;
    e.title = '';
    e.subtitle = '';
    e.body = '';
}

export async function permanentDelete(id) {
    if(confirm('영구 삭제하시겠습니까? 되돌릴 수 없습니다.')) {
        const index = state.entries.findIndex(e => e.id === id);
        if(index !== -1) {
            purgeEntry(state.entries[index], new Date().toISOString());
            safeLocalSave();
            renderTrash();
            syncSoon();
        }
    }
}

export async function emptyTrash() {
    const trashEntries = state.entries.filter(e => e.isDeleted && !e.isPurged);
    const trashFolders = state.allFolders.filter(f => f.isDeleted);
    const trashCats = state.allCategories.filter(c => c.isDeleted);
    const total = trashEntries.length + trashFolders.length + trashCats.length;
    if (total === 0) return alert("휴지통이 이미 비어있습니다.");
    if (!confirm(`휴지통의 ${total}개 항목을 모두 영구 삭제하시겠습니까?`)) return;

    const now = new Date().toISOString();
    trashEntries.forEach(e => purgeEntry(e, now));

    const deletedFolderIds = new Set(trashFolders.map(f => f.id));
    if (deletedFolderIds.size > 0) {
        state.allFolders.forEach(f => { if (f.parentFolderId && deletedFolderIds.has(f.parentFolderId)) delete f.parentFolderId; });
        state.allCategories.forEach(c => { if (c.folderId && deletedFolderIds.has(c.folderId)) delete c.folderId; });
        state.allFolders = state.allFolders.filter(f => !f.isDeleted);
        state.folderOrder = state.folderOrder.filter(id => !deletedFolderIds.has(id));
        state.rootOrder = (state.rootOrder || []).filter(id => !deletedFolderIds.has(id));
        if (!state.purgedIds) state.purgedIds = {};
        deletedFolderIds.forEach(id => { state.purgedIds[id] = now; });
    }

    const deletedCatIds = new Set(trashCats.map(c => c.id));
    if (deletedCatIds.size > 0) {
        const remaining = state.allCategories.find(c => !c.isDeleted && !deletedCatIds.has(c.id));
        // 재분류도 '변경'이므로 수정시각을 갱신해야 다른 기기로 전파된다
        if (remaining) state.entries.forEach(e => { if (deletedCatIds.has(e.category)) { e.category = remaining.id; e.modifiedAt = now; } });
        state.allCategories = state.allCategories.filter(c => !c.isDeleted);
        state.categoryOrder = state.categoryOrder.filter(id => !deletedCatIds.has(id));
        state.rootOrder = (state.rootOrder || []).filter(id => !deletedCatIds.has(id));
        if (!state.purgedIds) state.purgedIds = {};
        deletedCatIds.forEach(id => { state.purgedIds[id] = now; });
    }

    if (deletedFolderIds.size > 0 || deletedCatIds.size > 0) {
        state.categoryUpdatedAt = now;
        saveCategoriesToLocal();
    }
    safeLocalSave();
    renderTrash(); renderFolders(); renderTabs(); renderEntries();
    syncSoon();
}

export async function checkOldTrash() {
    const now = new Date();
    const cutoff = (ts) => (now - new Date(ts)) / (1000 * 60 * 60 * 24) > 30;
    let entryChanged = false, metaChanged = false;

    state.entries.forEach(e => {
        if(e.isDeleted && !e.isPurged && cutoff(e.modifiedAt || e.timestamp)) {
            purgeEntry(e, now.toISOString()); entryChanged = true;
        }
    });

    const oldFolderIds = new Set();
    state.allFolders.forEach(f => { if (f.isDeleted && f.deletedAt && cutoff(f.deletedAt)) oldFolderIds.add(f.id); });
    if (oldFolderIds.size > 0) {
        state.allFolders.forEach(f => { if (f.parentFolderId && oldFolderIds.has(f.parentFolderId)) delete f.parentFolderId; });
        state.allCategories.forEach(c => { if (c.folderId && oldFolderIds.has(c.folderId)) delete c.folderId; });
        state.allFolders = state.allFolders.filter(f => !oldFolderIds.has(f.id));
        state.folderOrder = state.folderOrder.filter(id => !oldFolderIds.has(id));
        state.rootOrder = (state.rootOrder || []).filter(id => !oldFolderIds.has(id));
        if (!state.purgedIds) state.purgedIds = {};
        oldFolderIds.forEach(id => { state.purgedIds[id] = now.toISOString(); });
        metaChanged = true;
    }

    const oldCatIds = new Set();
    state.allCategories.forEach(c => { if (c.isDeleted && c.deletedAt && cutoff(c.deletedAt)) oldCatIds.add(c.id); });
    if (oldCatIds.size > 0) {
        const remaining = state.allCategories.find(c => !c.isDeleted && !oldCatIds.has(c.id));
        if (remaining) state.entries.forEach(e => { if (oldCatIds.has(e.category)) { e.category = remaining.id; e.modifiedAt = now.toISOString(); entryChanged = true; } });
        state.allCategories = state.allCategories.filter(c => !oldCatIds.has(c.id));
        state.categoryOrder = state.categoryOrder.filter(id => !oldCatIds.has(id));
        state.rootOrder = (state.rootOrder || []).filter(id => !oldCatIds.has(id));
        if (!state.purgedIds) state.purgedIds = {};
        oldCatIds.forEach(id => { state.purgedIds[id] = now.toISOString(); });
        metaChanged = true;
    }

    if (metaChanged) { state.categoryUpdatedAt = now.toISOString(); saveCategoriesToLocal(); }
    if (entryChanged) safeLocalSave();
    if (entryChanged || metaChanged) syncSoon();
}

export async function bulkUpdateEntryField(ids, fields) {
    const now = new Date().toISOString();
    let changed = false;
    ids.forEach(id => {
        const entry = state.entries.find(e => e.id === id);
        if (entry) {
            Object.assign(entry, fields);
            entry.modifiedAt = now;
            changed = true;
        }
    });
    if (changed) {
        safeLocalSave();
        renderEntries();
        renderTrash();
        syncSoon();
    }
}

export async function duplicateEntry(id) {
    const original = state.entries.find(e => e.id === id);
    if (!original) return;
    const nowISO = new Date().toISOString();
    const newEntry = {
        ...original, id: genEntryId(),
        title: original.title + " (복사본)",
        timestamp: nowISO, modifiedAt: nowISO, isDeleted: false, isPurged: false
    };
    state.entries.unshift(newEntry);
    safeLocalSave();
    renderEntries();
    syncSoon();
}