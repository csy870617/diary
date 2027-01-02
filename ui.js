import { state, saveCategoriesToLocal, getCategorySort, migrateRootOrder } from './state.js';
import { updateEntryField, bulkUpdateEntryField, emptyTrash, saveEntry, restoreEntry, permanentDelete } from './data.js';
import { openEditor, toggleViewMode, applyFontStyle, turnPage, formatDoc, changeGlobalFontSize, insertSticker, insertImage, sanitizeEntryHtml } from './editor.js';
import { syncSoon } from './drive.js';
import { saveEntries } from './storage.js'; 

const getEl = (id) => document.getElementById(id);

function stripHtml(html) {
    if (!html) return '';
    // DOMParser는 비활성 문서를 사용하므로 img src 등으로 인한 네트워크 요청이 발생하지 않음
    return new DOMParser().parseFromString(html, 'text/html').body.textContent || '';
}

// 목록에 보일 본문 앞부분과 첫 사진. 사진이 든 글은 본문이 길어 목록을 그릴 때마다 다시 훑으면 느리므로,
// 본문이 바뀌었을 때만 새로 만든다.
const previewCache = new Map(); // 글 id → { body, text, image }
function entryPreview(entry) {
    const body = typeof entry.body === 'string' ? entry.body : '';
    const cached = previewCache.get(entry.id);
    if (cached && cached.body === body) return cached;
    const img = body.match(/<img\b[^>]*?\bsrc\s*=\s*["']((?:data:image\/(?:png|jpe?g|webp|gif);base64,|https:\/\/)[^"']+)["']/i);
    // 사진(수백 KB의 글자)을 먼저 걷어 낸 뒤 앞부분만 글자로 바꾼다. 칸이 끝나는 곳은 띄어 쓴다.
    const head = body.replace(/<img\b[^>]*>/gi, ' ').replace(/<br\b[^>]*>|<\/(?:div|p|h[1-6]|li|td|blockquote)>/gi, ' ').slice(0, 1500);
    const text = stripHtml(head.replace(/<[^>]*$/, '')).replace(/\s+/g, ' ').trim().slice(0, 140);
    const made = { body, text, image: img ? img[1].replace(/&amp;/g, '&') : '' };
    previewCache.set(entry.id, made);
    return made;
}

