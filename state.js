export const state = {
    entries: [],
    allCategories: [
        { id: 'cat_sermon', name: '설교' },
        { id: 'cat_meditation', name: '묵상' },
        { id: 'cat_prayer', name: '기도' },
        { id: 'cat_thanks', name: '감사' }
    ],
    categoryOrder: ['cat_sermon', 'cat_meditation', 'cat_prayer', 'cat_thanks'],
    currentCategory: 'cat_sermon',
    categoryUpdatedAt: new Date(0).toISOString(),
    // 영구 삭제한 주제/폴더의 id → 삭제시각. 배열에서 지우기만 하면 다른 기기와 병합할 때
    // 상대 쪽에 남아 있던 항목이 그대로 되돌아오므로, 삭제 사실 자체를 기록해 전파한다.
    purgedIds: {},
    allFolders: [],
    folderOrder: [],
    rootOrder: [],
    currentFolder: null,
    currentSortBy: 'created',
    currentSortOrder: 'desc',
    categorySorts: {},
    currentViewMode: 'default',
    isLoading: true,
    isEditMode: false,
    editingId: null,
    currentFontFamily: 'Pretendard',
    currentFontSize: 16, // 기본값 16
    activeColorMode: 'foreColor',
    currentUser: null,
    contextTargetId: null,
    contextCatId: null,
    contextFolderId: null,
    longPressTimer: null,
    ignoreClickUntil: 0,   // 길게 누른 뒤 따라오는 탭 하나를 '바깥 클릭'으로 보지 않을 때까지의 시각
    lastFocusedEdit: null,
    touchStartX: 0,
    touchEndX: 0,
    wheelDebounceTimer: null,
    autoSaveTimer: null,
    isSelectMode: false,
    keepSelectOnPop: false, // 선택 모드에서 연 창을 단추로 닫을 때, 뒤따르는 popstate가 선택까지 풀지 않게
    loginDismissed: false, // 로그인 창을 이번에 한 번 닫았는가 (닫은 뒤에는 다시 띄우지 않는다)
    ignorePopUntil: 0,     // 앱이 스스로 걷어 낸 뒤로가기 기록(선택 모드)의 popstate를 무시할 때까지의 시각
    selectedEntries: []
};

export function saveCategoriesToLocal() {
    const data = {
        categories: state.allCategories,
        order: state.categoryOrder,
        folders: state.allFolders,
        folderOrder: state.folderOrder,
        rootOrder: state.rootOrder,
        purgedIds: state.purgedIds || {},
        updatedAt: state.categoryUpdatedAt || new Date().toISOString()
    };
    try {
        localStorage.setItem('faithCatData', JSON.stringify(data));
    } catch (e) {
        // 저장공간 부족(quota) 등으로 저장이 실패해도 이후 로직(카테고리 변경 등)이 조용히 중단되지 않도록 방지
        console.error("카테고리 로컬 저장 실패", e);
    }
}

export function migrateRootOrder() {
    const topFolders = state.allFolders.filter(f => !f.parentFolderId);
    const orphanTopics = state.allCategories.filter(c => !c.folderId);
    const validIds = new Set([...topFolders.map(f => f.id), ...orphanTopics.map(c => c.id)]);
    const existing = (state.rootOrder || []).filter(id => validIds.has(id));
    const existingSet = new Set(existing);
    const appended = [];
    state.folderOrder.forEach(id => { if (validIds.has(id) && !existingSet.has(id)) { appended.push(id); existingSet.add(id); } });
    topFolders.forEach(f => { if (!existingSet.has(f.id)) { appended.push(f.id); existingSet.add(f.id); } });
    state.categoryOrder.forEach(id => { if (validIds.has(id) && !existingSet.has(id)) { appended.push(id); existingSet.add(id); } });
    orphanTopics.forEach(c => { if (!existingSet.has(c.id)) { appended.push(c.id); existingSet.add(c.id); } });
    state.rootOrder = [...existing, ...appended];
}

export function isReadOnlyView() {
    return state.currentViewMode === 'readOnly' || state.currentViewMode === 'book';
}

export function saveCategorySortsToLocal() {
    localStorage.setItem('faithCategorySorts', JSON.stringify(state.categorySorts));
}

export function loadCategorySortsFromLocal() {
    const raw = localStorage.getItem('faithCategorySorts');
    if (!raw) return;
    try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') state.categorySorts = parsed;
    } catch (e) {
        console.error("카테고리 정렬 설정 로드 실패", e);
    }
}

export function getCategorySort(catId) {
    const saved = state.categorySorts[catId];
    if (saved && saved.sortBy && saved.sortOrder) return { sortBy: saved.sortBy, sortOrder: saved.sortOrder };
    return { sortBy: 'created', sortOrder: 'desc' };
}

export function setCategorySort(catId, sortBy, sortOrder) {
    state.categorySorts[catId] = { sortBy, sortOrder };
    saveCategorySortsToLocal();
}

export function loadCategoriesFromLocal() {
    const localData = localStorage.getItem('faithCatData');
    if (localData) {
        try {
            const parsed = JSON.parse(localData);
            // 손상된 데이터로 비배열이 들어오면 이후 렌더링 전체가 깨지므로 배열 여부까지 검증
            if (Array.isArray(parsed.categories) && Array.isArray(parsed.order)) {
                // 배열 안의 개별 항목도 id를 가진 객체인지 확인해, 손상된 항목이 섞여 있어도
                // 이후 렌더링 단계(예: c.id/c.name 참조)에서 죽지 않도록 걸러낸다.
                const isValidItem = (item) => item && typeof item === 'object' && typeof item.id === 'string';
                state.allCategories = parsed.categories.filter(isValidItem);
                state.categoryOrder = parsed.order.filter(id => typeof id === 'string');
                state.allFolders = Array.isArray(parsed.folders) ? parsed.folders.filter(isValidItem) : [];
                state.folderOrder = Array.isArray(parsed.folderOrder) ? parsed.folderOrder.filter(id => typeof id === 'string') : [];
                state.rootOrder = Array.isArray(parsed.rootOrder) ? parsed.rootOrder.filter(id => typeof id === 'string') : [];
                state.purgedIds = (parsed.purgedIds && typeof parsed.purgedIds === 'object') ? parsed.purgedIds : {};
                state.categoryUpdatedAt = parsed.updatedAt || new Date(0).toISOString();
                migrateRootOrder();
                const exists = state.allCategories.find(c => c.id === state.currentCategory && !c.isDeleted);
                if (!exists) {
                    const firstAvailable = state.categoryOrder
                        .map(id => state.allCategories.find(c => c.id === id))
                        .find(c => c && !c.isDeleted)
                        || state.allCategories.find(c => !c.isDeleted);
                    if (firstAvailable) state.currentCategory = firstAvailable.id;
                }
            }
        } catch (e) {
            console.error("카테고리 로드 실패", e);
        }
    }
}