// 버튼이 아닌 요소도 키보드(Tab → Enter·스페이스)와 화면 낭독기로 누를 수 있게 한다
function makeKeyTappable(el) {
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.addEventListener('keydown', (e) => {
        if (e.target !== el || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        el.click();
    });
}

// 사용자 입력 텍스트를 innerHTML 템플릿에 넣기 전 이스케이프 (저장형 HTML 주입 방지)
function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function applyCategorySort() {
    const sort = getCategorySort(state.currentCategory);
    state.currentSortBy = sort.sortBy;
    state.currentSortOrder = sort.sortOrder;
    const select = getEl('sort-criteria');
    if (select) select.value = sort.sortBy;
    const icon = getEl('sort-icon');
    if (icon) icon.className = sort.sortOrder === 'desc' ? 'ph ph-sort-descending' : 'ph ph-sort-ascending';
}

/**
 * 글이 검색어에 맞는가 — 제목·소제목·본문에서 찾는다.
 * 대소문자는 가리지 않고, 띄어 쓴 여러 낱말은 모두 들어 있어야 한다 ('감사 기도' → 둘 다 있는 글).
 */
// 검색할 때마다 모든 글의 HTML을 다시 읽으면, 글이 많을 때(사진 든 글 수백 개) 휴대폰에서 한 글자 칠 때마다
// 1초 가까이 멈췄다. 본문이 그대로면 전에 뽑아 둔 글자를 다시 쓴다. 사진(<img>)은 글자가 없으니 읽기 전에 뺀다.
const searchTextCache = new Map();   // 글 id → { body, text }
function bodySearchText(entry) {
    const body = entry.body || '';
    const hit = searchTextCache.get(entry.id);
    if (hit && hit.body === body) return hit.text;
    const text = stripHtml(body.replace(/<img\b[^>]*>/gi, ' ')).toLowerCase();
    searchTextCache.set(entry.id, { body, text });
    return text;
}

function matchesSearch(entry, keyword) {
    const terms = (keyword || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return true;
    const head = ((entry.title || '') + '\n' + (entry.subtitle || '')).toLowerCase();
    const body = bodySearchText(entry);
    return terms.every(t => head.includes(t) || body.includes(t));
}

// 글이 가리키는 주제가 아예 없으면(다른 기기에서 영구 삭제한 주제에 이 기기가 그사이 쓴 글, 로그인 전에 기본 주제에 쓴 글이
// 동기화로 그 주제가 빠진 경우 등) 어느 탭에도 안 보이고 검색·휴지통에도 없어 사라진 것처럼 됐다.
// 그런 글은 첫 주제에 보여 준다. 글 자체는 바꾸지 않으므로 주제가 돌아오면 원래 자리에 다시 보인다.
// (휴지통에 있는 주제의 글은 '없는 주제'가 아니다 — 주제를 복구하면 함께 돌아오도록 그대로 둔다)
function entryTopicId(entry, catIds) {
    if (catIds.has(entry.category)) return entry.category;
    const first = state.categoryOrder.map(id => state.allCategories.find(c => c.id === id)).find(c => c && !c.isDeleted)
        || state.allCategories.find(c => !c.isDeleted);
    return first ? first.id : entry.category;
}
function categoryIdSet() { return new Set(state.allCategories.map(c => c && c.id)); }
export function isInTopic(entry, topicId, catIds = categoryIdSet()) { return entryTopicId(entry, catIds) === topicId; }

export function renderEntries(keyword) {
    // 호출부가 키워드를 넘기지 않아도 현재 검색어를 유지해,
    // 선택 모드 전환 등 재렌더링 시 검색 결과가 풀리는 문제를 방지
    if (keyword === undefined) keyword = getEl('search-input')?.value || '';
    // 글을 쓰거나 지우거나 옮기면 목록만 다시 그려지므로, 위치 표시줄의 '글 N개'도 여기서 맞춘다
    const locCount = document.querySelector('#location-bar .loc-count');
    if (locCount) locCount.textContent = `글 ${topicEntryCount(state.currentCategory)}개`;
    const entryList = getEl('entry-list');
    if(!entryList) return;
    entryList.innerHTML = '';
    
    if(state.isLoading) {
        entryList.innerHTML = `<div style="text-align:center; margin-top:100px; color:var(--gray-400); font-family:'Pretendard';">로딩 중...</div>`;
        return;
    }

    const catIds = categoryIdSet();
    const filtered = state.entries.filter(entry => 
        !entry.isPurged && 
        !entry.isDeleted && 
        isInTopic(entry, state.currentCategory, catIds) && 
        matchesSearch(entry, keyword)
    );
    
    filtered.sort((a, b) => { 
        if (state.currentSortBy === 'title') { 
            const valA = (a.title || '').toLowerCase();
            const valB = (b.title || '').toLowerCase();
            if (valA < valB) return state.currentSortOrder === 'asc' ? -1 : 1;
            if (valA > valB) return state.currentSortOrder === 'asc' ? 1 : -1;
            return 0;
        } else {
            const timeA = new Date(state.currentSortBy === 'modified' ? (a.modifiedAt || a.timestamp) : a.timestamp).getTime() || 0;
            const timeB = new Date(state.currentSortBy === 'modified' ? (b.modifiedAt || b.timestamp) : b.timestamp).getTime() || 0;
            return state.currentSortOrder === 'asc' ? timeA - timeB : timeB - timeA;
        }
    });

    if (filtered.length === 0) { entryList.innerHTML = `<div style="text-align:center; margin-top:100px; color:var(--gray-400); font-family:'Pretendard';">기록이 없습니다.</div>`; return; }
    
    filtered.forEach(entry => {
        const div = document.createElement('article');
        div.className = 'entry-card';
        makeKeyTappable(div);
        if (state.isSelectMode && state.selectedEntries.includes(entry.id)) {
            div.classList.add('selected');
        }
        const dateStr = state.currentSortBy === 'modified'
            ? `수정: ${new Date(entry.modifiedAt || entry.timestamp).toLocaleDateString()}`
            : entry.date;

        const checkboxHtml = state.isSelectMode
            ? `<div class="entry-checkbox ${state.selectedEntries.includes(entry.id) ? 'checked' : ''}"><i class="ph ph-check"></i></div>`
            : '';
        const preview = entryPreview(entry);
        div.innerHTML = `${checkboxHtml}<div class="entry-card-content"><h3 class="card-title">${escapeHtml(entry.title)}</h3>${entry.subtitle ? `<p class="card-subtitle">${escapeHtml(entry.subtitle)}</p>` : ''}${preview.text ? `<p class="card-excerpt">${escapeHtml(preview.text)}</p>` : ''}<div class="card-meta"><span>${escapeHtml(dateStr)}</span></div></div>`;
        if (preview.image) {
            const thumb = document.createElement('img');
            thumb.className = 'card-thumb';
            thumb.alt = '';
            thumb.loading = 'lazy';
            thumb.decoding = 'async';
            thumb.draggable = false;
            thumb.onerror = () => thumb.remove();   // 못 불러온 사진은 빈칸 대신 글만 보인다
            thumb.src = preview.image;
            div.appendChild(thumb);
        }

        if (state.isSelectMode) {
            div.onclick = () => toggleEntrySelection(entry.id);
        } else {
            div.onclick = () => {
                openEditor(true, entry);
                // 편집 화면 → 읽기 화면으로 바꾸면서 toggleViewMode가 동기화를 한 번 부른다.
                // (예전에는 여기서 한 번 더 불러, 글을 열 때마다 클라우드 파일을 두 번 받고 두 번 올렸다)
                toggleViewMode('readOnly');
            };
        }

        if (!state.isSelectMode) {
            attachContextMenu(div, entry.id);
        }
        entryList.appendChild(div);
    });
}

/**
 * 지금 보고 있는 자리를 위에 보여 준다 — 폴더 › 하위폴더 › 주제.
 * 예전에는 주제 안에 들어와도 그 주제가 어느 폴더에 있는지 알 수 없었다.
 * 폴더 이름을 누르면 그 폴더가 열리고, 맨 끝 ⋯ 로 이름 변경·이동·삭제를 할 수 있다.
 */
export function renderLocationBar() {
    const bar = getEl('location-bar');
    if (!bar) return;
    bar.innerHTML = '';
    const cat = state.allCategories.find(c => c.id === state.currentCategory && !c.isDeleted);
    if (!cat) { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');

    folderPath(cat.folderId).forEach(f => {
        const seg = document.createElement('button');
        seg.className = 'loc-seg loc-folder';
        seg.dataset.folderId = f.id;
        seg.innerHTML = `<i class="ph ph-folder-simple"></i><span>${escapeHtml(f.name)}</span>`;
        seg.onclick = (e) => { e.stopPropagation(); onFolderTap(f.id, seg); };
        attachFolderContextMenu(seg, f.id);
        bar.appendChild(seg);
        const sep = document.createElement('span');
        sep.className = 'loc-sep';
        sep.textContent = '\u203A';
        bar.appendChild(sep);
    });

    const cur = document.createElement('span');
    cur.className = 'loc-seg loc-topic';
    cur.innerHTML = `<i class="ph ph-tag"></i><span>${escapeHtml(cat.name)}</span>`
        + `<em class="loc-count">글 ${topicEntryCount(cat.id)}개</em>`;
    bar.appendChild(cur);

    const more = document.createElement('button');
    more.className = 'loc-more';
    more.title = '이름 변경 · 이동 · 삭제';
    more.setAttribute('aria-label', '이 주제 메뉴');
    more.innerHTML = '<i class="ph ph-dots-three-outline"></i>';
    more.onclick = (e) => {
        e.stopPropagation();
        const r = more.getBoundingClientRect();
        showCatContextMenu(r.left, r.bottom + 4, cat.id);
    };
    bar.appendChild(more);
}

export function renderTabs() { renderFolders(); }

export function renderTrash() {
    const trashList = getEl('trash-list');
    if (!trashList) return;
    trashList.innerHTML = `<div style="padding:10px 0; text-align:center; font-size:12px; color:var(--gray-400); font-family:'Pretendard'; margin-bottom:10px;">휴지통에 보관된 항목은 30일 후 자동 삭제됩니다.</div>`;

    const deletedFolders = state.allFolders.filter(f => f.isDeleted);
    const deletedCats = state.allCategories.filter(c => c.isDeleted);
    const deletedEntries = state.entries.filter(e => e.isDeleted && !e.isPurged);

    if (deletedFolders.length === 0 && deletedCats.length === 0 && deletedEntries.length === 0) {
        trashList.innerHTML += `<div style="text-align:center; margin-top:50px; color:var(--gray-400); font-family:'Pretendard';">비어있음</div>`;
        return;
    }

    const makeButtons = (onRestore, onDelete) => {
        const group = document.createElement('div');
        group.className = 'trash-btn-group';
        const r = document.createElement('button'); r.className = 'btn-restore'; r.innerText = '복구';
        r.onclick = (e) => { e.stopPropagation(); onRestore(); };
        const d = document.createElement('button'); d.className = 'btn-perm-delete'; d.innerText = '삭제';
        d.onclick = (e) => { e.stopPropagation(); onDelete(); };
        group.appendChild(r); group.appendChild(d);
        return group;
    };

    const addSection = (title, items, buildItem) => {
        if (items.length === 0) return;
        const header = document.createElement('h4');
        header.className = 'trash-section-title';
        header.textContent = title;
        trashList.appendChild(header);
        items.forEach(it => trashList.appendChild(buildItem(it)));
    };

    addSection('폴더', deletedFolders, (folder) => {
        const div = document.createElement('div'); div.className = 'trash-item';
        const dateStr = folder.deletedAt ? new Date(folder.deletedAt).toLocaleDateString() : '';
        div.innerHTML = `<div class="trash-info"><h4><i class="ph ph-folder-simple"></i> ${escapeHtml(folder.name)}</h4>${dateStr ? `<p>${dateStr} 삭제</p>` : ''}</div>`;
        div.appendChild(makeButtons(() => restoreFolder(folder.id), () => permanentDeleteFolder(folder.id)));
        return div;
    });

    addSection('주제', deletedCats, (cat) => {
        const div = document.createElement('div'); div.className = 'trash-item';
        const dateStr = cat.deletedAt ? new Date(cat.deletedAt).toLocaleDateString() : '';
        div.innerHTML = `<div class="trash-info"><h4><i class="ph ph-tag"></i> ${escapeHtml(cat.name)}</h4>${dateStr ? `<p>${dateStr} 삭제</p>` : ''}</div>`;
        div.appendChild(makeButtons(() => restoreCategory(cat.id), () => permanentDeleteCategory(cat.id)));
        return div;
    });

    addSection('글', deletedEntries, (entry) => {
        const div = document.createElement('div'); div.className = 'trash-item';
        div.innerHTML = `<div class="trash-info"><h4>${escapeHtml(entry.title)}</h4><p>${escapeHtml(entry.date)}</p></div>`;
        div.appendChild(makeButtons(() => restoreEntry(entry.id), () => permanentDelete(entry.id)));
        return div;
    });
}

// 떠 있는 팝업/확장 패널을 모두 닫는다 (화면 전환·바깥 터치 시 호출)
export function hideTransientPopups() {
    ['context-menu', 'category-context-menu', 'folder-context-menu', 'add-menu-popup', 'color-palette-popup', 'sticker-palette', 'table-modal'].forEach(id => {
        getEl(id)?.classList.add('hidden');
    });
    getEl('font-size-dropdown')?.classList.remove('show');
    getEl('tts-settings')?.classList.add('hidden');
    closeFolderPopup();
}

export function closeAllModals(goBack = true) {
    hideTransientPopups();
    const ids = ['write-modal', 'trash-modal', 'login-modal', 'move-modal'];
    ids.forEach(id => {
        const el = getEl(id);
        if(el) el.classList.add('hidden');
    });

    toggleViewMode('default'); 
    
    if(goBack && history.state && history.state.modal === 'open') {
        if (state.isSelectMode) state.keepSelectOnPop = true;   // '이동'을 취소했다고 골라 둔 글까지 풀리지 않게
        history.back();
    }
    renderEntries();
}

export function openModal(modal) {
    if(!modal) return;
    if (!history.state || history.state.modal !== 'open') {
        history.pushState({ modal: 'open' }, null, '');
    }
    modal.classList.remove('hidden');
}

export function openTrashModal() { 
    renderTrash(); 
    openModal(getEl('trash-modal')); 
}

// 길게 누르기 공통 처리: 스크롤(touchmove)/취소 시 타이머 해제, 발동 직후 클릭은 무시
function attachLongPress(element, onLongPress) {
    let longPressFired = false;
    element.addEventListener('touchstart', (e) => {
        longPressFired = false;
        state.longPressTimer = setTimeout(() => {
            longPressFired = true;
            const touch = e.touches[0];
            if (touch) onLongPress(touch.clientX, touch.clientY);
        }, 600);
    }, { passive: true });
    const cancelTimer = () => clearTimeout(state.longPressTimer);
    element.addEventListener('touchmove', cancelTimer, { passive: true });
    element.addEventListener('touchcancel', cancelTimer, { passive: true });
    element.ontouchend = () => {
        cancelTimer();
        // 길게 누르기가 발동했다면 뒤따르는 합성 click만 무시하고, click이 안 와도 곧 플래그 해제
        // (해제하지 않으면 이후 정상 탭이 한 번 먹힐 수 있음)
        if (longPressFired) {
            // 화면 전체의 '바깥을 누르면 메뉴 닫기'(script.js, 캡처 단계라 이 요소보다 먼저 받는다)에도
            // 이 탭은 무시하라고 알린다. 안 그러면 방금 띄운 메뉴가 손을 떼자마자 닫혔다.
            state.ignoreClickUntil = Date.now() + 400;
            setTimeout(() => { longPressFired = false; }, 400);
        }
    };
    element.addEventListener('click', (e) => {
        if (longPressFired) {
            longPressFired = false;
            e.preventDefault();
            e.stopImmediatePropagation();
        }
    }, true);
}

function attachContextMenu(element, entryId) {
    element.oncontextmenu = (e) => { e.preventDefault(); showContextMenu(e.clientX, e.clientY, entryId); };
    attachLongPress(element, (x, y) => showContextMenu(x, y, entryId));
}

function showContextMenu(x, y, id) {
    const contextMenu = getEl('context-menu');
    if(!contextMenu) return;
    getEl('category-context-menu')?.classList.add('hidden');
    getEl('folder-context-menu')?.classList.add('hidden');
    getEl('add-menu-popup')?.classList.add('hidden');
    state.contextTargetId = id;
    placeFloatingMenu(contextMenu, { x, y });
}

function attachCatContextMenu(element, catId) {
    element.oncontextmenu = (e) => { e.preventDefault(); showCatContextMenu(e.clientX, e.clientY, catId); };
    attachLongPress(element, (x, y) => showCatContextMenu(x, y, catId));
}

function showCatContextMenu(x, y, id) {
    const catContextMenu = getEl('category-context-menu');
    if(!catContextMenu) return;
    getEl('context-menu')?.classList.add('hidden');
    getEl('folder-context-menu')?.classList.add('hidden');
    getEl('add-menu-popup')?.classList.add('hidden');
    state.contextCatId = id;
    placeFloatingMenu(catContextMenu, { x, y });
}

let popupFolderId = null;
let popupHistory = [];
let popupAnchor = null;

function topicInFolderTree(topicId, folderId) {
    const topic = state.allCategories.find(c => c.id === topicId);
    if (!topic || !topic.folderId) return false;
    let cur = topic.folderId;
    while (cur) {
        if (cur === folderId) return true;
        const f = state.allFolders.find(fo => fo.id === cur);
        if (!f) return false;
        cur = f.parentFolderId;
    }
    return false;
}

function folderHasContent(folderId) {
    return state.allFolders.some(f => f.parentFolderId === folderId && !f.isDeleted)
        || state.allCategories.some(c => c.folderId === folderId && !c.isDeleted);
}

export function renderFolders() {
    const row = getEl('folder-row');
    if (!row) return;
    row.innerHTML = '';
    state.currentFolder = null;

    migrateRootOrder();

    const liveFolders = state.allFolders.filter(f => !f.isDeleted && !f.parentFolderId);
    const liveTopics = state.allCategories.filter(c => !c.isDeleted && !c.folderId);
    const currentExistsAtRoot = liveTopics.find(c => c.id === state.currentCategory);
    if (!currentExistsAtRoot) {
        const anyLive = state.allCategories.find(c => !c.isDeleted);
        if (anyLive && !state.allCategories.find(c => c.id === state.currentCategory && !c.isDeleted)) {
            state.currentCategory = anyLive.id;
            applyCategorySort();
        }
    }

    const itemMap = new Map();
    liveFolders.forEach(f => itemMap.set(f.id, { type: 'folder', obj: f }));
    liveTopics.forEach(c => itemMap.set(c.id, { type: 'topic', obj: c }));

    const sortedIds = [];
    (state.rootOrder || []).forEach(id => { if (itemMap.has(id)) { sortedIds.push(id); itemMap.delete(id); } });
    itemMap.forEach((_, id) => sortedIds.push(id));

    row.classList.remove('hidden');

    sortedIds.forEach(id => {
        const folder = state.allFolders.find(f => f.id === id);
        if (folder) { row.appendChild(buildFolderNavItem(folder)); return; }
        const cat = state.allCategories.find(c => c.id === id);
        if (cat) row.appendChild(buildTopicNavItem(cat));
    });

    const addBtn = document.createElement('button');
    addBtn.className = 'nav-item nav-add-btn';
    addBtn.title = '새 항목 추가';
    addBtn.innerHTML = '<i class="ph ph-plus"></i>';
    addBtn.onclick = (e) => { e.stopPropagation(); showAddMenu(addBtn); };
    row.appendChild(addBtn);

    initFolderRowSortable(row); // 폴더/주제 칩 드래그 순서 변경 (렌더마다 재부착)

    renderLocationBar();
    if (popupFolderId) renderFolderPopupContent();
}

// 루트 폴더/주제 칩의 드래그 순서 변경. 렌더마다 destroy 후 재생성해 항상 동작하도록 보장
function initFolderRowSortable(row) {
    if (typeof Sortable === 'undefined' || !row) return;
    if (row._sortable) { try { row._sortable.destroy(); } catch (e) {} }
    row._sortable = new Sortable(row, {
        animation: 150, delay: 200, delayOnTouchOnly: true, touchStartThreshold: 5,
        filter: '.nav-add-btn',
        preventOnFilter: false,
        onStart: () => { chipDragging = true; closeFolderPopup(); },   // 끌기 시작하면 펼친 화면을 접는다
        onEnd: async () => {
            chipDragging = false;
            const newOrder = [];
            row.querySelectorAll('[data-item-id]').forEach(el => {
                if (el.dataset.itemId) newOrder.push(el.dataset.itemId);
            });
            if (newOrder.length === 0) { renderFolders(); return; }
            state.rootOrder = newOrder;
            state.categoryUpdatedAt = new Date().toISOString();
            saveCategoriesToLocal();
            renderFolders();     // 접힌 뒤 칩의 '열림' 표시를 정리한다
            syncSoon();
        }
    });
}

function buildFolderNavItem(folder) {
    const btn = document.createElement('button');
    btn.className = 'nav-item folder-nav';
    btn.dataset.itemId = folder.id;
    btn.dataset.itemType = 'folder';
    btn.dataset.folderId = folder.id;
    if (topicInFolderTree(state.currentCategory, folder.id)) btn.classList.add('has-active');
    if (popupFolderId === folder.id || (popupHistory.length > 0 && popupHistory[0] === folder.id)) btn.classList.add('popup-open');
    const hasChildren = folderHasContent(folder.id);
    const caret = hasChildren ? ' <i class="ph ph-caret-down nav-caret"></i>' : '';
    btn.innerHTML = `<i class="ph ph-folder-simple"></i> <span>${escapeHtml(folder.name)}</span>${caret}`;
    btn.onclick = (e) => {
        e.stopPropagation();
        onFolderTap(folder.id, btn);
    };
    attachFolderContextMenu(btn, folder.id);
    return btn;
}

/**
 * 폴더(칩·위치 표시줄)를 눌렀을 때.
 * 처음 누르면 닫힌 채로 그 폴더를 고르고(맨 위 주제의 글을 보여 준다), 이미 고른 폴더를 한 번 더 누르면 펼친다.
 * 펼쳐 있을 때 누르면 접는다. 안에 주제가 하나도 없는 폴더는 고를 것이 없으니 바로 펼친다.
 */
function onFolderTap(folderId, anchor) {
    if (popupFolderId && (popupFolderId === folderId || popupHistory[0] === folderId)) {
        closeFolderPopup();
        return;
    }
    if (!topicInFolderTree(state.currentCategory, folderId)) {
        const first = firstTopicInFolder(folderId);
        if (first) {
            closeFolderPopup();
            state.currentCategory = first;
            applyCategorySort();
            if (state.isSelectMode) exitSelectMode();
            renderFolders();
            renderEntries();
            return;
        }
    }
    showFolderPopup(folderId, anchor);
}

function buildTopicNavItem(cat) {
    const btn = document.createElement('button');
    btn.className = `nav-item topic-nav${state.currentCategory === cat.id ? ' active' : ''}`;
    btn.dataset.itemId = cat.id;
    btn.dataset.itemType = 'topic';
    btn.dataset.catId = cat.id;
    btn.innerHTML = `<i class="ph ph-tag"></i> <span>${escapeHtml(cat.name)}</span>`;
    btn.onclick = (e) => {
        e.stopPropagation();
        closeFolderPopup();
        state.currentCategory = cat.id;
        applyCategorySort();
        if (state.isSelectMode) exitSelectMode();
        renderFolders();
        renderEntries();
    };
    attachCatContextMenu(btn, cat.id);
    return btn;
}

/**
 * 이 폴더 안에서 맨 위에 있는 주제를 찾는다.
 * 바로 아래에 주제가 없으면 하위 폴더 안까지 차례로 들어가 찾는다.
 * (폴더를 눌렀는데 아무 글도 안 보이면 헛걸음이 되므로)
 */
function firstTopicInFolder(folderId, seen) {
    const guard = seen || new Set();
    if (guard.has(folderId)) return null;      // 데이터가 꼬여 고리가 생겨도 멈춘다
    guard.add(folderId);
    const topics = topicsUnder(folderId);
    if (topics.length > 0) return topics[0].id;
    for (const sub of foldersUnder(folderId)) {
        const found = firstTopicInFolder(sub.id, guard);
        if (found) return found;
    }
    return null;
}

/* 펼친 폴더 화면은 다른 행동이 시작되면 접는다.
   모바일에서 목록을 쓸어 내리거나 칩 줄을 옆으로 밀 때 덮은 채로 남아 있으면
   화면을 가리고, 칩에 붙여 둔 자리도 어긋난다. */
let popupDismissWired = false;
let popupOpenedAt = 0;
// 칩을 끌고 있는 동안에는 칩 줄을 다시 그리지 않는다. 다시 그리면 끌고 있던
// 요소가 통째로 교체되어 끌기가 중간에 끊긴다.
let chipDragging = false;

function wirePopupDismiss() {
    if (popupDismissWired) return;
    popupDismissWired = true;

    const dismiss = (e) => {
        const popup = getEl('folder-popup');
        if (!popup || popup.classList.contains('hidden')) return;
        // 팝업 안에서 미는 것은 그 안의 목록을 넘기는 것이므로 놔둔다
        if (e && e.target && e.target.closest && e.target.closest('#folder-popup')) return;
        // 팝업을 여는 그 손짓의 잔여 이벤트로 곧바로 닫히지 않게 한 박자 둔다
        if (Date.now() - popupOpenedAt < 250) return;
        closeFolderPopup();
    };

    document.addEventListener('touchmove', dismiss, { passive: true, capture: true });
    document.addEventListener('scroll', dismiss, { passive: true, capture: true });
    window.addEventListener('wheel', dismiss, { passive: true });
    window.addEventListener('resize', () => closeFolderPopup());
}

export function showFolderPopup(folderId, anchor) {
    wirePopupDismiss();
    popupOpenedAt = Date.now();
    getEl('add-menu-popup')?.classList.add('hidden');
    getEl('context-menu')?.classList.add('hidden');
    getEl('category-context-menu')?.classList.add('hidden');
    getEl('folder-context-menu')?.classList.add('hidden');
    popupFolderId = folderId;
    popupHistory = [];
    popupAnchor = anchor;

    // 폴더를 열면 그 안 맨 위 주제의 글이 바로 보이게 한다.
    // 이미 이 폴더 안의 주제를 보고 있다면 건드리지 않는다.
    const first = firstTopicInFolder(folderId);
    if (first && !topicInFolderTree(state.currentCategory, folderId)) {
        state.currentCategory = first;
        applyCategorySort();
        if (state.isSelectMode) exitSelectMode();
        renderEntries();
    }

    renderFolderPopupContent();
    positionFolderPopup();
    getEl('folder-popup').classList.remove('hidden');
    renderFolders();
}

export function closeFolderPopup() {
    const popup = getEl('folder-popup');
    if (!popup) return;
    const wasOpen = !popup.classList.contains('hidden');
    popup.classList.add('hidden');
    popupFolderId = null;
    popupHistory = [];
    popupAnchor = null;
    if (wasOpen && !chipDragging) renderFolders();
}

/** 팝업 줄에 붙는 ⋯ 버튼. 우클릭·길게누르기를 모르는 사람도 쓸 수 있도록 눈에 보이게 둔다. */
function appendRowMenuButton(row, onOpen) {
    const btn = document.createElement('button');
    btn.className = 'popup-item-more';
    btn.title = '이름 변경 · 이동 · 삭제';
    btn.setAttribute('aria-label', '메뉴');
    btn.innerHTML = '<i class="ph ph-dots-three-outline"></i>';
    btn.onclick = (e) => {
        e.stopPropagation();
        const r = btn.getBoundingClientRect();
        onOpen(r.left, r.bottom + 4);
    };
    row.appendChild(btn);
    return btn;
}

function renderFolderPopupContent() {
    const popup = getEl('folder-popup');
    const list = getEl('folder-popup-list');
    const header = getEl('folder-popup-header');
    const back = getEl('folder-popup-back');
    if (!popup || !list) return;
    const folder = state.allFolders.find(f => f.id === popupFolderId);
    if (!folder || folder.isDeleted) { closeFolderPopup(); return; }

    list.innerHTML = '';

    if (popupHistory.length > 0) {
        back.classList.remove('hidden');
        const prevId = popupHistory[popupHistory.length - 1];
        const prev = state.allFolders.find(f => f.id === prevId);
        const label = back.querySelector('.popup-back-label');
        if (label) label.textContent = prev ? prev.name : '뒤로';
        back.querySelector('button').onclick = (e) => {
            e.stopPropagation();
            popupFolderId = popupHistory.pop();
            renderFolderPopupContent();
            positionFolderPopup();
        };
    } else {
        back.classList.add('hidden');
    }

    if (header) {
        // 폴더 이름만 있으면 어디까지 들어왔는지 알 수 없어 경로를 통째로 보여 준다
        const path = folderPath(folder.id).map(f => escapeHtml(f.name)).join(' \u203A ');
        header.innerHTML = `<i class="ph ph-folder-open"></i> <span class="popup-header-path">${path}</span>`;
        const more = document.createElement('button');
        more.className = 'popup-more';
        more.title = '이름 변경 · 이동 · 삭제';
        more.setAttribute('aria-label', '이 폴더 메뉴');
        more.innerHTML = '<i class="ph ph-dots-three-outline"></i>';
        more.onclick = (e) => {
            e.stopPropagation();
            const r = more.getBoundingClientRect();
            showFolderContextMenu(r.left, r.bottom + 4, folder.id);
        };
        header.appendChild(more);
    }

    const subFolders = state.allFolders
        .filter(f => f.parentFolderId === popupFolderId && !f.isDeleted)
        .sort((a, b) => state.folderOrder.indexOf(a.id) - state.folderOrder.indexOf(b.id));
    const topics = state.allCategories
        .filter(c => c.folderId === popupFolderId && !c.isDeleted)
        .sort((a, b) => state.categoryOrder.indexOf(a.id) - state.categoryOrder.indexOf(b.id));

    if (subFolders.length === 0 && topics.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'popup-empty';
        empty.textContent = '비어있음';
        list.appendChild(empty);
    }

    subFolders.forEach(f => {
        const item = document.createElement('div');
        item.className = 'popup-item folder-popup-item';
        item.dataset.itemId = f.id;
        item.dataset.itemType = 'folder';
        const hasChildren = folderHasContent(f.id);
        const caret = hasChildren ? '<i class="ph ph-caret-right popup-item-arrow"></i>' : '';
        item.innerHTML = `<i class="ph ph-folder-simple"></i><span class="popup-item-label">${escapeHtml(f.name)}</span>${caret}`;
        item.onclick = (e) => {
            e.stopPropagation();
            popupHistory.push(popupFolderId);
            popupFolderId = f.id;
            renderFolderPopupContent();
            positionFolderPopup();
        };
        attachFolderContextMenu(item, f.id);
        appendRowMenuButton(item, (x, y) => showFolderContextMenu(x, y, f.id));
        list.appendChild(item);
    });

    topics.forEach(c => {
        const item = document.createElement('div');
        item.className = `popup-item topic-popup-item${state.currentCategory === c.id ? ' active' : ''}`;
        item.dataset.itemId = c.id;
        item.dataset.itemType = 'topic';
        item.innerHTML = `<i class="ph ph-tag"></i><span class="popup-item-label">${escapeHtml(c.name)}</span>`;
        item.onclick = (e) => {
            e.stopPropagation();
            state.currentCategory = c.id;
            applyCategorySort();
            if (state.isSelectMode) exitSelectMode();
            closeFolderPopup();
            renderLocationBar();
            renderEntries();
        };
        attachCatContextMenu(item, c.id);
        appendRowMenuButton(item, (x, y) => showCatContextMenu(x, y, c.id));
        list.appendChild(item);
    });

    initPopupSortable(list);
}

function initPopupSortable(list) {
    if (typeof Sortable === 'undefined' || !list) return;
    if (list._sortable) { try { list._sortable.destroy(); } catch(e) {} }
    list._sortable = new Sortable(list, {
        animation: 150,
        delay: 200,
        delayOnTouchOnly: true,
        touchStartThreshold: 5,
        draggable: '.folder-popup-item, .topic-popup-item',
        // ⋯ 버튼에서 시작한 손짓은 끌기로 보지 않는다 (메뉴가 열려야 한다)
        // ⋯ 버튼에서 시작한 손짓은 끌기로 보지 않는다 (메뉴가 열려야 한다)
        filter: '.popup-empty, .popup-item-more',
        preventOnFilter: false,
        onEnd: async () => {
            const newFolderIds = [];
            const newTopicIds = [];
            list.querySelectorAll('[data-item-id]').forEach(el => {
                const type = el.dataset.itemType;
                const id = el.dataset.itemId;
                if (!id) return;
                if (type === 'folder') newFolderIds.push(id);
                else if (type === 'topic') newTopicIds.push(id);
            });

            const reorderGlobal = (globalOrder, subsetIds) => {
                const subsetSet = new Set(subsetIds);
                let i = 0;
                const result = globalOrder.map(id => (subsetSet.has(id) ? subsetIds[i++] : id));
                subsetIds.forEach(id => { if (!globalOrder.includes(id)) result.push(id); });
                return result;
            };

            if (newFolderIds.length > 0) {
                state.folderOrder = reorderGlobal(state.folderOrder, newFolderIds);
            }
            if (newTopicIds.length > 0) {
                state.categoryOrder = reorderGlobal(state.categoryOrder, newTopicIds);
            }

            state.categoryUpdatedAt = new Date().toISOString();
            saveCategoriesToLocal();
            syncSoon();
        }
    });
}

function positionFolderPopup() {
    const popup = getEl('folder-popup');
    if (!popup || !popupAnchor) return;
    // 팝업을 연 뒤 폴더 줄/위치 표시줄이 다시 그려지면 기준 버튼이 문서에서 떨어져 나가
    // 위치가 (0,0)으로 계산된다. 같은 자리의 새 버튼을 찾아 기준으로 삼는다.
    if (!popupAnchor.isConnected && popupAnchor.dataset.folderId) {
        const scope = popupAnchor.classList.contains('loc-folder') ? '#location-bar' : '#folder-row';
        const fresh = document.querySelector(`${scope} [data-folder-id="${CSS.escape(popupAnchor.dataset.folderId)}"]`);
        if (fresh) popupAnchor = fresh;
    }
    const margin = 10;
    const rect = popupAnchor.getBoundingClientRect();
    popup.style.visibility = 'hidden';
    popup.classList.remove('hidden');
    const popupRect = popup.getBoundingClientRect();
    let left = rect.left;
    if (left + popupRect.width > window.innerWidth - margin) {
        left = Math.max(margin, window.innerWidth - popupRect.width - margin);
    }
    let top = rect.bottom + 4;
    if (top + popupRect.height > window.innerHeight - margin) {
        const topAboveAnchor = rect.top - popupRect.height - 4;
        top = topAboveAnchor >= margin ? topAboveAnchor : Math.max(margin, window.innerHeight - popupRect.height - margin);
    }
    popup.style.left = `${left}px`;
    popup.style.top = `${top}px`;
    popup.style.visibility = '';
}

function showAddMenu(anchor) {
    const menu = getEl('add-menu-popup');
    if (!menu) return;
    // 이미 열려 있으면 같은 버튼을 다시 눌렀을 때 닫기 (토글)
    if (!menu.classList.contains('hidden')) { menu.classList.add('hidden'); return; }
    closeFolderPopup();
    getEl('context-menu')?.classList.add('hidden');
    getEl('category-context-menu')?.classList.add('hidden');
    getEl('folder-context-menu')?.classList.add('hidden');
    const rect = anchor.getBoundingClientRect();
    placeFloatingMenu(menu, { x: rect.right, y: rect.bottom + 4, alignRight: true });
    menu.querySelectorAll('.add-menu-item').forEach(b => {
        b.onclick = (e) => {
            e.stopPropagation();
            const action = b.dataset.action;
            menu.classList.add('hidden');
            if (action === 'topic') addRootTopic();
            else if (action === 'folder') addRootFolder();
        };
    });
}

function addRootTopic() {
    const name = prompt('새 주제 이름:');
    if (!name || !name.trim()) return;
    const id = 'custom_' + Date.now();
    state.allCategories.push({ id, name: name.trim() });
    state.categoryOrder.push(id);
    (state.rootOrder = state.rootOrder || []).push(id);
    state.categoryUpdatedAt = new Date().toISOString();
    saveCategoriesToLocal(); renderFolders(); syncSoon();
}

function addRootFolder() {
    const name = prompt('새 폴더 이름:');
    if (!name || !name.trim()) return;
    const id = 'folder_' + Date.now();
    state.allFolders.push({ id, name: name.trim() });
    state.folderOrder.push(id);
    (state.rootOrder = state.rootOrder || []).push(id);
    state.categoryUpdatedAt = new Date().toISOString();
    saveCategoriesToLocal(); renderFolders(); syncSoon();
}

/** 폴더 메뉴의 '새 주제' — 그 폴더 안에 주제를 만든다 */
export function addTopicInFolderAction() {
    getEl('folder-context-menu')?.classList.add('hidden');
    const folder = state.allFolders.find(f => f.id === state.contextFolderId && !f.isDeleted);
    if (!folder) return;
    const name = prompt(`'${folder.name}' 안에 새 주제 이름:`);
    if (!name || !name.trim()) return;
    const id = 'custom_' + Date.now();
    state.allCategories.push({ id, name: name.trim(), folderId: folder.id });
    state.categoryOrder.push(id);
    state.categoryUpdatedAt = new Date().toISOString();
    saveCategoriesToLocal();
    if (popupFolderId) renderFolderPopupContent();
    renderFolders();
    syncSoon();
}

export function addSubfolderAction() {
    getEl('folder-context-menu')?.classList.add('hidden');
    const parent = state.allFolders.find(f => f.id === state.contextFolderId);
    if (!parent) return;
    const name = prompt(`'${parent.name}' 안에 새 하위 폴더 이름:`);
    if (!name || !name.trim()) return;
    const id = 'folder_' + Date.now();
    state.allFolders.push({ id, name: name.trim(), parentFolderId: parent.id });
    state.folderOrder.push(id);
    state.categoryUpdatedAt = new Date().toISOString();
    saveCategoriesToLocal();
    if (popupFolderId) renderFolderPopupContent();
    renderFolders();
    syncSoon();
}

function attachFolderContextMenu(element, folderId) {
    element.oncontextmenu = (e) => { e.preventDefault(); showFolderContextMenu(e.clientX, e.clientY, folderId); };
    attachLongPress(element, (x, y) => showFolderContextMenu(x, y, folderId));
}

function showFolderContextMenu(x, y, folderId) {
    const menu = getEl('folder-context-menu');
    if (!menu) return;
    getEl('context-menu')?.classList.add('hidden');
    getEl('category-context-menu')?.classList.add('hidden');
    getEl('add-menu-popup')?.classList.add('hidden');
    state.contextFolderId = folderId;
    placeFloatingMenu(menu, { x, y });
}

function placeFloatingMenu(menu, { x, y, alignRight = false }) {
    if (!menu) return;
    const margin = 10;
    menu.style.visibility = 'hidden';
    menu.classList.remove('hidden');
    const rect = menu.getBoundingClientRect();
    let left = alignRight ? x - rect.width : x;
    left = Math.max(margin, Math.min(left, window.innerWidth - rect.width - margin));
    const maxTop = Math.max(margin, window.innerHeight - rect.height - margin);
    const top = Math.max(margin, Math.min(y, maxTop));
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    menu.style.visibility = '';
}

export function renameFolderAction() {
    getEl('folder-context-menu')?.classList.add('hidden');
    const folder = state.allFolders.find(f => f.id === state.contextFolderId);
    if (!folder) return;
    const newName = prompt(`'${folder.name}'의 새 이름:`, folder.name);
    if (newName && newName.trim()) {
        folder.name = newName.trim();
        state.categoryUpdatedAt = new Date().toISOString();
        saveCategoriesToLocal(); renderFolders(); syncSoon();
    }
}

export function deleteFolderAction() {
    getEl('folder-context-menu')?.classList.add('hidden');
    const folder = state.allFolders.find(f => f.id === state.contextFolderId);
    if (!folder || folder.isDeleted) return;

    const collectDescendants = (id) => {
        const direct = state.allFolders.filter(f => f.parentFolderId === id && !f.isDeleted);
        return direct.reduce((acc, f) => acc.concat([f.id], collectDescendants(f.id)), []);
    };
    const descendants = collectDescendants(folder.id);
    const allFolderIds = new Set([folder.id, ...descendants]);
    const affectedCats = state.allCategories.filter(c => c.folderId && allFolderIds.has(c.folderId) && !c.isDeleted);

    // 주제 삭제와 동일한 보호: 이 폴더를 지우면 살아있는 주제가 하나도 남지 않는 경우를 막는다.
    // (막지 않으면 모든 탭이 사라져 글이 어디에도 보이지 않고, 30일 뒤 자동 정리로 영구 손실된다)
    const liveCats = state.allCategories.filter(c => !c.isDeleted);
    const affectedIds = new Set(state.allCategories.filter(c => c.folderId && allFolderIds.has(c.folderId) && !c.isDeleted).map(c => c.id));
    if (liveCats.every(c => affectedIds.has(c.id))) {
        alert('이 폴더를 삭제하면 남는 주제가 없습니다.\n다른 주제를 먼저 만들거나 폴더 밖으로 옮겨 주세요.');
        return;
    }

    let extra = '';
    if (descendants.length > 0 && affectedCats.length > 0) extra = ` (하위 폴더 ${descendants.length}개, 주제 ${affectedCats.length}개 포함)`;
    else if (descendants.length > 0) extra = ` (하위 폴더 ${descendants.length}개 포함)`;
    else if (affectedCats.length > 0) extra = ` (소속 주제 ${affectedCats.length}개 포함)`;

    if (confirm(`'${folder.name}' 폴더를 휴지통으로 보내시겠습니까?${extra}`)) {
        const now = new Date().toISOString();
        // 함께 지워지는 항목에 '어느 폴더를 지우면서 딸려 삭제됐는지'를 남긴다.
        // 복구할 때 이 표식으로 하위 폴더·주제까지 같이 되살린다.
        state.allFolders.forEach(f => {
            if (!allFolderIds.has(f.id)) return;
            f.isDeleted = true; f.deletedAt = now;
            if (f.id !== folder.id) f.deletedWith = folder.id;
            else delete f.deletedWith;   // 직접 지운 폴더에는 예전 표식이 남지 않게
        });
        affectedCats.forEach(c => { c.isDeleted = true; c.deletedAt = now; c.deletedWith = folder.id; });
        // state.currentFolder는 renderFolders에서 항상 null로 초기화되므로 별도 처리 불필요
        if (state.allCategories.find(c => c.id === state.currentCategory)?.isDeleted) {
            const next = state.allCategories.find(c => !c.isDeleted);
            if (next) { state.currentCategory = next.id; applyCategorySort(); }
        }
        state.categoryUpdatedAt = now;
        saveCategoriesToLocal(); renderFolders(); renderTabs(); renderEntries(); syncSoon();
    }
}

export function restoreFolder(id) {
    const folder = state.allFolders.find(f => f.id === id);
    if (!folder) return;
    delete folder.isDeleted;
    delete folder.deletedAt;
    delete folder.deletedWith;
    // 이 폴더를 지우면서 함께 삭제된 하위 폴더·주제도 같이 되살린다.
    // (되살리지 않으면 폴더만 빈 채로 돌아오고, 주제들은 30일 뒤 자동 정리로 사라진다)
    state.allFolders.forEach(f => {
        if (f.deletedWith === id) { delete f.isDeleted; delete f.deletedAt; delete f.deletedWith; }
    });
    state.allCategories.forEach(c => {
        if (c.deletedWith === id) { delete c.isDeleted; delete c.deletedAt; delete c.deletedWith; }
    });
    let parentId = folder.parentFolderId;
    while (parentId) {
        const parent = state.allFolders.find(f => f.id === parentId);
        if (!parent) { delete folder.parentFolderId; break; }
        if (parent.isDeleted) { delete parent.isDeleted; delete parent.deletedAt; delete parent.deletedWith; }
        parentId = parent.parentFolderId;
    }
    state.categoryUpdatedAt = new Date().toISOString();
    saveCategoriesToLocal(); renderTrash(); renderFolders(); renderTabs(); renderEntries(); syncSoon();
}

export function permanentDeleteFolder(id) {
    if (!confirm('이 폴더를 영구 삭제하시겠습니까? 되돌릴 수 없습니다.')) return;
    const folder = state.allFolders.find(f => f.id === id);
    if (!folder) return;
    state.allFolders.forEach(f => { if (f.parentFolderId === id) delete f.parentFolderId; });
    state.allCategories.forEach(c => { if (c.folderId === id) delete c.folderId; });
    state.allFolders = state.allFolders.filter(f => f.id !== id);
    state.folderOrder = state.folderOrder.filter(fid => fid !== id);
    state.rootOrder = (state.rootOrder || []).filter(rid => rid !== id);
    // 삭제 사실을 남겨야 다른 기기와 병합할 때 되살아나지 않는다
    if (!state.purgedIds) state.purgedIds = {};
    state.purgedIds[id] = new Date().toISOString();
    state.categoryUpdatedAt = new Date().toISOString();
    saveCategoriesToLocal(); renderTrash(); renderFolders(); renderTabs(); renderEntries(); syncSoon();
}

export function addNewCategory() {
    const name = prompt("새 주제 이름");
    if (name && name.trim()) {
        const id = 'custom_' + Date.now();
        state.allCategories.push({ id, name: name.trim() });
        state.categoryOrder.push(id);
        (state.rootOrder = state.rootOrder || []).push(id);
        state.categoryUpdatedAt = new Date().toISOString();
        saveCategoriesToLocal(); renderFolders(); syncSoon();
    }
}

export function renameCategoryAction() {
    getEl('category-context-menu')?.classList.add('hidden');
    const cat = state.allCategories.find(c => c.id === state.contextCatId);
    if (!cat) return;
    const newName = prompt(`'${cat.name}'의 새로운 이름:`, cat.name);
    if (newName && newName.trim() !== "") {
        cat.name = newName.trim();
        state.categoryUpdatedAt = new Date().toISOString();
        saveCategoriesToLocal(); renderTabs(); syncSoon(); 
    }
}

export function deleteCategoryAction() {
    getEl('category-context-menu')?.classList.add('hidden');
    const cat = state.allCategories.find(c => c.id === state.contextCatId);
    if (!cat || cat.isDeleted) return;
    const visible = state.allCategories.filter(c => !c.isDeleted);
    if (visible.length <= 1) { alert('마지막 주제는 삭제할 수 없습니다.'); return; }
    if (confirm(`'${cat.name}' 주제를 휴지통으로 보내시겠습니까?\n(소속된 글은 주제를 복구하면 다시 보입니다)`)) {
        const now = new Date().toISOString();
        cat.isDeleted = true;
        cat.deletedAt = now;
        delete cat.deletedWith;   // 따로 지운 주제는 폴더를 복구해도 함께 되살아나지 않아야 한다
        if (state.currentCategory === cat.id) {
            const next = state.allCategories.find(c => !c.isDeleted);
            if (next) { state.currentCategory = next.id; applyCategorySort(); }
        }
        state.categoryUpdatedAt = now;
        saveCategoriesToLocal(); renderFolders(); renderTabs(); renderEntries(); syncSoon();
    }
}

export function restoreCategory(id) {
    const cat = state.allCategories.find(c => c.id === id);
    if (!cat) return;
    delete cat.isDeleted;
    delete cat.deletedAt;
    delete cat.deletedWith;   // 되살렸으니 '폴더와 함께 삭제됨' 표식도 지운다
    let parentId = cat.folderId;
    while (parentId) {
        const parent = state.allFolders.find(f => f.id === parentId);
        if (!parent) { delete cat.folderId; break; }
        if (parent.isDeleted) { delete parent.isDeleted; delete parent.deletedAt; delete parent.deletedWith; }
        parentId = parent.parentFolderId;
    }
    state.categoryUpdatedAt = new Date().toISOString();
    saveCategoriesToLocal(); renderTrash(); renderFolders(); renderTabs(); renderEntries(); syncSoon();
}

export function permanentDeleteCategory(id) {
    const remaining = state.allCategories.filter(c => !c.isDeleted && c.id !== id);
    if (remaining.length === 0) { alert('영구 삭제 후 남는 주제가 없어 삭제할 수 없습니다.'); return; }
    if (!confirm('이 주제를 영구 삭제하시겠습니까? 소속된 글도 다른 주제로 옮겨집니다.')) return;
    const cat = state.allCategories.find(c => c.id === id);
    if (!cat) return;
    state.allCategories = state.allCategories.filter(c => c.id !== id);
    state.categoryOrder = state.categoryOrder.filter(cid => cid !== id);
    state.rootOrder = (state.rootOrder || []).filter(rid => rid !== id);
    if (!state.purgedIds) state.purgedIds = {};
    state.purgedIds[id] = new Date().toISOString();
    const newCatId = remaining[0].id;
    // 재배정도 '변경'이므로 수정시각을 갱신해야 다른 기기로 전파된다
    const reassignedAt = new Date().toISOString();
    state.entries.forEach(e => { if (e.category === id) { e.category = newCatId; e.modifiedAt = reassignedAt; } });
    saveEntries(state.entries).then(ok => {
        if (!ok) alert('이 기기의 저장 공간이 부족해 변경 내용을 기록하지 못했습니다.\n공간을 확보한 뒤 다시 시도해 주세요.');
    }).catch(e => console.error(e));
    if (state.currentCategory === id) { state.currentCategory = newCatId; applyCategorySort(); }
    state.categoryUpdatedAt = new Date().toISOString();
    saveCategoriesToLocal(); renderTrash(); renderFolders(); renderTabs(); renderEntries(); syncSoon();
}

export async function renameEntryAction() {
    getEl('context-menu')?.classList.add('hidden');
    const entry = state.entries.find(e => e.id === state.contextTargetId);
    if (!entry) return;
    const newTitle = prompt(`새로운 제목:`, entry.title || '');
    if (newTitle !== null && newTitle.trim() !== "") {
        await updateEntryField(state.contextTargetId, { title: newTitle.trim() });
    }
}

/* ── 이동: 글·주제·폴더를 모두 같은 창에서 옮긴다 ──────────────────────
   예전에는 셋이 제각각이었다. 글은 "주제 이동"(평평한 목록이라 어느 폴더
   안인지 알 수 없었다), 주제는 "폴더 배정"(다른 창·다른 말), 폴더는 옮길
   방법 자체가 없었다. 이제 같은 트리 창에서 같은 말("이동")로 고른다. */
let movePickerKind = null;   // 'entry' | 'topic' | 'folder'

/** 이 폴더 밑에 딸린 모든 폴더 id (자기 자신은 뺀다) */
function descendantFolderIds(folderId) {
    const direct = state.allFolders.filter(f => f.parentFolderId === folderId && !f.isDeleted);
    return direct.reduce((acc, f) => acc.concat([f.id], descendantFolderIds(f.id)), []);
}

/** 이 주제에 들어 있는 글 수 */
function topicEntryCount(topicId) {
    const catIds = categoryIdSet();
    return state.entries.filter(e => !e.isDeleted && !e.isPurged && isInTopic(e, topicId, catIds)).length;
}

/** 맨 위에서 이 폴더까지의 경로 [바깥폴더, …, 이폴더] */
function folderPath(folderId) {
    const path = [];
    const seen = new Set();
    let cur = folderId;
    while (cur && !seen.has(cur)) {          // 데이터가 꼬여 고리가 생겨도 멈춘다
        seen.add(cur);
        const f = state.allFolders.find(fo => fo.id === cur);
        if (!f) break;
        path.unshift(f);
        cur = f.parentFolderId;
    }
    return path;
}

/** 정해진 순서대로 줄 세운다 (같은 자리 것들끼리) */
function sortByOrder(arr, primary, fallback) {
    const idx = (id) => {
        let i = primary.indexOf(id);
        if (i >= 0) return i;
        i = fallback.indexOf(id);
        return i >= 0 ? 10000 + i : 99999;
    };
    return arr.slice().sort((a, b) => idx(a.id) - idx(b.id));
}
function foldersUnder(parentId) {
    const arr = state.allFolders.filter(f => !f.isDeleted && (f.parentFolderId || null) === parentId);
    return sortByOrder(arr, parentId === null ? (state.rootOrder || []) : state.folderOrder, state.folderOrder);
}
function topicsUnder(parentId) {
    const arr = state.allCategories.filter(c => !c.isDeleted && (c.folderId || null) === parentId);
    return sortByOrder(arr, parentId === null ? (state.rootOrder || []) : state.categoryOrder, state.categoryOrder);
}

export function openMoveModal() { openMovePicker('entry'); }
export function openTopicMoveModal() { openMovePicker('topic'); }
export function openFolderMoveModal() { openMovePicker('folder'); }

function openMovePicker(kind) {
    getEl('context-menu')?.classList.add('hidden');
    getEl('category-context-menu')?.classList.add('hidden');
    getEl('folder-context-menu')?.classList.add('hidden');
    movePickerKind = kind;
    const modal = getEl('move-modal');
    if (!modal) return;
    if (!renderMovePicker()) return;     // 옮길 대상이 없으면 열지 않는다
    openModal(modal);
}

/** 이동 창 한 줄 */
function buildMoveRow({ label, icon, depth, selectable, isCurrent, note, onPick }) {
    const row = document.createElement('div');
    row.className = 'move-row' + (selectable ? '' : ' muted') + (isCurrent ? ' current' : '');
    row.style.paddingLeft = `${12 + depth * 18}px`;
    row.innerHTML = `<i class="ph ${icon}"></i><span class="move-row-label">${escapeHtml(label)}</span>`
        + (isCurrent ? '<em class="move-row-note">지금 여기</em>'
                     : (note ? `<em class="move-row-note">${escapeHtml(note)}</em>` : ''));
    if (selectable && !isCurrent) { row.onclick = onPick; makeKeyTappable(row); }
    return row;
}

function renderMovePicker() {
    const list = getEl('move-category-list');
    const title = getEl('move-modal-title');
    const hint = getEl('move-modal-hint');
    const newBtn = getEl('move-new-btn');
    if (!list) return false;

    const kind = movePickerKind;
    const isBulk = kind === 'entry' && state.isSelectMode && state.selectedEntries.length > 0;

    let movingName = '';
    let here = null;                 // 지금 있는 자리 (글이면 주제 id, 그 밖이면 폴더 id·null)
    let blocked = new Set();         // 고를 수 없는 폴더 (자기 자신과 그 안쪽)

    if (kind === 'entry') {
        if (isBulk) movingName = `글 ${state.selectedEntries.length}개`;
        else {
            const e = state.entries.find(x => x.id === state.contextTargetId);
            if (!e) return false;
            movingName = e.title || '제목 없음';
            here = e.category || null;
        }
    } else if (kind === 'topic') {
        const c = state.allCategories.find(x => x.id === state.contextCatId && !x.isDeleted);
        if (!c) return false;
        movingName = c.name;
        here = c.folderId || null;
    } else {
        const f = state.allFolders.find(x => x.id === state.contextFolderId && !x.isDeleted);
        if (!f) return false;
        movingName = f.name;
        here = f.parentFolderId || null;
        blocked = new Set([f.id, ...descendantFolderIds(f.id)]);
    }

    if (title) title.textContent = `${movingName} 이동`;
    if (hint) hint.textContent = kind === 'entry'
        ? '글을 담을 주제를 고르세요. 글은 주제에만 담깁니다.'
        : '들어갈 폴더를 고르세요.';
    if (newBtn) {
        newBtn.innerHTML = kind === 'entry'
            ? '<i class="ph ph-tag"></i> 맨 위에 새 주제 만들어 옮기기'
            : '<i class="ph ph-folder-plus"></i> 맨 위에 새 폴더 만들어 옮기기';
        newBtn.onclick = createFromMovePicker;
    }

    list.innerHTML = '';

    // 폴더 밖(맨 위)으로 빼기 — 주제·폴더만 해당
    if (kind !== 'entry') {
        list.appendChild(buildMoveRow({
            label: '맨 위 (폴더 밖)', icon: 'ph-house', depth: 0,
            selectable: true, isCurrent: here === null,
            onPick: () => applyMove(null)
        }));
    }

    const renderLevel = (parentId, depth) => {
        foldersUnder(parentId).forEach(f => {
            const isSelf = blocked.has(f.id);
            list.appendChild(buildMoveRow({
                label: f.name, icon: 'ph-folder-simple', depth,
                // 글은 폴더에 바로 담기지 않는다 — 폴더는 길만 보여 준다
                selectable: kind !== 'entry' && !isSelf,
                isCurrent: kind !== 'entry' && here === f.id,
                note: isSelf ? '자기 안으로는 못 옮김' : '',
                onPick: () => applyMove(f.id)
            }));
            renderLevel(f.id, depth + 1);
        });
        topicsUnder(parentId).forEach(c => {
            list.appendChild(buildMoveRow({
                label: c.name, icon: 'ph-tag', depth,
                selectable: kind === 'entry',
                isCurrent: kind === 'entry' && here === c.id,
                note: kind === 'entry' ? `글 ${topicEntryCount(c.id)}개` : '',
                onPick: () => applyMove(c.id)
            }));
        });
    };
    renderLevel(null, 0);

    if (kind !== 'entry' && list.children.length <= 1) {
        const empty = document.createElement('div');
        empty.className = 'move-empty';
        empty.textContent = '아직 만든 폴더가 없습니다.';
        list.appendChild(empty);
    }
    return true;
}

async function applyMove(targetId) {
    const kind = movePickerKind;

    if (kind === 'entry') {
        const isBulk = state.isSelectMode && state.selectedEntries.length > 0;
        if (isBulk) {
            await bulkUpdateEntryField([...state.selectedEntries], { category: targetId });
            exitSelectMode();
        } else {
            await updateEntryField(state.contextTargetId, { category: targetId });
        }
        closeAllModals(true);
        return;
    }

    // 주제·폴더는 어느 폴더에 속하는지를 바꾼다. 맨 위로 뺄 때는 루트 순서에도 넣어 준다.
    const moveInto = (item, parentKey) => {
        if (targetId) {
            item[parentKey] = targetId;
            state.rootOrder = (state.rootOrder || []).filter(id => id !== item.id);
        } else {
            delete item[parentKey];
            state.rootOrder = state.rootOrder || [];
            if (!state.rootOrder.includes(item.id)) state.rootOrder.push(item.id);
        }
    };

    if (kind === 'topic') {
        const c = state.allCategories.find(x => x.id === state.contextCatId);
        if (!c) return;
        moveInto(c, 'folderId');
    } else {
        const f = state.allFolders.find(x => x.id === state.contextFolderId);
        if (!f) return;
        // 자기 안으로 넣으면 트리가 고리가 되어 화면이 멈춘다. 창에서 이미 막지만 한 번 더 확인한다.
        if (targetId && (targetId === f.id || descendantFolderIds(f.id).includes(targetId))) return;
        moveInto(f, 'parentFolderId');
    }

    state.categoryUpdatedAt = new Date().toISOString();
    saveCategoriesToLocal();
    closeAllModals(true);
    closeFolderPopup();
    renderFolders();
    renderEntries();
    syncSoon();
}

/** 이동 창에서 바로 새 주제·새 폴더를 만들어 그리로 옮긴다 */
function createFromMovePicker() {
    const kind = movePickerKind;
    const name = prompt(kind === 'entry' ? '새 주제 이름:' : '새 폴더 이름:');
    if (!name || !name.trim()) return;
    const id = (kind === 'entry' ? 'custom_' : 'folder_') + Date.now();
    if (kind === 'entry') {
        state.allCategories.push({ id, name: name.trim() });
        state.categoryOrder.push(id);
    } else {
        state.allFolders.push({ id, name: name.trim() });
        state.folderOrder.push(id);
    }
    (state.rootOrder = state.rootOrder || []).push(id);
    state.categoryUpdatedAt = new Date().toISOString();
    saveCategoriesToLocal();
    applyMove(id);
}

function toggleEntrySelection(id) {
    const idx = state.selectedEntries.indexOf(id);
    if (idx === -1) {
        state.selectedEntries.push(id);
    } else {
        state.selectedEntries.splice(idx, 1);
    }
    renderEntries();
    updateBulkBar();
}

export function toggleSelectMode() {
    if (state.isSelectMode) { exitSelectMode(); return; }
    state.isSelectMode = true;
    state.selectedEntries = [];
    // 휴대폰의 뒤로 단추가 앱을 떠나지 않고 선택 모드만 끝내도록 기록을 한 칸 남긴다 (script.js의 popstate)
    if (!history.state || history.state.modal !== 'select') history.pushState({ modal: 'select' }, null, '');
    const selectBtn = getEl('select-mode-btn');
    if (selectBtn) {
        selectBtn.classList.toggle('active', state.isSelectMode);
    }
    const bulkBar = getEl('bulk-action-bar');
    if (bulkBar) bulkBar.classList.toggle('hidden', !state.isSelectMode);
    const writeBtn = getEl('write-btn');
    if (writeBtn) writeBtn.classList.toggle('hidden', state.isSelectMode);
    updateBulkBar();
    renderEntries();
}

export function exitSelectMode() {
    state.isSelectMode = false;
    state.selectedEntries = [];
    // 선택 모드로 들어갈 때 남긴 기록을 걷어 낸다 (안 그러면 뒤로 단추를 한 번 더 눌러야 했다).
    // 이때 생기는 popstate는 script.js가 1초 안에 한 번 무시한다.
    if (history.state && history.state.modal === 'select') {
        state.ignorePopUntil = Date.now() + 1000;
        history.back();
    }
    const selectBtn = getEl('select-mode-btn');
    if (selectBtn) selectBtn.classList.remove('active');
    const bulkBar = getEl('bulk-action-bar');
    if (bulkBar) bulkBar.classList.add('hidden');
    const writeBtn = getEl('write-btn');
    if (writeBtn) writeBtn.classList.remove('hidden');
    renderEntries();
}

export function selectAllEntries() {
    // 검색으로 목록을 좁힌 상태에서는 화면에 보이는 글만 선택 대상으로 삼는다
    // (안 보이는 글까지 선택돼 일괄 이동/PDF가 의도치 않은 글에 적용되는 것 방지)
    const keyword = getEl('search-input')?.value || '';
    const catIds = categoryIdSet();
    const filtered = state.entries.filter(entry =>
        !entry.isPurged && !entry.isDeleted && isInTopic(entry, state.currentCategory, catIds) &&
        matchesSearch(entry, keyword)
    );
    const filteredIds = filtered.map(e => e.id);
    const allSelected = filteredIds.length > 0 && filteredIds.every(id => state.selectedEntries.includes(id))
        && state.selectedEntries.length === filteredIds.length;
    state.selectedEntries = allSelected ? [] : filteredIds;
    renderEntries(keyword);
    updateBulkBar();
}

function updateBulkBar() {
    const count = state.selectedEntries.length;
    const countEl = getEl('bulk-selected-count');
    if (countEl) countEl.textContent = `${count}개 선택`;
    const moveBtn = getEl('bulk-move-btn');
    if (moveBtn) moveBtn.disabled = count === 0;
    const pdfBtn = getEl('bulk-pdf-btn');
    // PDF 생성 중에는 updateBulkBar가 버튼을 다시 활성화하지 않도록 보호
    if (pdfBtn && !pdfBtn.dataset.busy) pdfBtn.disabled = count === 0;
}

// 표시 순서와 동일하게 선택된 글들을 정렬해 반환
function getSelectedEntriesInOrder() {
    const selected = state.entries.filter(e =>
        state.selectedEntries.includes(e.id) && !e.isPurged && !e.isDeleted
    );
    selected.sort((a, b) => {
        if (state.currentSortBy === 'title') {
            const valA = (a.title || '').toLowerCase();
            const valB = (b.title || '').toLowerCase();
            if (valA < valB) return state.currentSortOrder === 'asc' ? -1 : 1;
            if (valA > valB) return state.currentSortOrder === 'asc' ? 1 : -1;
            return 0;
        }
        const timeA = new Date(state.currentSortBy === 'modified' ? (a.modifiedAt || a.timestamp) : a.timestamp).getTime() || 0;
        const timeB = new Date(state.currentSortBy === 'modified' ? (b.modifiedAt || b.timestamp) : b.timestamp).getTime() || 0;
        return state.currentSortOrder === 'asc' ? timeA - timeB : timeB - timeA;
    });
    return selected;
}

// 글 하나를 PDF 캡처용 오프스크린 요소로 렌더링해 from()에 넘길 content를 반환
// 화면 밖 위치 지정은 바깥 래퍼(offscreen)에만 적용한다.
// html2pdf는 from()에 넘긴 요소를 그대로 복제해 캡처하므로, 그 요소에
// left:-9999px 같은 스타일이 있으면 복제본도 화면 밖으로 밀려나 백지가 된다.
// 따라서 위치 스타일이 없는 안쪽 content 요소를 from()에 넘긴다.
function buildPdfContent(entry) {
    const offscreen = document.createElement('div');
    offscreen.style.cssText = 'position:absolute; left:-9999px; top:0;';

    // 화면에서 보던 그대로 저장되도록, 에디터와 같은 크기·같은 스타일로 만든다.
    //  - 너비: .editor-container 와 동일하게 700px(좌우 여백 40px) → 본문 열 620px
    //    (예전에는 794px로 잡아 열이 더 넓어졌고, 그걸 A4 폭에 맞춰 줄이다 보니
    //     글자가 화면보다 커 보이고 줄바꿈 위치도 달라졌다)
    //  - 본문: .editor-body 클래스를 그대로 붙여 표 테두리·이미지 여백 등
    //    에디터 CSS가 똑같이 적용되게 한다 (예전에는 클래스가 없어 표가 밋밋했다)
    //  - 글자 크기: 저장된 글의 설정을 그대로 사용 (예전에는 16px로 고정)
    const content = document.createElement('div');
    content.style.cssText = 'width:700px; background:#ffffff; padding:30px 40px; box-sizing:border-box;';

    const font = entry.fontFamily || 'Pretendard';
    // 손글씨체는 에디터에서 +4px 보정해 표시하므로 여기서도 동일하게 맞춘다 (applyFontStyle과 같은 규칙)
    const baseSize = (font === 'Nanum Pen Script' ? (entry.fontSize || 16) + 4 : (entry.fontSize || 16));
    const catName = (state.allCategories.find(c => c.id === entry.category) || {}).name || '';

    // 메타 줄(주제 · 날짜) → 제목 → 소제목 → 구분선 → 본문 : 에디터 화면과 같은 순서
    const meta = document.createElement('div');
    meta.style.cssText = 'display:flex; justify-content:space-between; margin-bottom:10px; font-size:13px; color:#6B7280; font-family:Pretendard, sans-serif;';
    meta.innerHTML = `<span style="color:#14B8A6; font-weight:600;">${escapeHtml(catName)}</span><span>${escapeHtml(entry.date || '')}</span>`;

    const h1 = document.createElement('h1');
    h1.style.cssText = `font-family:${font}; font-size:26px; font-weight:600; margin:0 0 10px; color:#111827; word-break:break-all;`;
    h1.textContent = entry.title || '';

    content.appendChild(meta);
    content.appendChild(h1);

    if (entry.subtitle) {
        const sub = document.createElement('p');
        sub.style.cssText = `font-family:${font}; font-size:16px; color:#6B7280; margin:0 0 20px; word-break:break-all;`;
        sub.textContent = entry.subtitle;
        content.appendChild(sub);
    }

    const divider = document.createElement('div');
    divider.style.cssText = 'width:30px; height:1px; background:#E5E7EB; margin-bottom:30px;';
    content.appendChild(divider);

    // 본문: 에디터와 같은 클래스를 붙여 동일하게 렌더링
    // (본문 HTML은 에디터에 넣을 때와 같은 기준으로 위험 요소만 제거)
    const body = document.createElement('div');
    body.className = 'editor-body';
    body.style.fontFamily = font;
    body.style.fontSize = baseSize + 'px';
    body.style.color = '#111827';
    body.style.minHeight = '0';       // 짧은 글에서 빈 공간이 생기지 않도록
    body.style.cursor = 'auto';
    body.innerHTML = sanitizeEntryHtml(entry.body || '');
    content.appendChild(body);

    // <br>로만 나뉜 맨텍스트는 '요소'가 아니라서 페이지 넘김 보호(avoid-all)를 받지 못해
    // 줄 한가운데가 잘린다. 줄 단위로 블록에 감싸 보호 대상이 되게 한다.
    // (블록은 여백이 없어 화면과 동일하게 보인다)
    wrapLooseLinesForPdf(body);

    // html2canvas가 밑줄(text-decoration) 위치를 잘못 그리므로 링크는 border-bottom으로 대체
    content.querySelectorAll('a').forEach(link => {
        link.style.textDecoration = 'none';
        link.style.borderBottom = '1px solid #2563EB';
        link.style.paddingBottom = '1px';
    });

    offscreen.appendChild(content);
    document.body.appendChild(offscreen);
    return { offscreen, content };
}

/**
 * 본문에서 <br>로만 구분된 맨텍스트 줄들을 각각 블록(div)으로 감싼다.
 * PDF 페이지 넘김 보호는 '요소' 단위로 동작하므로, 요소가 없는 줄은 잘려 나간다.
 * 여백 없는 div로 감싸므로 보이는 모양은 그대로다.
 */
function wrapLooseLinesForPdf(body) {
    const BLOCK = /^(DIV|P|H[1-6]|UL|OL|LI|TABLE|BLOCKQUOTE|PRE|HR|FIGURE|FIGCAPTION)$/;
    const kids = Array.from(body.childNodes);
    const out = [];
    let group = [];

    const makeLine = (nodes) => {
        const div = document.createElement('div');
        nodes.forEach(n => div.appendChild(n));
        // 빈 줄도 원래처럼 한 줄 높이를 차지하도록
        if (!div.textContent.trim() && !div.querySelector('img, br')) div.appendChild(document.createElement('br'));
        return div;
    };
    const flush = () => { if (group.length) { out.push(makeLine(group)); group = []; } };

    kids.forEach(node => {
        if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'BR') {
            if (group.length) flush();
            else out.push(makeLine([]));   // 연속 <br> = 빈 줄
            node.remove();
            return;
        }
        if (node.nodeType === Node.ELEMENT_NODE && BLOCK.test(node.tagName)) { flush(); out.push(node); return; }
        group.push(node);   // 텍스트·인라인 요소는 모아서 한 줄로
    });
    flush();

    body.innerHTML = '';
    out.forEach(n => body.appendChild(n));
}

/**
 * 캡처 전에 글꼴과 이미지가 준비될 때까지 기다린다.
 * 기다리지 않고 그리면
 *  - 글꼴이 아직이면 대체 글꼴로 그려져 줄 위치·줄바꿈이 화면과 달라지고,
 *  - 이미지가 디코딩 전이면 높이가 0으로 잡혀 레이아웃과 페이지 나눔이 어긋난다.
 * 여러 글을 연달아 만들 때 특히 자주 발생한다.
 */
async function waitForPdfAssets(root) {
    try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) { /* 미지원 브라우저는 무시 */ }
    const imgs = Array.from(root.querySelectorAll('img'));
    await Promise.all(imgs.map(img => {
        if (img.complete && img.naturalWidth) {
            return img.decode ? img.decode().catch(() => {}) : Promise.resolve();
        }
        return new Promise(resolve => {
            const done = () => resolve();
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
            setTimeout(done, 5000);   // 깨진 이미지로 무한 대기하지 않도록
        });
    }));
    // 레이아웃이 실제로 반영된 뒤 캡처하도록 한 프레임 양보
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
}

const PDF_MARGIN_MM = 10;

/**
 * PDF 캡처 옵션.
 * 페이지를 한 장씩 따로 그리므로 html2pdf의 자동 페이지 나눔(pagebreak)과
 * 자동 링크 처리(enableLinks)는 끈다. 둘 다 '문서 전체를 한 장의 큰 그림으로
 * 만든 뒤 자른다'는 전제를 갖고 있어, 페이지별 렌더링과 함께 쓰면 서로 어긋난다.
 */
function pdfBaseOptions(filename) {
    return {
        margin: PDF_MARGIN_MM,
        filename,
        image: { type: 'jpeg', quality: 0.92 },
        html2canvas: {
            scale: 2,
            useCORS: true,
            backgroundColor: '#ffffff',   // 다크모드 잔재로 배경이 비치지 않도록
            // 캡처 틀은 화면에 고정(position:fixed)돼 있는데, html2canvas는 창이 스크롤된
            // 만큼을 더해 그린다. 그래서 글을 읽다가(=스크롤된 채) 저장하면 첫 장 위쪽에
            // 스크롤한 높이만큼 빈 공간이 생겼다. 스크롤을 0으로 못박아 창 위치와 무관하게 한다.
            scrollX: 0,
            scrollY: 0,
            // 다크모드에서도 항상 라이트모드 스타일로 저장 (캡처용 복제본에서만 테마 제거 → 화면 깜빡임 없음)
            onclone: (clonedDoc) => { clonedDoc.documentElement.removeAttribute('data-theme'); }
        },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        enableLinks: false,
        pagebreak: { mode: [], before: [], after: [], avoid: [] }
    };
}

/**
 * A4 인쇄 영역(210×297mm에서 여백을 뺀 크기)이 화면에서 몇 px인지 실제로 재어 온다.
 * html2pdf가 캡처용 틀을 만들 때 쓰는 폭과 정확히 같은 값이어야
 * 페이지를 자르는 위치가 어긋나지 않는다.
 */
function pdfPageMetrics() {
    const widthMm = 210 - PDF_MARGIN_MM * 2;
    const heightMm = 297 - PDF_MARGIN_MM * 2;
    const probe = document.createElement('div');
    probe.style.cssText = `position:absolute; visibility:hidden; top:0; left:0; width:${widthMm}mm; height:${heightMm}mm;`;
    document.body.appendChild(probe);
    const rect = probe.getBoundingClientRect();
    probe.remove();
    return {
        widthMm,
        // 반올림 오차로 한 쪽이 두 장으로 쪼개지지 않도록 1px 여유를 둔다
        heightPx: Math.floor(rect.height) - 1,
        pxToMm: widthMm / rect.width
    };
}

// 페이지 나눔의 기준이 되는 '가장 안쪽 블록'(= 화면에서 한 줄, 표의 한 칸 등)
const PDF_BLOCK_SEL = 'div,p,h1,h2,h3,h4,h5,h6,li,td,th,blockquote,pre,figure,hr,img,table';
function collectPdfBlocks(root) {
    return Array.from(root.querySelectorAll(PDF_BLOCK_SEL))
        .filter(el => !el.querySelector(PDF_BLOCK_SEL));
}

/** 글 덩어리를 화면에 보이는 줄로 나눈다 (각 줄의 위·아래, 줄 사이는 가운데에서 가른다). 한 줄뿐이면 null */
function pdfLineBoxes(el, box) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = Array.from(range.getClientRects()).filter(r => r.height > 0).sort((a, b) => a.top - b.top);
    const lines = [];
    for (const r of rects) {
        const last = lines[lines.length - 1];
        // 한 줄 안의 여러 조각(굵은 글씨 등)은 세로로 절반 넘게 겹친다
        if (last && r.top < last.bottom - Math.min(r.height, last.bottom - last.top) / 2) last.bottom = Math.max(last.bottom, r.bottom);
        else lines.push({ top: r.top, bottom: r.bottom });
    }
    if (lines.length < 2) return null;
    for (let i = 1; i < lines.length; i++) {
        const mid = (lines[i - 1].bottom + lines[i].top) / 2;
        lines[i - 1].bottom = mid;
        lines[i].top = mid;
    }
    lines[0].top = box.top;
    lines[lines.length - 1].bottom = box.bottom;
    return lines;
}

/**
 * 각 페이지가 본문의 어느 높이에서 시작하는지 계산한다.
 * 블록의 시작점에서만 끊으므로 글자가 가로로 잘리는 일이 없다.
 * 한 페이지보다 큰 블록(아주 긴 표·큰 이미지)만 어쩔 수 없이 페이지 높이로 끊는다.
 */
function computePdfPageStarts(content, pageH) {
    const originTop = content.getBoundingClientRect().top;
    const total = content.offsetHeight;
    const starts = [0];
    let start = 0;

    const units = [];
    for (const el of collectPdfBlocks(content)) {
        const r = el.getBoundingClientRect();
        if (r.height <= 0) continue;
        // 긴 문단(한 덩어리로 붙여 넣은 글 등)은 통째로 넘기면 앞 장이 텅 비고, 한 장보다 길면 글자 가운데가 잘렸다.
        // 그래서 줄 단위로 끊는다. 표의 칸은 옆 칸과 함께 있어야 하므로 한 장보다 길 때만 줄로 끊는다.
        const isCell = /^(TD|TH)$/.test(el.tagName);
        const lines = r.height > (isCell ? pageH : pageH * 0.25) ? pdfLineBoxes(el, r) : null;
        if (lines) units.push(...lines); else units.push(r);
    }

    for (const r of units) {
        const top = r.top - originTop;
        const bottom = r.bottom - originTop;
        if (bottom <= start + pageH) continue;          // 현재 페이지 안에 들어간다
        if (top > start) { start = top; starts.push(start); }   // 이 블록부터 새 페이지
        while (bottom > start + pageH) {                 // 블록 자체가 페이지보다 크다
            start += pageH;
            starts.push(start);
        }
    }

    // (시작, 높이) 목록으로 변환하고 빈 페이지는 버린다
    const pages = [];
    for (let i = 0; i < starts.length; i++) {
        const end = (i + 1 < starts.length) ? starts[i + 1] : total;
        const height = Math.round(end - starts[i]);
        if (height > 1) pages.push({ start: starts[i], height });
    }
    return pages.length ? pages : [{ start: 0, height: Math.max(1, Math.round(total)) }];
}

// 한 번에 그리는 최대 높이(화면 px). 캡처 배율 2를 곱해도 캔버스 한계(약 16000px)에
// 넉넉히 못 미치도록 잡았다. 대략 5쪽 분량.
const PDF_SEGMENT_MAX_PX = 5000;

/**
 * 페이지들을 '한 번에 그릴 묶음'으로 나눈다 (묶음 하나 = 캡처 한 번).
 * 캡처 한 번의 고정 비용이 크므로 묶음 수를 되도록 줄인다.
 */
function groupPdfSegments(pages, maxPx) {
    const segments = [];
    let cur = null;
    for (const pg of pages) {
        if (cur && cur.height + pg.height <= maxPx) {
            cur.height += pg.height;
            cur.pages.push(pg);
        } else {
            cur = { start: pg.start, height: pg.height, pages: [pg] };
            segments.push(cur);
        }
    }
    return segments;
}

/**
 * 글 하나를 PDF 문서(jsPDF)로 만든다.
 *
 * 예전에는 글 전체를 '한 장의 거대한 그림'으로 그린 뒤 페이지 크기로 잘랐다.
 * 그래서 글이 길수록
 *  - 브라우저 캔버스 크기 한계(약 16000px)에 걸려 흐려지거나 빈 페이지가 생기고,
 *  - 메모리를 한꺼번에 많이 써서 여러 글을 연달아 만들 때 뒤쪽이 망가졌으며,
 *  - 자동 페이지 나눔이 페이지마다 요소를 밀어내 여백이 들쭉날쭉했다.
 * 이제는 페이지 경계를 먼저 계산해 두고, 5쪽씩 나눠 그린 뒤 그 경계에서 잘라 붙인다.
 * 글 길이와 상관없이 선명도가 같고, 페이지마다 깔끔하게 채워진다.
 */
async function renderEntryPdfDoc(entry, filename, onPage) {
    const opt = pdfBaseOptions(filename);
    const page = pdfPageMetrics();
    const { offscreen, content } = buildPdfContent(entry);

    try {
        // 인쇄 영역과 같은 폭의 틀에 본문을 넣고, 이 틀을 묶음 단위로 캡처한다.
        const viewport = document.createElement('div');
        viewport.style.cssText = `width:${page.widthMm}mm; overflow:hidden; background:#ffffff;`;
        offscreen.appendChild(viewport);
        viewport.appendChild(content);
        content.style.marginLeft = 'auto';
        content.style.marginRight = 'auto';

        await waitForPdfAssets(viewport);

        const pages = computePdfPageStarts(content, page.heightPx);
        const pxToMm = page.pxToMm;

        // 링크 위치는 본문을 밀기 전에 미리 재둔다 (페이지별로 직접 심는다)
        const originTop = content.getBoundingClientRect().top;
        const originLeft = viewport.getBoundingClientRect().left;
        const links = Array.from(content.querySelectorAll('a[href]')).map(a => {
            const r = a.getBoundingClientRect();
            return { url: a.href, top: r.top - originTop, left: r.left - originLeft, w: r.width, h: r.height };
        }).filter(l => l.w > 0 && l.h > 0 && l.url);

        // 글자만 있는 페이지는 PNG(무손실)가 JPEG보다 선명하면서 파일도 작다.
        // 사진이 걸친 페이지만 JPEG로 저장해 용량이 튀지 않게 한다.
        const imageBands = Array.from(content.querySelectorAll('img')).map(im => {
            const r = im.getBoundingClientRect();
            return { top: r.top - originTop, bottom: r.bottom - originTop };
        });
        const hasPhoto = (pg) => imageBands.some(b => b.bottom > pg.start && b.top < pg.start + pg.height);

        const slice = document.createElement('canvas');
        const sctx = slice.getContext('2d');
        let doc = null;
        let pageNo = 0;

        for (const seg of groupPdfSegments(pages, PDF_SEGMENT_MAX_PX)) {
            viewport.style.height = seg.height + 'px';
            content.style.marginTop = (-seg.start) + 'px';

            let canvas;
            if (!doc) {
                // 첫 캡처에서 PDF 문서까지 함께 받아 온다 (문서를 만들려고 따로 캡처하지 않는다).
                // html2pdf가 알아서 넣은 장들은 지우고, 아래에서 페이지 경계에 맞춰 다시 그린다.
                // 그 장들은 버릴 것이므로 최저 화질로 만들어 시간을 아낀다.
                const throwaway = Object.assign({}, opt, { image: { type: 'jpeg', quality: 0.1 } });
                const worker = html2pdf().set(throwaway).from(viewport);
                doc = await worker.toPdf().get('pdf');
                canvas = worker.prop.canvas;
                while (doc.internal.getNumberOfPages() > 0) doc.deletePage(1);
            } else {
                canvas = await html2pdf().set(opt).from(viewport).toCanvas().get('canvas');
            }

            // 캡처된 그림에서 세로 배율과 mm 환산값을 직접 구한다 (짐작하지 않는다)
            const vScale = canvas.height / seg.height;
            const mmPerPx = page.widthMm / canvas.width;

            for (const pg of seg.pages) {
                const sy = Math.round((pg.start - seg.start) * vScale);
                const sh = Math.min(Math.round(pg.height * vScale), canvas.height - sy);
                if (sh <= 0) continue;
                slice.width = canvas.width;
                slice.height = sh;
                sctx.fillStyle = '#ffffff';
                sctx.fillRect(0, 0, slice.width, sh);
                sctx.drawImage(canvas, 0, sy, canvas.width, sh, 0, 0, canvas.width, sh);

                const png = !hasPhoto(pg);
                const url = png ? slice.toDataURL('image/png')
                                : slice.toDataURL('image/jpeg', opt.image.quality);
                doc.addPage();
                // PNG는 압축을 지정해야 원본 크기로 들어가지 않는다
                doc.addImage(url, png ? 'PNG' : 'JPEG', PDF_MARGIN_MM, PDF_MARGIN_MM,
                             page.widthMm, sh * mmPerPx, undefined, png ? 'FAST' : undefined);
                pg.pageNo = ++pageNo;
                if (onPage) await onPage(pageNo, pages.length);
            }
            // 큰 캔버스를 바로 놓아준다 (여러 글을 연달아 만들 때 메모리가 몰리지 않도록)
            canvas.width = canvas.height = 0;
        }
        slice.width = slice.height = 0;

        links.forEach(l => {
            const pg = pages.find(p => p.pageNo && l.top >= p.start && l.top < p.start + p.height);
            if (!pg) return;
            doc.setPage(pg.pageNo);
            doc.link(PDF_MARGIN_MM + l.left * pxToMm, PDF_MARGIN_MM + (l.top - pg.start) * pxToMm,
                     l.w * pxToMm, l.h * pxToMm, { url: l.url });
        });
        doc.setPage(doc.internal.getNumberOfPages());
        return doc;
    } finally {
        offscreen.remove();
    }
}

/* ── PDF 저장 진행 표시 ──────────────────────────────────────────────
   한 개를 저장할 때는 아무 표시가 없어 잘 되고 있는지 알 수 없었다.
   이제 페이지 단위로 만들기 때문에 실제 진행률을 그대로 보여줄 수 있다. */
let pdfProgressShownAt = 0;

function showPdfProgress(title) {
    const box = getEl('pdf-progress');
    if (!box) return;
    pdfProgressShownAt = Date.now();
    getEl('pdf-progress-title').textContent = title;
    getEl('pdf-progress-detail').textContent = '준비하고 있습니다…';
    const fill = getEl('pdf-progress-fill');
    fill.classList.add('indeterminate');   // 전체 쪽 수를 알기 전까지
    fill.style.width = '';
    box.classList.remove('hidden');
}

function setPdfProgress(detail, done, total) {
    const box = getEl('pdf-progress');
    if (!box || box.classList.contains('hidden')) return;
    getEl('pdf-progress-detail').textContent = detail;
    const fill = getEl('pdf-progress-fill');
    if (total > 0) {
        fill.classList.remove('indeterminate');
        fill.style.width = Math.round(Math.min(1, done / total) * 100) + '%';
    }
}

// 짧은 글은 순식간에 끝나서, 바로 감추면 화면이 한 번 깜빡인 것처럼만 보인다.
// 최소한 잠깐은 남겨 두어 '저장됐다'는 신호로 읽히게 한다.
const PDF_PROGRESS_MIN_MS = 500;
async function hidePdfProgress() {
    const box = getEl('pdf-progress');
    if (!box || box.classList.contains('hidden')) return;
    const left = PDF_PROGRESS_MIN_MS - (Date.now() - pdfProgressShownAt);
    if (left > 0) await new Promise(r => setTimeout(r, left));
    box.classList.add('hidden');
}

// 진행 표시가 실제로 화면에 그려질 틈을 준다.
// (페이지를 그리는 동안은 자바스크립트가 화면을 붙잡고 있어, 양보하지 않으면
//  진행률이 끝날 때 한 번에 튀거나 아예 안 보인다)
function paintFrame() {
    return new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

// 파일명에 쓸 수 없는 문자 제거
function sanitizeFilename(name) {
    return String(name || '신앙일지').replace(/[\\/:*?"<>|]/g, '_').trim() || '신앙일지';
}

// 글 하나를 단일 PDF로 다운로드 (선택 모드의 1개 선택, 에디터 다운로드 버튼 공용). 성공 여부를 돌려준다.
export async function downloadEntryPdf(entry) {
    if (typeof html2pdf === 'undefined') {
        alert('PDF 모듈을 불러오지 못했습니다. 페이지를 새로고침한 뒤 다시 시도해주세요.');
        return false;
    }
    const filename = `${sanitizeFilename(entry.title)}.pdf`;
    showPdfProgress('PDF 만드는 중');
    try {
        await paintFrame();   // 진행 표시를 먼저 그린 뒤 무거운 작업 시작
        const doc = await renderEntryPdfDoc(entry, filename, async (done, total) => {
            setPdfProgress(`${done} / ${total}쪽`, done, total);
            await paintFrame();
        });
        setPdfProgress('파일로 저장하는 중…', 1, 1);
        await paintFrame();
        await doc.save(filename, { returnPromise: true });
        return true;
    } catch (err) {
        console.error('PDF 저장 실패', err);
        alert('PDF 저장에 실패했습니다. 잠시 후 다시 시도해주세요.');
        return false;
    } finally {
        await hidePdfProgress();
    }
}

// 선택한 글을 PDF로 다운로드.
// - 1개: 단일 PDF 파일
// - 여러 개: 각 글을 개별 PDF로 만들어 하나의 ZIP으로 압축 다운로드
export async function bulkDownloadPdf() {
    if (typeof html2pdf === 'undefined') {
        alert('PDF 모듈을 불러오지 못했습니다. 페이지를 새로고침한 뒤 다시 시도해주세요.');
        return;
    }
    const selected = getSelectedEntriesInOrder();
    if (selected.length === 0) return;

    if (selected.length > 1 && typeof JSZip === 'undefined') {
        alert('압축(ZIP) 모듈을 불러오지 못했습니다. 페이지를 새로고침한 뒤 다시 시도해주세요.');
        return;
    }

    const pdfBtn = getEl('bulk-pdf-btn');
    if (pdfBtn) {
        pdfBtn.dataset.busy = '1';
        pdfBtn.disabled = true;
        pdfBtn.innerHTML = `<i class="ph ph-spinner" style="animation:spin 1s linear infinite;"></i> 생성 중...`;
    }

    try {
        if (selected.length === 1) {
            // 단일 글: 그대로 PDF 다운로드 (에디터 다운로드와 동일한 스타일)
            // 실패했으면 선택을 그대로 두어 다시 시도할 수 있게 한다
            if (!(await downloadEntryPdf(selected[0]))) return;
        } else {
            // 여러 글: 각각 개별 PDF 생성 → ZIP으로 압축
            const zip = new JSZip();
            const pad = String(selected.length).length; // 정렬 유지를 위한 자리수
            const usedNames = new Set();
            const failedTitles = [];
            showPdfProgress(`PDF ${selected.length}개 만드는 중`);
            await paintFrame();
            for (let i = 0; i < selected.length; i++) {
                const entry = selected[i];
                if (pdfBtn) pdfBtn.innerHTML = `<i class="ph ph-spinner" style="animation:spin 1s linear infinite;"></i> 생성 중... (${i + 1}/${selected.length})`;
                // 한 글이 실패해도 이미 만들어진 나머지 PDF는 버리지 않고 ZIP에 포함
                try {
                    const label = `${i + 1} / ${selected.length}번째 글`;
                    setPdfProgress(label, i, selected.length);
                    await paintFrame();
                    const doc = await renderEntryPdfDoc(entry, 'entry.pdf', async (done, total) => {
                        // 전체 진행률은 '몇 번째 글까지 끝났는가'에 그 글의 진행도를 더해 계산한다
                        setPdfProgress(`${label} · ${done}/${total}쪽`, i + done / total, selected.length);
                        await paintFrame();
                    });
                    const blob = doc.output('blob');
                    // 다음 글로 넘어가기 전에 브라우저가 정리할 틈을 준다
                    // (연속 캡처로 메모리가 몰리면 뒤쪽 글이 흐릿하거나 비어 나온다)
                    await new Promise(r => setTimeout(r, 60));
                    // 목록 순서를 보존하고 동일 제목 충돌을 피하기 위해 번호를 접두어로 사용
                    const prefix = String(i + 1).padStart(pad, '0');
                    let name = `${prefix}_${sanitizeFilename(entry.title)}.pdf`;
                    while (usedNames.has(name)) name = `${prefix}_${sanitizeFilename(entry.title)}_${Math.random().toString(36).slice(2, 5)}.pdf`;
                    usedNames.add(name);
                    zip.file(name, blob);
                } catch (entryErr) {
                    console.error('개별 PDF 생성 실패:', entry.title, entryErr);
                    failedTitles.push(entry.title || '제목 없음');
                }
            }
            if (failedTitles.length === selected.length) throw new Error('모든 PDF 생성에 실패했습니다.');
            if (failedTitles.length > 0) {
                alert(`${failedTitles.length}개 글은 PDF 생성에 실패해 제외되었습니다:\n- ${failedTitles.join('\n- ')}`);
            }
            if (pdfBtn) pdfBtn.innerHTML = `<i class="ph ph-spinner" style="animation:spin 1s linear infinite;"></i> 압축 중...`;
            setPdfProgress('하나로 압축하는 중…', selected.length, selected.length);
            await paintFrame();
            const zipBlob = await zip.generateAsync({ type: 'blob' });
            const url = URL.createObjectURL(zipBlob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `신앙일지_${selected.length}개.zip`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            // 일부 브라우저(iOS Safari 등)는 다운로드를 비동기로 시작하므로 바로 해제하면 받기가 끊긴다
            setTimeout(() => URL.revokeObjectURL(url), 10000);
        }
        exitSelectMode();
    } catch (err) {
        console.error('PDF 저장 실패', err);
        alert('PDF 저장에 실패했습니다. 잠시 후 다시 시도해주세요.');
    } finally {
        await hidePdfProgress();
        if (pdfBtn) {
            delete pdfBtn.dataset.busy;
            pdfBtn.innerHTML = `<i class="ph ph-file-pdf"></i> PDF 저장`;
            updateBulkBar();
        }
    }
}
