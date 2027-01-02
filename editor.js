import { state } from './state.js';
import { saveEntry } from './data.js';
import { syncNow, syncSoon } from './drive.js';
import { openModal, hideTransientPopups } from './ui.js';
import { setupLinkPreservation, isSafeUrl } from './utils.js';
import { setCellText, recalcTable, recalcAll, applyFormula, clearFormula, buildRangeFormula, targetCellFor, columnLabel, buildGrid, parseNumber, formatResult, shiftFormulaRefs } from './formula.js';

let currentSelectedElement = null; 
let lastClickedCell = null; 
let selectionBox = null;
let resizeHandle = null;
let deleteBtn = null;
let resizeBtnGroup = null;
let cropBtn = null;
let imgFullscreenOverlay = null; // 이미지 전체화면 보기 오버레이
let autoSaveTimer = null;
let isTurningPage = false;    
let currentBookPageIndex = 0; 
let touchStartX = 0;
let touchStartY = 0;
let bookSwiping = false; // 책 편집 모드에서 가로 스와이프 판정 중
let lastBookColWidth = 0; // 마지막 책 레이아웃 시 컨테이너 폭 (키보드로 높이만 변한 경우 재배치 생략용)
let bookLayoutH = 0;        // 지금 쪽 나눔에 쓴 '보이는 높이' (자판이 떠 있어도 자판 없는 높이로 나눈다)
// 자판 살피기 — 자판은 글 칸에 포커스가 있을 때만 올라오므로, 그때 보이는 높이가 크게 줄면 자판으로 본다
let fullVisibleH = 0;       // 자판이 없을 때 보이는 높이 (화면 폭이 바뀌면 새로 잰다)
let fullVisibleW = 0;       // fullVisibleH를 잰 화면 폭
let kbdUp = false;          // 자판이 떠 있는가 (내려가는 동안에도 다 내려갈 때까지는 떠 있는 것으로 본다)
let kbdLearnTimer = null;   // 자판 높이를 기억해 두는 타이머
let kbdSafetyTimer = null;  // 포커스 없이 '자판이 떠 있다'로 남지 않게 되짚는 타이머
// 책 편집에서 자판이 올라오면 쪽을 다시 나누지 않고, 커서 줄이 자판에 가리지 않게 본문만 위로 올린다
let bookLift = 0;           // 본문을 위로 올린 만큼(px)
let bookLiftPredict = null; // 자판이 다 올라오기 전에 미리 올려 둔 경우 { bottom, until }
let bookLiftSettle = false; // 미리 올려 둔 뒤 자판이 실제로 올라오면, 꼭 필요한 만큼으로 다시 맞춘다
let bookPanning = false;    // 자판이 떠 있을 때 본문을 위아래로 끌어 가려진 줄을 보는 중
let bookPanStartLift = 0;
let bookTouchStartMs = 0;
let bookPinPage = -1;       // 탭한 시점에 보이던 페이지 (캐럿 좌표 대신 이 페이지를 고정)
let bookPinActive = false;  // 탭/페이지이동 후 현재 페이지를 고정(브라우저 자동 스크롤 무시). 타이핑 시작 시 해제
let lastBookTouchTime = 0;  // 마지막 책 모드 터치 시각 (터치로 발생하는 에뮬레이트 mousedown 무시용)
let bookFollowRange = null; // 책 편집에서 책 읽기로 돌아올 때 보던 글자 자리 — 자판이 내려가 쪽이 다시 나뉘어도 이 글자가 든 쪽을 보여 준다
let bookTopRange = null;    // 지금 쪽의 첫 글자 자리 — 화면을 돌리면 이미 줄이 다시 나뉜 뒤라 그때는 알 수 없어 미리 적어 둔다
let bookTopTimer = null;
let bookTopHold = '';        // 화면을 돌려 연 쪽('쪽:폭') — 이 쪽에 머무는 동안은 적어 둔 자리를 바꾸지 않는다
let wheelLockTimer = null;    

let selectionStartCell = null;
let modifierCellPick = false;   // Shift·Ctrl(⌘) 클릭으로 칸을 골랐는가
let isSelectingCells = false;
let mobileLongPressTimer = null;

let isColDragging = false;
let resizeCols = [];        // 끌기 시작할 때 폭을 고정해 둔 첫 행의 칸들
let resizeHeadCell = null;  // 끄는 선의 왼쪽 열 (첫 행 기준)
let resizeNextCell = null;  // 끄는 선의 오른쪽 열
let startNextW = 0;
let isRowDragging = false;
let resizeTargetTd = null;
let startX, startY, startW, startH;

let savedRange = null; // 표 삽입 시 커서 위치 저장용
let lastEditorRange = null; // 본문 안에 있던 마지막 커서 자리 (도구 버튼을 누르면 휴대폰에서 커서가 사라지기 때문)
let imageInsertRange = null; // 이미지를 넣을 자리 (사진 고르기·자르기 창을 오가는 동안 기억해 둔다)
let lastLocalEditTime = 0; // 마지막 로컬 편집 시간 (동기화 충돌 방지)

let undoStack = [];
let redoStack = [];
const MAX_HISTORY = 100;
const MAX_HISTORY_CHARS = 30000000; // 스냅샷 총 문자 수 상한 (대용량 이미지로 인한 메모리 과다 방지)
let startTableFontSize = 16;

// Undo/Redo 시스템을 위한 상태
let lastInputTime = 0;
let lastInputType = '';
let isComposing = false;  // IME 조합 중 여부
let pendingSnapshot = null;  // 보류 중인 스냅샷
const TYPING_GROUP_DELAY = 500;  // 타이핑 그룹핑 딜레이 (ms)
const WORD_BREAK_CHARS = [' ', '\n', '\t', '.', ',', '!', '?', ';', ':', '(', ')', '[', ']', '{', '}', '"', "'"];

/**
 * 현재 에디터 상태의 스냅샷 생성 (커서 위치 포함)
 */
function createSnapshot() {
    const editorBody = document.getElementById('editor-body');
    const editTitle = document.getElementById('edit-title');
    const editSubtitle = document.getElementById('edit-subtitle');
    if (!editorBody) return null;
    
    const selection = window.getSelection();
    let cursorInfo = null;
    
    if (selection.rangeCount > 0) {
        const range = selection.getRangeAt(0);
        cursorInfo = {
            startPath: getNodePath(editorBody, range.startContainer),
            startOffset: range.startOffset,
            endPath: getNodePath(editorBody, range.endContainer),
            endOffset: range.endOffset,
            isCollapsed: range.collapsed
        };
    }
    
    return {
        body: editorBody.innerHTML,
        title: editTitle?.value || '',
        subtitle: editSubtitle?.value || '',
        fontFamily: state.currentFontFamily,
        fontSize: state.currentFontSize,
        cursor: cursorInfo,
        timestamp: Date.now()
    };
}

/**
 * 스냅샷에서 에디터 상태 복원
 */
function restoreSnapshot(snapshot) {
    if (!snapshot) return;
    
    const editorBody = document.getElementById('editor-body');
    const editTitle = document.getElementById('edit-title');
    const editSubtitle = document.getElementById('edit-subtitle');
    if (!editorBody) return;
    
    // 내용 복원
    editorBody.innerHTML = snapshot.body;
    // 책 모드에서 찍어 둔 본문을 보통 편집에서 되살리면 사진에 책 쪽 크기가 남아, 그 뒤 바꾼 사진 크기가 저장되지 않았다
    if (state.currentViewMode !== 'book' && state.currentViewMode !== 'book-edit' && editorBody.querySelector('[data-book-orig-width]')) {
        editorBody.innerHTML = getCleanBodyHtml(editorBody);
    }
    if (snapshot.fontFamily && (snapshot.fontFamily !== state.currentFontFamily || snapshot.fontSize !== state.currentFontSize)) {
        applyFontStyle(snapshot.fontFamily, snapshot.fontSize);
        const sizeInput = document.getElementById('font-size-input'), fontSelect = document.getElementById('font-selector');
        if (sizeInput) sizeInput.value = snapshot.fontSize;
        if (fontSelect) fontSelect.value = snapshot.fontFamily;
    }
    // 본문을 통째로 바꿨으니 전에 고른 사진·표는 이제 없다 — 그 둘레에 떠 있던 표 도구·사진 상자도 닫는다
    lastClickedCell = null;
    hideSelection();
    if (editTitle) editTitle.value = snapshot.title;
    if (editSubtitle) editSubtitle.value = snapshot.subtitle;
    // 책 보기(편집)에서 되돌리면, 책 모드에 들어오기 전에 찍어 둔 본문이 돌아올 수 있다.
    // 그 사진들은 책 쪽 크기도, 원래 크기 기록(data-book-*)도 없어 쪽 밖으로 넘치고,
    // 책 모드를 나갈 때 크기가 지워졌다. 책 쪽 배치를 다시 해 둔다.
    if (state.currentViewMode === 'book' || state.currentViewMode === 'book-edit') {
        try { updateBookLayout(); updateBookNav(); } catch (e) { console.error('되돌리기 뒤 책 배치 실패:', e); }
    }
    
    // 커서 위치 복원
    if (snapshot.cursor) {
        try {
            const selection = window.getSelection();
            const range = document.createRange();
            
            const startNode = getNodeFromPath(editorBody, snapshot.cursor.startPath);
            const endNode = getNodeFromPath(editorBody, snapshot.cursor.endPath);
            
            if (startNode && endNode) {
                const startOffset = Math.min(snapshot.cursor.startOffset, getMaxOffset(startNode));
                const endOffset = Math.min(snapshot.cursor.endOffset, getMaxOffset(endNode));
                
                range.setStart(startNode, startOffset);
                range.setEnd(endNode, endOffset);
                
                selection.removeAllRanges();
                selection.addRange(range);
            }
        } catch (e) {
            // 커서 복원 실패 시 에디터 끝으로 이동
            editorBody.focus();
            const range = document.createRange();
            range.selectNodeContents(editorBody);
            range.collapse(false);
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
        }
    }
}

/**
 * 노드의 경로 배열 생성 (루트부터 해당 노드까지의 인덱스 배열)
 */
function getNodePath(root, node) {
    const path = [];
    let current = node;
    
    while (current && current !== root) {
        const parent = current.parentNode;
        if (!parent) break;
        
        const index = Array.from(parent.childNodes).indexOf(current);
        path.unshift(index);
        current = parent;
    }
    
    return path;
}

/**
 * 경로 배열로부터 노드 찾기
 */
function getNodeFromPath(root, path) {
    if (!path || path.length === 0) return root;
    
    let current = root;
    for (const index of path) {
        if (!current.childNodes || index >= current.childNodes.length) {
            return null;
        }
        current = current.childNodes[index];
    }
    return current;
}

/**
 * 노드의 최대 오프셋 값
 */
function getMaxOffset(node) {
    if (node.nodeType === Node.TEXT_NODE) {
        return node.textContent.length;
    }
    return node.childNodes.length;
}

/**
 * 히스토리에 스냅샷 추가 (중복 방지)
 */
function pushToHistory(snapshot) {
    if (!snapshot) return;

    // 마지막 스냅샷과 동일하면 추가하지 않음
    // (대용량 본문은 길이부터 비교해, 타이핑으로 길이가 달라진 일반적인 경우 전체 문자열 비교를 건너뜀)
    if (undoStack.length > 0) {
        const last = undoStack[undoStack.length - 1];
        if (last.title === snapshot.title &&
            last.subtitle === snapshot.subtitle &&
            last.fontFamily === snapshot.fontFamily && last.fontSize === snapshot.fontSize &&
            (last.body || '').length === (snapshot.body || '').length &&
            last.body === snapshot.body) {
            return;
        }
    }

    undoStack.push(snapshot);
    if (undoStack.length > MAX_HISTORY) {
        undoStack.shift();
    }
    let totalChars = undoStack.reduce((sum, s) => sum + (s.body ? s.body.length : 0), 0);
    while (totalChars > MAX_HISTORY_CHARS && undoStack.length > 1) {
        totalChars -= (undoStack.shift().body || '').length;
    }

    // 새로운 변경이 발생하면 redo 스택 초기화
    redoStack = [];
}

/**
 * 변경 전에 호출하여 현재 상태를 저장
 */
function saveBeforeChange(actionType = 'unknown') {
    const snapshot = createSnapshot();
    if (snapshot) {
        pushToHistory(snapshot);
    }
    lastInputType = actionType;
    lastLocalEditTime = Date.now();
}

/** 맞춤법 고치기처럼 프로그램이 글을 고치기 직전에 부른다 — 되돌리기 한 번으로 돌아갈 자리를 남긴다 */
export function markEditPoint(actionType = 'replace') {
    saveBeforeChange(actionType);
}

/** 프로그램이 글을 고친 뒤에 부른다 — 자동 저장하고, 책 보기라면 쪽을 다시 나눈다 */
export function afterProgrammaticEdit() {
    triggerAutoSave();
    if (state.currentViewMode === 'book' || state.currentViewMode === 'book-edit') { updateBookLayout(); updateBookNav(); }
}

/**
 * 현재 커서 위치를 저장 (표 삽입 등 모달 열기 전에 호출)
 */
export function saveCurrentSelection() {
    const selection = window.getSelection();
    if (selection.rangeCount > 0) {
        savedRange = selection.getRangeAt(0).cloneRange();
    }
}

/**
 * Undo 실행
 */
/** 두 스냅샷의 내용(제목·부제·본문)이 같은가 — 커서 위치·시각은 따지지 않는다 */
function sameSnapshotContent(a, b) {
    if (!a || !b) return false;
    return a.title === b.title && a.subtitle === b.subtitle
        && a.fontFamily === b.fontFamily && a.fontSize === b.fontSize
        && (a.body || '').length === (b.body || '').length && a.body === b.body;
}

function performUndo() {
    const editorBody = document.getElementById('editor-body');
    if (!editorBody) return false;

    const currentSnapshot = createSnapshot();

    // 지금 화면과 똑같은 스냅샷은 되돌려도 눈에 보이는 변화가 없어 "먹통"처럼 느껴진다.
    // (예: 표를 고친 뒤 제목 칸을 누르면 그 시점 상태가 한 번 더 쌓인다)
    // 그런 단계는 건너뛰고 실제로 달라지는 지점까지 간다.
    while (undoStack.length > 0 && sameSnapshotContent(undoStack[undoStack.length - 1], currentSnapshot)) {
        undoStack.pop();
    }
    if (undoStack.length === 0) return false;

    // 현재 상태를 redo 스택에 저장
    if (currentSnapshot) {
        redoStack.push(currentSnapshot);
    }

    // 이전 상태 복원
    const prevSnapshot = undoStack.pop();
    restoreSnapshot(prevSnapshot);

    return true;
}

/**
 * Redo 실행
 */
function performRedo() {
    const editorBody = document.getElementById('editor-body');
    if (!editorBody) return false;
    
    const currentSnapshot = createSnapshot();
    // 되돌리기와 같은 이유로, 지금과 똑같은 단계는 건너뛴다
    while (redoStack.length > 0 && sameSnapshotContent(redoStack[redoStack.length - 1], currentSnapshot)) {
        redoStack.pop();
    }
    if (redoStack.length === 0) return false;

    // 현재 상태를 undo 스택에 저장
    if (currentSnapshot) {
        undoStack.push(currentSnapshot);
    }
    
    // 다음 상태 복원
    const nextSnapshot = redoStack.pop();
    restoreSnapshot(nextSnapshot);
    
    return true;
}

/**
 * 히스토리 초기화
 */
function clearHistory() {
    undoStack = [];
    redoStack = [];
    lastInputTime = 0;
    lastInputType = '';
    pendingSnapshot = null;
}

/**
 * 초기 상태 저장 (에디터 열 때 호출)
 */
function saveInitialState() {
    clearHistory();
    const snapshot = createSnapshot();
    if (snapshot) {
        undoStack.push(snapshot);
    }
}

// 지금 편집 중인 내용을 저장해도 되는 상황인가.
// 에디터가 이미 닫힌 뒤(뒤로가기 등)에 뒤늦게 저장하면, 닫은 직후 삭제한 글이
// 자동저장으로 되살아난다.
function canSaveEditorNow() {
    const editBody = document.getElementById('editor-body');
    if (!editBody) return false;
    // 공유 링크로 연 남의 글은 편집 모드로 바꿔도 내 일지에 저장하지 않는다
    if (state.isShareView) return false;
    if (state.currentViewMode !== 'default' && state.currentViewMode !== 'book-edit') return false;
    const writeModal = document.getElementById('write-modal');
    if (writeModal && writeModal.classList.contains('hidden')) return false;
    return true;
}

export async function triggerAutoSave() {
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(async () => {
        autoSaveTimer = null;
        if (!canSaveEditorNow()) return;
        try {
            await saveEntry(); // 로컬에는 즉시 저장
            if (window.gapi && gapi.client && gapi.client.getToken()) syncSoon(); // 클라우드 업로드는 묶어서 전송
        } catch (err) {
            console.error('자동 저장 실패:', err);
        }
    }, 2000);
}

/** 아직 저장되지 않은(자동 저장을 기다리는) 편집이 있나 — 동기화가 편집 중인 글을 바꿔도 되는지 볼 때 쓴다 */
export function hasPendingEdit() {
    return !!autoSaveTimer;
}

/**
 * 대기 중인 자동저장을 지금 반영한다. 탭을 전환하거나 닫기 직전에 부른다.
 *
 * 이걸 빼먹으면 그 순간 올라가는 내용에 '마지막에 친 글자'가 통째로 빠진다.
 * 클라우드로 보내기 전에 반드시 로컬 저장을 먼저 비워야 한다는 뜻이다.
 *
 * saveEntry()는 async지만 본문에 await가 없어 state 반영은 동기적으로 끝난다.
 * 그래서 탭이 닫히는 순간(pagehide)에도 반환을 기다리지 않고 곧바로
 * 업로드를 시작할 수 있다.
 */
export function flushPendingEdit() {
    if (!autoSaveTimer) return Promise.resolve(false);
    clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
    if (!canSaveEditorNow()) return Promise.resolve(false);
    return saveEntry().then(() => true).catch(err => {
        console.error('자동 저장 실패:', err);
        return false;
    });
}

/* --- 책 모드 관련 핸들러 --- */
function isBookNavMode() { return state.currentViewMode === 'book' || state.currentViewMode === 'book-edit'; }
function handleBookWheel(e) {
    if (!isBookNavMode()) return;
    // 가로 스크롤 의도면 그대로, 세로 휠도 페이지 이동으로 변환 (페이지뷰는 세로 스크롤이 없음)
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    e.preventDefault(); e.stopPropagation();
    if (wheelLockTimer) clearTimeout(wheelLockTimer);
    if (!isTurningPage && Math.abs(delta) > 20) {
        turnPage(delta > 0 ? 1 : -1);
        isTurningPage = true;
    }
    wheelLockTimer = setTimeout(() => { isTurningPage = false; wheelLockTimer = null; }, 500);
}
function handleBookTouchStart(e) {
    if (!isBookNavMode()) return;
    touchStartX = e.changedTouches[0].screenX;
    touchStartY = e.changedTouches[0].screenY;
    bookSwiping = false;
    bookPanning = false;
    bookPanStartLift = bookLift;
    bookTouchStartMs = Date.now();
    // 탭 직전(아직 스크롤 안 됨)에 보이던 페이지를 기록해 둔다 (캐럿 좌표에 의존하지 않음)
    const container = document.getElementById('editor-container');
    if (container) {
        const stride = Math.floor(container.clientWidth);
        if (stride > 0) bookPinPage = Math.round(container.scrollLeft / stride);
    }
}
function handleBookTouchMove(e) {
    if (!isBookNavMode()) return;
    if (state.currentViewMode === 'book') { e.preventDefault(); return; } // 읽기 책 모드: 항상 페이지 제스처
    // 책 편집 모드: 가로 이동이 뚜렷하면 스와이프로 간주(편집/텍스트 선택 방해 방지)
    const dx = e.changedTouches[0].screenX - touchStartX;
    const dy = e.changedTouches[0].screenY - touchStartY;
    // 자판이 떠 있을 때 위아래로 끌면 본문을 올리고 내려, 자판에 가려진 줄을 볼 수 있게 한다.
    // (길게 누른 뒤 끄는 것은 글 고르기이므로 손대지 않는다)
    if (!bookSwiping && !bookPanning && kbdUp && Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)
        && Date.now() - bookTouchStartMs < 400 && bookLiftRange() > 0) {
        bookPanning = true;
    }
    if (bookPanning) {
        e.preventDefault();
        applyBookLift(Math.max(0, Math.min(bookLiftRange(), bookPanStartLift - dy)), false);
        return;
    }
    if (!bookSwiping && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
        bookSwiping = true;
        // 모바일 contenteditable에서 가로 드래그로 시작된 텍스트 선택을 적극 해제
        const sel = window.getSelection && window.getSelection();
        if (sel && sel.removeAllRanges) sel.removeAllRanges();
    }
    if (bookSwiping) {
        e.preventDefault(); // 스와이프 중 캐럿 이동/선택 억제
        const sel = window.getSelection && window.getSelection();
        if (sel && sel.removeAllRanges) sel.removeAllRanges();
    }
}
function handleBookTouchEnd(e) {
    if (!isBookNavMode() || isTurningPage) return;
    if (bookPanning) {   // 위아래로 끌어 본문을 옮긴 것 — 커서는 그대로 둔다
        bookPanning = false;
        lastBookTouchTime = Date.now();
        return;
    }
    const diffX = touchStartX - e.changedTouches[0].screenX;
    const diffY = touchStartY - e.changedTouches[0].screenY;
    // 책 편집 모드에서는 가로 우세 스와이프만 페이지 이동 (탭/세로 이동은 편집으로 둠)
    const horizontalDominant = Math.abs(diffX) > Math.abs(diffY);
    if (Math.abs(diffX) > 40 && (state.currentViewMode === 'book' || (bookSwiping && horizontalDominant))) {
        // 스와이프로 잡혔던 선택을 정리하고 페이지 이동
        const sel = window.getSelection && window.getSelection();
        if (sel && sel.removeAllRanges) sel.removeAllRanges();
        turnPage(diffX > 0 ? 1 : -1);
        isTurningPage = true; setTimeout(() => isTurningPage = false, 300);
        bookSwiping = false;
        lastBookTouchTime = Date.now();
        return;
    }
    bookSwiping = false;
    lastBookTouchTime = Date.now();
    // 탭(스와이프 아님): 탭한 시점에 보이던 페이지를 고정 → 브라우저가 캐럿을 보이려 다른 페이지로(또는
    // 세로로) 스크롤해도 그 자리(탭한 화면)를 유지. 타이핑을 시작하면 해제된다. (캐럿 좌표 부정확해도 안전)
    if (state.currentViewMode === 'book-edit' && bookPinPage >= 0) {
        currentBookPageIndex = bookPinPage;
        bookPinActive = true;
        const container = document.getElementById('editor-container');
        if (container) { container.scrollLeft = bookPinPage * Math.floor(container.clientWidth); container.scrollTop = 0; }
        updateBookNav();
    }
    if (state.currentViewMode === 'book-edit') {
        // 누른 줄이 곧 올라올 자판에 가릴 자리면, 자판과 함께 미리 올려 둔다
        predictBookLiftForTap(e);
        // 커서가 옮겨 간 뒤(브라우저가 누른 자리에 커서를 놓은 뒤) 가리지 않는지 한 번 더 본다
        setTimeout(() => { if (state.currentViewMode === 'book-edit' && !bookPanning) updateBookLift(); }, 80);
    }
}
function handleBookResize() {
    if (state.currentViewMode !== 'book' && state.currentViewMode !== 'book-edit') return;
    const container = document.getElementById('editor-container');
    // 화면 틀을 먼저 '지금 보이는 영역'에 맞춘다 (이걸 해야 이후 측정값이 정확하다)
    syncBookViewportFrame();
    if (!container) return;
    // 폭이 바뀌면(회전/화면 변화) 반드시 재배치해야 컬럼 폭과 스크롤 보폭이 어긋나지 않는다.
    const widthChanged = container.clientWidth !== lastBookColWidth;
    // 자판이 떠 있으면 getBookLayoutHeight()는 자판 없는 높이를 돌려준다 → 자판 때문에는 쪽을 다시 나누지 않는다.
    // 예전에는 자판이 올라올 때마다 짧아진 높이로 쪽을 다시 나눠(7쪽 → 16쪽) 누른 줄이 엉뚱한 쪽·자리로 옮겨 갔고,
    // 자판이 내려가면 또 다시 나눠 글이 두 번씩 출렁였다.
    const dh = Math.abs(getBookLayoutHeight() - bookLayoutH);
    // 책 편집 중 주소창 같은 자잘한 높이 변화도 쪽을 그대로 둔다 (다시 나누면 오히려 튄다)
    const keepPages = !widthChanged && (dh < 2 || (state.currentViewMode === 'book-edit' && dh < 100));
    if (keepPages) {
        container.scrollLeft = currentBookPageIndex * Math.floor(container.clientWidth);
        container.scrollTop = 0;
        updateBookLift();
        updateBookNav();
        return;
    }
    // 쪽을 다시 나눈다(화면을 돌렸거나, 자판 말고 다른 까닭으로 높이가 바뀌었다) — 보던 글자가 든 쪽을 다시 연다.
    // 예전에는 쪽 번호만 지켜서 다시 나눈 뒤 엉뚱한 글이 보였다.
    // 폭이 바뀐 때는 브라우저가 벌써 줄을 다시 나눴으므로, 미리 적어 둔 자리를 쓴다 (예전에는 돌릴 때마다 엉뚱한 쪽이 열렸다)
    const top = widthChanged && bookTopRange && document.getElementById('editor-body')?.contains(bookTopRange.startContainer)
        && bookTopRange.startContainer.id !== 'editor-body' ? bookTopRange : null;
    const anchor = bookFollowRange || top || captureBookFollowRange();
    updateBookLayout();
    const page = bookPageOfRange(anchor);
    if (page >= 0) currentBookPageIndex = page;
    const stride = Math.floor(container.clientWidth);
    if (stride > 0) {
        currentBookPageIndex = Math.min(currentBookPageIndex, getBookPageCount(container, stride) - 1);
        container.scrollLeft = currentBookPageIndex * stride;
    }
    container.scrollTop = 0;
    updateBookLift({ fromZero: true });
    if (top) bookTopHold = `${currentBookPageIndex}:${container.clientWidth}`;
    updateBookNav();   // 돌렸다가 되돌려도 처음 보던 자리로 오게, 적어 둔 자리는 쪽을 넘길 때까지 그대로 둔다 (bookTopHold)
}

/** 지금 쪽의 첫 글자 자리를 잠시 뒤 적어 둔다 (연달아 불러도 한 번만) */
function noteBookTopSoon() {
    clearTimeout(bookTopTimer);
    bookTopTimer = setTimeout(() => {
        const container = document.getElementById('editor-container');
        if (!container || !isBookNavMode() || container.clientWidth !== lastBookColWidth) return;
        if (bookTopHold === `${currentBookPageIndex}:${container.clientWidth}` && bookTopRange && bookTopRange.startContainer.isConnected) return;
        bookTopHold = '';
        bookTopRange = bookPageTopRange();
    }, 250);
}

// 커서(접힌 Range)의 위치 사각형을 안전하게 구한다.
// range.getBoundingClientRect()가 zero-rect를 돌려주는 경우(빈 새 줄 등)에도
// 부모 요소의 rect로 폴백하면, 다중 컬럼/큰 컨테이너의 좌상단(rect.left=0,
// rect.top=0)으로 잘못 판단해 페이지가 처음으로 튕기는 문제가 생긴다.
// 따라서 인접한 자식/형제 노드의 rect로 좁혀서 보정하고, 그래도 신뢰할 수 없으면
// null을 돌려 호출 측에서 스크롤을 건너뛰도록 한다.
function getCaretRect(editBody) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    if (editBody && !editBody.contains(range.startContainer)) return null;
    return getCollapsedRangeRect(range);
}

// Range의 시작 자리(접힌 커서 자리)의 사각형 — 위 getCaretRect의 보정 방식 그대로 (못 재면 null)
function getCollapsedRangeRect(range) {
    const r = range.cloneRange(); r.collapse(true);
    const isValid = (rc) => rc && (rc.width !== 0 || rc.height !== 0 || rc.left !== 0 || rc.top !== 0);
    let rect = r.getBoundingClientRect();
    if (isValid(rect)) return rect;
    const node = r.startContainer;
    const offset = r.startOffset;
    const rectAtStart = (rc) => ({ left: rc.left, right: rc.left, top: rc.top, bottom: rc.bottom, width: 0, height: rc.height, x: rc.left, y: rc.top });
    const rectAtEnd = (rc) => ({ left: rc.right, right: rc.right, top: rc.top, bottom: rc.bottom, width: 0, height: rc.height, x: rc.right, y: rc.top });
    if (node.nodeType === Node.TEXT_NODE && node.length > 0) {
        const r2 = document.createRange();
        if (offset > 0) {
            r2.setStart(node, offset - 1); r2.setEnd(node, offset);
            const rc = r2.getBoundingClientRect();
            if (isValid(rc)) return rectAtEnd(rc);
        }
        if (offset < node.length) {
            r2.setStart(node, offset); r2.setEnd(node, offset + 1);
            const rc = r2.getBoundingClientRect();
            if (isValid(rc)) return rectAtStart(rc);
        }
    } else if (node.nodeType === Node.ELEMENT_NODE) {
        const children = node.childNodes;
        if (offset < children.length) {
            const child = children[offset];
            if (child.nodeType === Node.ELEMENT_NODE) {
                const rc = child.getBoundingClientRect();
                if (isValid(rc)) return rectAtStart(rc);
            } else if (child.nodeType === Node.TEXT_NODE && child.length > 0) {
                const r2 = document.createRange();
                r2.setStart(child, 0); r2.setEnd(child, 1);
                const rc = r2.getBoundingClientRect();
                if (isValid(rc)) return rectAtStart(rc);
            }
        }
        if (offset > 0 && offset <= children.length) {
            const child = children[offset - 1];
            if (child.nodeType === Node.ELEMENT_NODE) {
                const rc = child.getBoundingClientRect();
                if (isValid(rc)) return rectAtEnd(rc);
            } else if (child.nodeType === Node.TEXT_NODE && child.length > 0) {
                const r2 = document.createRange();
                r2.setStart(child, child.length - 1); r2.setEnd(child, child.length);
                const rc = r2.getBoundingClientRect();
                if (isValid(rc)) return rectAtEnd(rc);
            }
        }
    }
    return null;
}

// 신앙일지는 FAITHS 안의 틀(iframe)에 들어가 열리기도 한다.
// 이때 자판이 올라오면 밀리는 것은 바깥 FAITHS 화면이고, 이 창의 visualViewport는 그대로라
// 이 창만 보아서는 화면이 밀린 줄 몰랐다 (그래서 도구 막대가 위로 밀려 사라졌다).
// 같은 출처(csy870617.github.io)라 바깥 창의 visualViewport를 직접 읽을 수 있다.
function parentVisualViewport() {
    try {
        if (window.parent !== window && window.frameElement && window.parent.visualViewport) return window.parent.visualViewport;
    } catch (e) { /* 다른 출처의 틀이면 읽을 수 없다 */ }
    return null;
}

/** 보이는 영역이 바뀌면 알려 주는 대상들 — 이 창, 그리고 틀 안이면 바깥 창 */
function visibleAreaTargets() {
    const list = [];
    if (window.visualViewport) list.push(window.visualViewport);
    const p = parentVisualViewport();
    if (p) list.push(p);
    return list;
}

/**
 * 지금 화면에 실제로 보이는 영역 (이 창의 좌표, { top, height })
 * 이 창의 visualViewport와, 틀 안이면 바깥 창에서 보이는 영역 가운데 겹치는 부분이다.
 */
function getVisibleArea() {
    const vv = window.visualViewport;
    let top = vv ? vv.offsetTop : 0;
    let bottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
    const pvv = parentVisualViewport();
    if (pvv) {
        try {
            const r = window.frameElement.getBoundingClientRect();   // 바깥 창에서 이 틀의 자리
            top = Math.max(top, pvv.offsetTop - r.top);
            bottom = Math.min(bottom, pvv.offsetTop + pvv.height - r.top);
        } catch (e) { /* 못 읽으면 이 창 기준으로 */ }
    }
    top = Math.max(0, top);
    bottom = Math.min(window.innerHeight, bottom);
    return { top, height: Math.max(0, bottom - top) };
}

function scrollCaretIntoDefaultView() {
    const editBody = document.getElementById('editor-body');
    if (!editBody) return;
    const rect = getCaretRect(editBody);
    if (!rect) return;
    // 실제로 보이는 영역에서 커서가 가려지면 최소한만 스크롤
    const area = getVisibleArea();
    const visibleTop = area.top;
    const visibleBottom = area.top + area.height;
    const margin = 24;
    let dy = 0;
    if (rect.bottom > visibleBottom - margin) dy = rect.bottom - (visibleBottom - margin);
    else if (rect.top < visibleTop + margin) dy = rect.top - (visibleTop + margin);
    if (dy === 0) return;
    // 스크롤이 가능한 가장 가까운 조상 컨테이너를 찾아 스크롤
    let el = editBody;
    while (el && el !== document.body) {
        const cs = getComputedStyle(el);
        const oy = cs.overflowY;
        if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) {
            el.scrollTop += dy;
            return;
        }
        el = el.parentElement;
    }
    window.scrollBy(0, dy);
}

// 책 모드 총 페이지 수. 네 곳(페이지 넘김·점프·내비·커서 추적)에서 각자 계산하다
// 서로 어긋나던 것을 통일. 컬럼 레이아웃의 서브픽셀 반올림으로 scrollWidth가
// stride 배수보다 1~2px 크게 나와 빈 마지막 페이지가 생기지 않도록 5% 여유를 두고 올림.
function getBookPageCount(container, stride) {
    if (!container || stride <= 0) return 1;
    return Math.max(1, Math.ceil(container.scrollWidth / stride - 0.05));
}

/** 글자 자리(Range)가 놓인 책 쪽 번호 (본문 밖이거나 못 재면 -1) */
function bookPageOfRange(range) {
    const container = document.getElementById('editor-container');
    const body = document.getElementById('editor-body');
    const stride = container ? Math.floor(container.clientWidth) : 0;
    if (!range || !body || stride <= 0 || !body.contains(range.startContainer)) return -1;
    let rect = range.collapsed ? null : range.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) rect = getCollapsedRangeRect(range);
    if (!rect) return -1;
    const offsetX = rect.left - container.getBoundingClientRect().left + container.scrollLeft;
    return Math.max(0, Math.min(getBookPageCount(container, stride) - 1, Math.floor(offsetX / stride)));
}

/**
 * 지금 보는 쪽의 첫 글자를 감싼 Range (그 쪽에 글자가 없으면 뒤쪽의 첫 글자, 본문에 글자가 없으면 null).
 * 쪽을 다시 나눈 뒤 이 글자가 든 쪽을 열면 보던 글을 그대로 이어 볼 수 있다.
 */
function bookPageTopRange() {
    const container = document.getElementById('editor-container');
    const body = document.getElementById('editor-body');
    const stride = container ? Math.floor(container.clientWidth) : 0;
    if (!body || stride <= 0) return null;
    const originLeft = container.getBoundingClientRect().left - container.scrollLeft; // 0쪽 왼쪽 끝의 화면 좌표
    const target = currentBookPageIndex;
    const r = document.createRange();
    // 글자 i가 놓인 쪽 (크기가 없는 글자면 뒤의 몇 글자로 잰다, 끝내 못 재면 -1)
    const pageAt = (node, i) => {
        for (let k = i; k < node.length && k < i + 8; k++) {
            r.setStart(node, k); r.setEnd(node, k + 1);
            const rc = r.getBoundingClientRect();
            if (rc.width || rc.height) return Math.floor((rc.left - originLeft) / stride);
        }
        return -1;
    };
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.length) continue;
        r.selectNodeContents(n);
        const rects = r.getClientRects();
        if (!rects.length) continue;
        // 이 글 토막의 마지막 줄이 아직 앞쪽에 있으면 통째로 건너뛴다
        if (Math.floor((rects[rects.length - 1].left - originLeft) / stride) < target) continue;
        // 글 토막이 길 수 있으니(붙여 넣은 긴 글은 토막 하나다) 반씩 나눠 가며 그 쪽의 첫 글자를 찾는다
        let lo = 0, hi = n.length - 1;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            const p = pageAt(n, mid);
            if (p < 0 || p >= target) hi = mid; else lo = mid + 1;
        }
        const out = document.createRange();
        out.setStart(n, lo); out.setEnd(n, lo + 1);
        return out;
    }
    return null;
}

/**
 * 책 편집에서 책 읽기로 돌아갈 때 지금 화면의 글자 자리를 잡아 둔다.
 * 커서가 지금 쪽에 있으면 커서 자리, 아니면 지금 쪽의 첫 글자.
 * (폰에서는 자판 때문에 쪽이 짧게 나뉘어 있다가, 자판이 내려가면 쪽이 다시 나뉜다 — 그때 이 자리로 간다)
 */
function captureBookFollowRange() {
    const body = document.getElementById('editor-body');
    const sel = window.getSelection && window.getSelection();
    if (body && sel && sel.rangeCount && body.contains(sel.getRangeAt(0).startContainer)) {
        const caret = sel.getRangeAt(0).cloneRange();
        caret.collapse(true);
        if (bookPageOfRange(caret) === currentBookPageIndex) return caret;
    }
    return bookPageTopRange();
}

// 책 모드에서 스크롤이 페이지 경계가 아니면(브라우저가 캐럿을 보이려 가로 스크롤한 경우 등)
// 가장 가까운 페이지로 즉시 스냅해 화면이 한쪽으로 치우치지 않게 한다.
function handleBookScrollSnap(e) {
    if (!isBookNavMode()) return;
    const container = e.currentTarget;
    // 책 모드는 세로 스크롤이 없어야 한다. 브라우저가 캐럿을 보이려 세로로 민 경우 항상 0으로 되돌림
    if (container.scrollTop !== 0) container.scrollTop = 0;
    if (isTurningPage) return;
    const stride = Math.floor(container.clientWidth);
    if (stride <= 0) return;
    // 고정 중(탭/페이지이동 후): 브라우저가 캐럿을 보이려 스크롤해도 현재 페이지로 되돌린다 (타이핑 시작 전까지)
    if (state.currentViewMode === 'book-edit' && bookPinActive) {
        if (Math.abs(container.scrollLeft - currentBookPageIndex * stride) > 1) {
            container.scrollLeft = currentBookPageIndex * stride;
            updateBookNav();
        }
        return;
    }
    // 평소(타이핑 중 등): 페이지 경계에 정렬돼 있으면 그대로, 어긋났을 때만 가장 가까운 페이지로 정렬
    const nearest = Math.round(container.scrollLeft / stride);
    if (Math.abs(container.scrollLeft - nearest * stride) <= 1) return;
    currentBookPageIndex = nearest;
    container.scrollLeft = nearest * stride;
    updateBookNav();
}
// 가상 키보드가 뜨면 브라우저는 캐럿을 보이려고 '페이지 전체'를 스크롤한다.
// 책 모드 화면(#write-modal)은 position:fixed라 레이아웃 뷰포트에 붙어 있는데,
// 시각 뷰포트만 아래로 내려가므로 화면이 통째로 위로 밀려 올라간 것처럼 보인다.
// (사용자가 탭한 위치가 위로 사라지는 원인)
//
// 그래서 책 모드에서는 페이지 스크롤을 되돌리고, 모달을 '지금 실제로 보이는 영역'에
// 정확히 맞춰 붙인다. 그러면 키보드가 떠도 화면이 밀리지 않는다.
function syncBookViewportFrame() {
    if (!isBookNavMode()) return;
    const modal = document.getElementById('write-modal');
    if (!modal) return;
    // 브라우저가 캐럿을 보이려 민 페이지 스크롤을 되돌린다 (책 모드는 페이지 스크롤이 없어야 함)
    if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0);
    if (modal.scrollTop !== 0) modal.scrollTop = 0;

    // 보이는 영역이 내려간 만큼 모달도 따라 내려, 보이는 영역과 정확히 겹치게 한다.
    const area = noteVisibleArea();
    const offset = Math.round(area.top);
    modal.style.transform = offset ? `translateY(${offset}px)` : '';
    modal.style.setProperty('height', `${Math.round(area.height)}px`, 'important');
    // 보이는 영역이 바뀌었으니 커서 줄이 자판에 가리지 않게 다시 맞춘다
    updateBookLift();
}

function clearBookViewportFrame() {
    const modal = document.getElementById('write-modal');
    if (!modal) return;
    modal.style.transform = '';
    modal.style.removeProperty('height');
}

// ─── 자판 살피기 ───
// 자판은 글 칸에 포커스가 있을 때만 올라온다. 그때 보이는 높이가 크게 줄면 자판으로 본다.
// 자판이 없을 때의 높이(fullVisibleH)를 기억해 두고, 쪽은 늘 그 높이로 나눈다 (getBookLayoutHeight).
const KBD_MIN_PX = 120;   // 보이는 높이가 이보다 많이 줄어야 자판으로 본다 (주소창은 60px 남짓)
// 자판 없는 높이와 이만큼 안으로 돌아와야 자판이 다 내려간 것 — 내려가는 도중(아이폰은 몇 번에 나눠 알린다)에
// '내려갔다'고 보면 덜 내려간 높이로 쪽을 다시 나눴다가 다 내려가면 또 나눠 글이 두 번 출렁인다.
// 끝내 다 돌아오지 않으면(주소창이 새로 보이는 등) 포커스가 풀린 뒤 kbdSafetyTimer가 한 번 정리한다.
const KBD_GONE_PX = 8;

/** 화면 자판을 쓰는 기기인가 (손가락이 주된 입력인 휴대폰·태블릿). 컴퓨터에서 창 높이를 줄인 것을 자판으로 보지 않는다 */
function mayHaveSoftKeyboard() {
    try { return window.matchMedia('(pointer: coarse)').matches; } catch (_) { return false; }
}

/** 자판이 올라오는 칸에 포커스가 있는가 */
function editableFocused() {
    const a = document.activeElement;
    if (!a || a === document.body) return false;
    if (a.isContentEditable) return true;
    if (a.tagName === 'TEXTAREA') return !a.readOnly && !a.disabled;
    if (a.tagName === 'INPUT') return !a.readOnly && !a.disabled && !/^(button|checkbox|radio|range|color|file|submit|reset|image|hidden)$/i.test(a.type || '');
    return false;
}

/** 보이는 영역을 재고, 자판이 떠 있는지(kbdUp)와 자판 없는 높이(fullVisibleH)를 고친다 */
function noteVisibleArea() {
    const area = getVisibleArea();
    const h = area.height;
    const w = window.innerWidth;
    if (!h) return area;
    if (w !== fullVisibleW || !fullVisibleH) {
        // 처음 재거나 화면을 돌렸다 — 지금 높이를 자판 없는 높이로 삼는다
        fullVisibleW = w; fullVisibleH = h; kbdUp = false;
        return area;
    }
    if (h > fullVisibleH) fullVisibleH = h;
    const gap = fullVisibleH - h;
    if (!kbdUp) {
        if (editableFocused() && mayHaveSoftKeyboard() && gap > Math.max(KBD_MIN_PX, fullVisibleH * 0.15)) {
            kbdUp = true;
            // 자판과 함께 미리 올려 둔 것은 이제 실제 자판에 맞춰 꼭 필요한 만큼으로 다시 맞춘다
            if (bookLiftPredict) { bookLiftPredict = null; bookLiftSettle = true; }
        } else if (!editableFocused()) {
            // 포커스 없이 줄었다(주소창·화면 나누기 등): 자판이 아니니 새 높이를 받아들인다.
            // 포커스가 있을 때는 줄여 잡지 않는다 — 자판이 천천히 올라오는 동안(아이폰) 조금씩 줄어든 높이를
            // 자판 없는 높이로 잘못 받아들이면 자판을 끝내 알아보지 못한다.
            fullVisibleH = h;
        }
    } else if (gap < KBD_GONE_PX) {
        kbdUp = false;
    }
    if (kbdUp) {
        // 자판이 다 올라와 멈추면 높이를 기억해 둔다 (다음에 누를 때 자판과 함께 미리 올리려고)
        clearTimeout(kbdLearnTimer);
        kbdLearnTimer = setTimeout(() => { if (kbdUp) rememberKbdHeight(fullVisibleH - getVisibleArea().height); }, 400);
        // 포커스가 풀렸는데도 '자판이 떠 있다'로 남지 않게 한 번 되짚는다
        clearTimeout(kbdSafetyTimer);
        kbdSafetyTimer = setTimeout(() => {
            if (!kbdUp || editableFocused()) return;
            kbdUp = false;
            fullVisibleH = getVisibleArea().height || fullVisibleH;
            if (isBookNavMode()) handleBookResize();
        }, 1500);
    }
    return area;
}

// 화면 폭마다 마지막으로 본 자판 높이 (한글·영문 자판에 따라 조금 다르다)
const KBD_STORE_KEY = 'faith_kbd_heights';
let kbdHeights = null;
function loadKbdHeights() {
    if (kbdHeights) return kbdHeights;
    try { kbdHeights = JSON.parse(localStorage.getItem(KBD_STORE_KEY) || '{}') || {}; } catch (_) { kbdHeights = {}; }
    return kbdHeights;
}
function knownKbdHeight() {
    const v = Number(loadKbdHeights()[String(window.innerWidth)]);
    return v > 0 ? v : 0;
}
function rememberKbdHeight(h) {
    h = Math.round(h);
    if (!(h > 80) || h > fullVisibleH * 0.85) return;
    const map = loadKbdHeights();
    const key = String(window.innerWidth);
    if (map[key] === h) return;
    map[key] = h;
    try { localStorage.setItem(KBD_STORE_KEY, JSON.stringify(map)); } catch (_) { /* 저장 못 해도 이번에는 쓴다 */ }
}

/** 쪽을 나눌 때 쓸 보이는 높이 — 자판이 떠 있으면 자판이 없을 때의 높이 (자판 때문에는 쪽을 다시 나누지 않는다) */
function getBookLayoutHeight() {
    const area = noteVisibleArea();
    if (kbdUp && fullVisibleH) return fullVisibleH;
    return area.height || window.innerHeight;
}

// ─── 책 편집: 자판 위로 본문 올리기 ───
// 자판이 올라오면 쪽은 그대로 두고, 커서 줄이 자판에 가릴 때만 본문 칸을 그만큼 위로 올린다.
// 누른 줄이 자판보다 위에 있으면 아무것도 움직이지 않고, 아래에 있으면 자판 바로 위로 미끄러져 올라간다.
// 자판이 내려가면 다시 내려온다. 쪽 번호·쪽마다 보이는 글은 처음부터 끝까지 그대로다.
const BOOK_LIFT_GAP_TOP = 12;   // 커서 줄과 도구 막대 사이에 남길 틈

/** 본문 칸이 보이는 창(화면 좌표): 도구 막대 아래부터 보이는 영역 아래(자판 위)까지. range는 올릴 수 있는 최대 높이 */
function bookLiftWindow(container) {
    const toolbar = document.getElementById('editor-toolbar');
    // 본문 칸의 '올리기 전' 윗변 = 도구 막대 아랫변 (올리는 동안에도 흔들리지 않는 기준)
    const top = toolbar ? toolbar.getBoundingClientRect().bottom : container.getBoundingClientRect().top + bookLift;
    const area = getVisibleArea();
    let bottom = area.top + area.height;
    if (bookLiftPredict) {
        if (!kbdUp && Date.now() < bookLiftPredict.until) bottom = Math.min(bottom, bookLiftPredict.bottom);
        else bookLiftPredict = null;
    }
    const boxBottom = top + container.offsetHeight;
    return { top, bottom: Math.min(bottom, boxBottom), range: Math.max(0, Math.round(boxBottom - bottom)) };
}

/** 지금 본문을 얼마나 올릴 수 있는가 (자판이 없으면 0) */
function bookLiftRange() {
    const container = document.getElementById('editor-container');
    return container && state.currentViewMode === 'book-edit' ? bookLiftWindow(container).range : 0;
}

/** 커서(또는 포커스된 제목·소제목 칸)의 본문 칸 안 자리 { top, bottom } — 올림과 상관없는 값. 다른 쪽에 있으면 null */
function bookCaretBox(container) {
    const a = document.activeElement;
    if (!a || !container.contains(a)) return null;
    let rect = null;
    if (a.id === 'editor-body') rect = getCaretRect(a);
    else if (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') rect = a.getBoundingClientRect();
    if (!rect) return null;
    const cr = container.getBoundingClientRect();
    if (rect.right < cr.left || rect.left > cr.right) return null;   // 다른 쪽(화면 밖)에 있는 커서
    return { top: rect.top - cr.top, bottom: rect.bottom - cr.top };
}

/**
 * 커서 줄이 보이도록 본문 올림을 맞춘다 (책 편집에서만, 그 밖에는 0).
 * 꼭 필요한 만큼만 움직인다 — 커서가 이미 보이면 그대로 둔다.
 *   fromZero: 올림을 0에서부터 다시 잰다 (쪽을 넘겼거나, 미리 올린 것을 실제 자판에 맞출 때)
 *   box: 커서 자리 대신 쓸 자리 (누른 순간에는 아직 커서가 옮겨 가지 않았다)
 */
function updateBookLift({ fromZero = false, animate = true, box = null, slow = false } = {}) {
    const container = document.getElementById('editor-container');
    if (!container || !isBookNavMode()) return;
    const editing = state.currentViewMode === 'book-edit';
    // 자판이 떠 있는 동안에는 쪽 번호를 숨긴다 (자판 바로 위의 글을 가린다)
    document.getElementById('write-modal')?.classList.toggle('book-kbd', editing && kbdUp);
    if (!editing) { applyBookLift(0, animate); return; }
    if (bookLiftSettle) { bookLiftSettle = false; fromZero = true; }
    const win = bookLiftWindow(container);
    const startLift = fromZero ? 0 : bookLift;
    let lift = startLift;
    const caret = box || bookCaretBox(container);
    if (caret) {
        const lineH = Math.max(16, caret.bottom - caret.top);
        const caretTop = win.top + caret.top - lift;
        const caretBottom = win.top + caret.bottom - lift;
        // 커서 줄 아래로 한 줄 남짓 남긴다 — 다음 줄로 넘어가도 자판에 가리지 않아 브라우저가 화면을 밀지 않는다
        // (커서 높이는 글자 높이라 줄 간격보다 작다: 줄 간격 ≈ 글자 높이 × 1.6)
        const room = win.bottom - win.top - lineH;
        const gapBottom = Math.max(0, Math.min(lineH * 1.6 + 8, room / 2));
        const gapTop = Math.max(0, Math.min(BOOK_LIFT_GAP_TOP, room / 2));
        if (caretBottom > win.bottom - gapBottom) lift += caretBottom - (win.bottom - gapBottom);
        else if (caretTop < win.top + gapTop) lift -= (win.top + gapTop) - caretTop;
        // 움직일 때만: 맨 위 줄이 반쯤 잘려 보이지 않게 줄과 줄 사이에 맞춘다 (가만히 있을 때 맞추면 글을 쓰는 동안 들썩인다)
        if (Math.abs(lift - startLift) > 0.5) lift = snapBookLiftToLine(lift, caret);
    }
    applyBookLift(Math.max(0, Math.min(win.range, Math.round(lift))), animate, slow);
}

/**
 * 올림을 줄 경계에 맞춘다 — 잘리는 윗변이 줄과 줄 사이에 오도록, 지금 올림보다 한 줄 안쪽으로 조금 더 올린다.
 * 커서 줄 위로 같은 줄 간격이 이어진다고 본다 (보통 글은 그렇다. 사진·큰 글자가 끼면 조금 어긋날 수 있다).
 */
function snapBookLiftToLine(lift, caret) {
    if (lift <= 0) return lift;
    const sel = window.getSelection();
    const a = document.activeElement;
    let el = a && a.id === 'editor-body' && sel && sel.rangeCount ? sel.getRangeAt(0).startContainer : a;
    if (el && el.nodeType === Node.TEXT_NODE) el = el.parentElement;
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return lift;
    const L = parseFloat(getComputedStyle(el).lineHeight);   // 'normal'이면 NaN → 맞추지 않는다
    const glyphH = caret.bottom - caret.top;
    if (!(L > glyphH) || L > 200) return lift;
    const lineTop = caret.top - (L - glyphH) / 2;           // 커서 줄의 줄 상자 윗변 (커서 높이는 글자 높이라 위아래로 반씩 남는다)
    if (lineTop <= lift) return lift;
    return lineTop - Math.floor((lineTop - lift) / L + 1e-6) * L;   // lift 이상, lift + 한 줄 미만
}

/** 본문 칸을 px만큼 위로 올린다. 칸 자체는 그대로라 쪽 나눔·글자 자리는 바뀌지 않는다 */
function applyBookLift(px, animate = true, slow = false) {
    const container = document.getElementById('editor-container');
    if (!container) return;
    if (!isBookNavMode()) { clearBookLift(); return; }
    px = Math.max(0, Math.round(px));
    const same = px === bookLift && container.style.transform !== '';
    bookLift = px;
    if (same) return;
    container.classList.toggle('book-lift-anim', !!animate);
    container.classList.toggle('book-lift-slow', !!animate && !!slow);
    // 위로 옮기고(translate) 옮긴 만큼 윗부분을 잘라(clip-path), 올라간 글이 도구 막대 밑으로 비치지 않게 한다
    container.style.transform = `translateY(${-px}px)`;
    container.style.clipPath = `inset(${px}px 0px 0px 0px)`;
    if (currentSelectedElement) requestAnimationFrame(updateSelectionBox);
}

function clearBookLift() {
    bookLift = 0; bookLiftPredict = null; bookLiftSettle = false; bookPanning = false;
    const container = document.getElementById('editor-container');
    if (container) {
        container.classList.remove('book-lift-anim', 'book-lift-slow');
        container.style.transform = '';
        container.style.clipPath = '';
    }
    document.getElementById('write-modal')?.classList.remove('book-kbd');
}

/** 화면의 한 점에 놓일 커서 자리 */
function caretRangeAt(x, y) {
    if (document.caretRangeFromPoint) {
        const r = document.caretRangeFromPoint(x, y);
        if (r) return r;
    }
    if (document.caretPositionFromPoint) {
        const p = document.caretPositionFromPoint(x, y);
        if (p) { const r = document.createRange(); r.setStart(p.offsetNode, p.offset); r.collapse(true); return r; }
    }
    return null;
}

/**
 * 책 편집에서 글을 눌렀을 때: 자판이 아직 없고 이 화면의 자판 높이를 안다면, 누른 줄이 자판에 가릴지 미리 보고
 * 자판이 올라오는 것과 함께 본문을 올린다. 자판이 다 올라왔을 때 커서가 이미 보이면 브라우저가 화면을 밀지 않아
 * (예전에는 도구 막대까지 밀려 올라갔다가 되돌아왔다) 누른 줄이 자판과 함께 부드럽게 올라간다.
 */
function predictBookLiftForTap(e) {
    if (kbdUp) return;                    // 자판이 이미 떠 있다 — 커서가 옮겨 간 뒤 맞춘다
    const kh = knownKbdHeight();
    if (!kh) return;                      // 이 화면에서 자판 높이를 아직 모른다 (처음 한 번은 자판이 올라온 뒤 맞춘다)
    const t = e.changedTouches && e.changedTouches[0];
    const target = e.target && e.target.nodeType === Node.TEXT_NODE ? e.target.parentElement : e.target;
    if (!t || !target || !target.closest) return;
    if (target.closest('img, button, select, .table-tools')) return;               // 자판이 올라오지 않는 곳
    if (!target.closest('#editor-body, #edit-title, #edit-subtitle')) return;
    const container = document.getElementById('editor-container');
    if (!container) return;
    const field = target.closest('#edit-title, #edit-subtitle');
    let rect = null;
    if (field) rect = field.getBoundingClientRect();
    else {
        const r = caretRangeAt(t.clientX, t.clientY);
        if (r) rect = getCollapsedRangeRect(r);
    }
    if (!rect) return;
    const cr = container.getBoundingClientRect();
    const area = getVisibleArea();
    bookLiftPredict = { bottom: area.top + area.height - kh, until: Date.now() + 1200 };
    updateBookLift({ fromZero: true, box: { top: rect.top - cr.top, bottom: rect.bottom - cr.top }, slow: true });
    // 자판이 끝내 올라오지 않으면(바깥 자판을 쓰는 등) 되돌린다
    setTimeout(() => {
        if (kbdUp || state.currentViewMode !== 'book-edit') return;
        bookLiftPredict = null;
        updateBookLift();
    }, 1300);
}

/** 책 편집에서 글을 쓰거나 커서를 옮긴 뒤: 커서가 다른 쪽으로 넘어갔으면 그 쪽을 열고, 자판에 가리지 않게 맞춘다 */
function followCaretInBook() {
    if (state.currentViewMode !== 'book-edit') return;
    const container = document.getElementById('editor-container');
    const body = document.getElementById('editor-body');
    if (!container) return;
    const sel = window.getSelection();
    if (body && document.activeElement === body && sel && sel.rangeCount && body.contains(sel.getRangeAt(0).startContainer)) {
        const caret = sel.getRangeAt(0).cloneRange();
        caret.collapse(false);
        const page = bookPageOfRange(caret);
        if (page >= 0 && page !== currentBookPageIndex) {
            // 글이 다음 쪽으로 넘어갔다(또는 지워서 앞쪽으로 돌아왔다) — 커서가 든 쪽을 열고 그 쪽 위에서부터 맞춘다
            currentBookPageIndex = page;
            container.scrollLeft = page * Math.floor(container.clientWidth);
            container.scrollTop = 0;
            updateBookNav();
            updateBookLift({ fromZero: true });
            return;
        }
        updateBookNav();   // 커서는 그대로여도 글이 늘거나 줄어 쪽수가 바뀌었을 수 있다
    }
    updateBookLift();
}

// 기본 보기(글쓰기)에서도 같은 일이 생겼다: 글 끝부분을 누르면 자판이 올라오며 화면이 통째로 밀려 올라가
// 맨 위의 도구 막대가 사라졌다. 책 모드처럼 화면 틀을 '지금 보이는 영역'에 맞춰 붙이면
// 도구 막대는 늘 위에 남고, 본문 칸(editor-container)만 줄어들어 그 안에서 커서 자리로 스크롤된다.
// (목록 화면의 스크롤 자리를 지키려고 페이지 스크롤은 건드리지 않는다 — position:fixed라 화면 틀과 상관없다)
function syncDefaultViewportFrame() {
    if (isBookNavMode()) return;   // 책 모드는 syncBookViewportFrame이 맡는다
    const modal = document.getElementById('write-modal');
    if (!modal) return;
    if (modal.classList.contains('hidden')) {
        if (modal.style.transform || modal.style.height) clearBookViewportFrame();
        return;
    }
    // 커서를 보이려고 브라우저가 화면 틀 자체(overflow:hidden)를 스크롤해 도구 막대를 밀어낸 경우 되돌린다
    if (modal.scrollTop !== 0) modal.scrollTop = 0;
    const area = getVisibleArea();
    const offset = Math.round(area.top);
    const height = Math.round(area.height);
    // 자판이 없고 밀리지도 않았으면 원래 크기(100dvh)로 둔다
    if (offset === 0 && height >= window.innerHeight - 1) { clearBookViewportFrame(); return; }
    modal.style.transform = offset ? `translateY(${offset}px)` : '';
    modal.style.setProperty('height', `${height}px`, 'important');
}

function toggleBookEventListeners(enable) {
    const container = document.getElementById('editor-container');
    if (!container) return;
    container.removeEventListener('wheel', handleBookWheel);
    container.removeEventListener('touchstart', handleBookTouchStart);
    container.removeEventListener('touchmove', handleBookTouchMove);
    container.removeEventListener('touchend', handleBookTouchEnd);
    container.removeEventListener('scroll', handleBookScrollSnap);
    window.removeEventListener('scroll', syncBookViewportFrame);
    visibleAreaTargets().forEach(t => {
        t.removeEventListener('scroll', syncBookViewportFrame);
        t.removeEventListener('resize', syncBookViewportFrame);
    });
    if (enable) {
        container.addEventListener('wheel', handleBookWheel, { passive: false });
        container.addEventListener('touchstart', handleBookTouchStart, { passive: true });
        container.addEventListener('touchmove', handleBookTouchMove, { passive: false });
        container.addEventListener('touchend', handleBookTouchEnd, { passive: true });
        container.addEventListener('scroll', handleBookScrollSnap, { passive: true });
        // 책 모드에서는 페이지 스크롤이 정상 동작이 아니므로, 밀릴 때마다 즉시 되돌린다.
        window.addEventListener('scroll', syncBookViewportFrame, { passive: true });
        visibleAreaTargets().forEach(t => {
            t.addEventListener('scroll', syncBookViewportFrame);
            t.addEventListener('resize', syncBookViewportFrame);
        });
        syncBookViewportFrame();
    } else {
        clearBookViewportFrame();
        clearBookLift();
        syncDefaultViewportFrame();   // 자판이 떠 있는 채로 기본 보기로 돌아온 경우
    }
}

export function turnPage(direction) {
    const container = document.getElementById('editor-container');
    if (!container) return;
    const stride = Math.floor(container.clientWidth);
    if (stride <= 0) return;
    const maxPage = getBookPageCount(container, stride) - 1;
    let nextIndex = Math.max(0, Math.min(maxPage, currentBookPageIndex + direction));
    if (nextIndex === currentBookPageIndex) return;
    bookFollowRange = null; // 쪽을 넘겼으니 이제 이 쪽을 본다
    currentBookPageIndex = nextIndex;
    container.scrollLeft = currentBookPageIndex * stride;
    container.scrollTop = 0;
    bookPinActive = true; // 넘긴 페이지를 고정 유지 (브라우저 자동 스크롤 방지)
    updateBookNav();
    if (state.currentViewMode === 'book-edit') updateBookLift({ fromZero: true });   // 새 쪽은 위에서부터
}

export function jumpToPage(index) {
    const container = document.getElementById('editor-container');
    if (!container) return;
    const stride = Math.floor(container.clientWidth);
    if (stride <= 0) return;
    const maxPage = getBookPageCount(container, stride) - 1;
    let nextIndex = Math.max(0, Math.min(maxPage, index));
    if (nextIndex !== currentBookPageIndex) bookFollowRange = null; // 다른 쪽으로 옮겨 갔다
    currentBookPageIndex = nextIndex;
    container.scrollLeft = currentBookPageIndex * stride;
    updateBookNav();
    if (state.currentViewMode === 'book-edit') updateBookLift({ fromZero: true });
}

function findVisibleAnchor() {
    const container = document.getElementById('editor-container');
    if (!container) return null;
    const cr = container.getBoundingClientRect();
    const ys = [cr.top + 8, cr.top + 40, cr.top + 100, cr.top + 200, cr.top + 320];
    const xs = [cr.left + 24, cr.left + 80, cr.left + 200, cr.left + 360];
    for (const y of ys) {
        if (y >= cr.bottom - 4) break;
        for (const x of xs) {
            if (x >= cr.right - 4) break;
            const el = document.elementFromPoint(x, y);
            if (el && container.contains(el) && el !== container) return el;
        }
    }
    return null;
}

function scrollAnchorIntoView(anchor, mode) {
    if (!anchor || !anchor.isConnected) return false;
    const container = document.getElementById('editor-container');
    if (!container) return false;
    const cr = container.getBoundingClientRect();
    const r = anchor.getBoundingClientRect();
    if (mode === 'book') {
        const stride = Math.floor(container.clientWidth);
        if (stride <= 0) return false;
        const offsetX = r.left - cr.left + container.scrollLeft;
        const totalPages = Math.max(1, Math.ceil(container.scrollWidth / stride));
        const pageIndex = Math.max(0, Math.min(totalPages - 1, Math.floor(offsetX / stride)));
        currentBookPageIndex = pageIndex;
        container.scrollLeft = pageIndex * stride;
    } else {
        const offsetY = r.top - cr.top + container.scrollTop;
        container.scrollTop = Math.max(0, offsetY);
    }
    return true;
}


/**
 * 책 모드에서 도구 막대 자리의 높이 — 쪽 높이에서 뺀다.
 * 책 읽기·책 편집 모두 같은 값이다. style.css가 두 모드 모두 펼친 막대 높이만큼 자리를 잡아 두기 때문이다
 * (책 읽기는 막대를 숨기고 자리만 남기고, 책 편집에서 막대를 접어도 자리는 그대로).
 * 예전에는 책 편집에서만 막대 높이를 빼서 쪽이 그만큼 짧았고, 뒤쪽으로 갈수록 글이 밀려
 * 책 읽기와 책 편집의 같은 쪽에 다른 글이 보였다.
 */
function bookToolbarBand() {
    const tb = document.getElementById('editor-toolbar');
    return tb ? tb.offsetHeight : 0;
}

function getBookPageContentSize(container) {
    const colWidth = Math.floor(container.clientWidth);
    const isMobile = window.innerWidth <= 650;
    const horizontalPad = isMobile ? 56 : 96; // editor-body padding-left + padding-right
    const verticalPad = isMobile ? 40 : 48; // editor-container 상/하 패딩 합 (페이지 세로 여백)
    const pageWidth = Math.max(50, colWidth - horizontalPad);
    const pageHeight = Math.max(50, getBookLayoutHeight() - 120 - bookToolbarBand() - verticalPad - 20);
    return { pageWidth, pageHeight };
}

function captureBookTargetSizes() {
    const body = document.getElementById('editor-body');
    if (!body) return;
    body.querySelectorAll('img').forEach(img => {
        if (img.dataset.bookTargetW !== undefined) return;
        const r = img.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
            img.dataset.bookTargetW = String(Math.round(r.width));
            img.dataset.bookTargetH = String(Math.round(r.height));
        } else if (img.naturalWidth && img.naturalHeight) {
            img.dataset.bookTargetW = String(img.naturalWidth);
            img.dataset.bookTargetH = String(img.naturalHeight);
        }
    });
}

function fitImageToBookPage(img, container) {
    const { pageWidth, pageHeight } = getBookPageContentSize(container);
    const apply = () => {
        let tW = parseFloat(img.dataset.bookTargetW);
        let tH = parseFloat(img.dataset.bookTargetH);
        if (!tW || !tH) {
            const nW = img.naturalWidth, nH = img.naturalHeight;
            if (nW && nH) { tW = nW; tH = nH; }
        }
        if (!tW || !tH) {
            img.style.width = '';
            img.style.height = '';
            img.style.maxWidth = pageWidth + 'px';
            img.style.maxHeight = pageHeight + 'px';
            return;
        }
        const scale = Math.min(1, pageWidth / tW, pageHeight / tH);
        const w = Math.floor(tW * scale);
        const h = Math.floor(tH * scale);
        img.style.width = w + 'px';
        img.style.height = h + 'px';
        img.style.maxWidth = '';
        img.style.maxHeight = '';
    };
    if (img.complete && (img.naturalWidth || img.dataset.bookTargetW)) {
        apply();
    } else if (!img._bookLoadHooked) {
        img._bookLoadHooked = true;
        img.addEventListener('load', () => {
            img._bookLoadHooked = false;
            if (state.currentViewMode === 'book' || state.currentViewMode === 'book-edit') {
                if (img.dataset.bookTargetW === undefined && img.naturalWidth) {
                    img.dataset.bookTargetW = String(img.naturalWidth);
                    img.dataset.bookTargetH = String(img.naturalHeight);
                }
                apply();
                updateBookNav();
            }
        }, { once: true });
        // placeholder constraints while loading
        img.style.width = '';
        img.style.height = '';
        img.style.maxWidth = pageWidth + 'px';
        img.style.maxHeight = pageHeight + 'px';
    }
}

// 책 모드에서 사용자가 이미지 크기를 바꾸면, 그 크기를 책 기준값에도 반영해
// 이후 레이아웃 재계산 시에도 조절한 크기가 그대로 유지되도록 한다.
function markBookImageResized(img) {
    if (!img || img.tagName !== 'IMG') return;
    if (state.currentViewMode !== 'book' && state.currentViewMode !== 'book-edit') return;
    const r = img.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
        img.dataset.bookTargetW = String(Math.round(r.width));
        img.dataset.bookTargetH = String(Math.round(r.height));
    }
    img.dataset.bookOrigWidth = img.style.width || '';
    img.dataset.bookOrigHeight = img.style.height || '';
}

function updateBookLayout() {
    const container = document.getElementById('editor-container');
    if (!container) return;
    lastBookColWidth = container.clientWidth; // 재배치 기준 컨테이너 폭 기록 (키보드로 높이만 변한 경우 구분)
    bookLayoutH = getBookLayoutHeight();      // 이 높이로 쪽을 나눈다 (자판이 떠 있으면 자판 없는 높이)
    container.style.columnWidth = `${Math.floor(container.clientWidth)}px`;
    container.style.columnGap = '0px';
    // style.css의 책 모드 규칙이 height를 !important로 고정하므로, 인라인도 important로 지정해야
    // 실제로 적용된다. (그냥 style.height = ... 로 두면 캐스케이드에서 밀려 무시되어
    // 키보드가 떴을 때 페이지 높이가 줄지 않는다 — iOS 사파리에서 하단 줄이 가려지던 원인)
    container.style.setProperty('height', `${bookLayoutH - 120 - bookToolbarBand()}px`, 'important');
    container.style.overflow = 'hidden';
    const body = document.getElementById('editor-body');
    if (body) {
        body.querySelectorAll('img').forEach(img => {
            if (img.dataset.bookOrigWidth === undefined) {
                img.dataset.bookOrigWidth = img.style.width || '';
                img.dataset.bookOrigHeight = img.style.height || '';
            }
            fitImageToBookPage(img, container);
        });
    }
}

export function updateBookNav() {
    if (state.currentViewMode !== 'book' && state.currentViewMode !== 'book-edit') return;
    const container = document.getElementById('editor-container');
    if(!container) return;
    const stride = Math.floor(container.clientWidth);
    if (stride <= 0) return;
    const totalPages = getBookPageCount(container, stride);
    // 되돌리기 등으로 글이 짧아졌으면 마지막 쪽으로 물러난다 (예전에는 '4 / 1'처럼 없는 쪽에 머물렀다)
    if (currentBookPageIndex > totalPages - 1) {
        currentBookPageIndex = Math.max(0, totalPages - 1);
        container.scrollLeft = currentBookPageIndex * stride;
    }
    noteBookTopSoon();
    document.getElementById('book-nav-left')?.classList.toggle('hidden', currentBookPageIndex <= 0);
    document.getElementById('book-nav-right')?.classList.toggle('hidden', currentBookPageIndex + 1 >= totalPages);
    const pageIndicator = document.getElementById('page-indicator');
    if (pageIndicator) { pageIndicator.innerText = `${currentBookPageIndex + 1} / ${totalPages}`; pageIndicator.classList.remove('hidden'); }
    const slider = document.getElementById('book-page-slider');
    if (slider) { slider.max = totalPages - 1; slider.value = currentBookPageIndex; }
}

function linkifyContents(element, force = false) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, null, false);
    const nodes = []; let node; while(node = walker.nextNode()) nodes.push(node);
    const urlRegex = /((https?:\/\/|www\.)[^\s]+)/g;
    nodes.forEach(node => {
        if (node.parentNode.tagName === 'A' || (!force && node.parentNode.isContentEditable)) return;
        const text = node.nodeValue;
        if (text.match(urlRegex)) {
            const fragment = document.createDocumentFragment(); let lastIdx = 0;
            text.replace(urlRegex, (match, url, protocol, offset) => {
                fragment.appendChild(document.createTextNode(text.slice(lastIdx, offset)));
                const a = document.createElement('a'); a.href = protocol === 'www.' ? 'http://' + url : url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = url;
                a.style.textDecoration = 'underline'; a.style.color = '#2563EB'; a.style.cursor = 'pointer';
                fragment.appendChild(a); lastIdx = offset + match.length;
            });
            fragment.appendChild(document.createTextNode(text.slice(lastIdx)));
            node.parentNode.replaceChild(fragment, node);
        }
    });
}

/**
 * 표 wrapper에 스크롤 이벤트를 설정하여 모바일에서 스크롤 힌트를 제어합니다.
 */
function setupTableWrapperScroll(container) {
    if (!container) return;
    
    const wrappers = container.querySelectorAll('.table-wrapper');
    wrappers.forEach(wrapper => {
        // 이미 설정된 경우 스킵
        if (wrapper._scrollSetup) return;
        wrapper._scrollSetup = true;
        
        // 스크롤 상태 체크 함수
        const checkScrollEnd = () => {
            const isAtEnd = wrapper.scrollLeft + wrapper.clientWidth >= wrapper.scrollWidth - 5;
            if (isAtEnd) {
                wrapper.classList.add('scrolled-end');
            } else {
                wrapper.classList.remove('scrolled-end');
            }
        };
        
        // 초기 상태 체크
        setTimeout(checkScrollEnd, 100);
        
        // 스크롤 이벤트 리스너
        wrapper.addEventListener('scroll', checkScrollEnd, { passive: true });
        
        // 터치 이벤트로 부드러운 스크롤 지원
        let startX = 0;
        let scrollLeft = 0;
        
        wrapper.addEventListener('touchstart', (e) => {
            startX = e.touches[0].pageX - wrapper.offsetLeft;
            scrollLeft = wrapper.scrollLeft;
        }, { passive: true });
        
        wrapper.addEventListener('touchmove', (e) => {
            if (!startX) return;
            const x = e.touches[0].pageX - wrapper.offsetLeft;
            const walk = (startX - x);
            wrapper.scrollLeft = scrollLeft + walk;
        }, { passive: true });
        
        wrapper.addEventListener('touchend', () => {
            startX = 0;
        }, { passive: true });
    });
}

function selectCellRange(startTd, endTd) {
    const startTable = startTd.closest('table');
    const endTable = endTd.closest('table');
    if (startTable !== endTable) return;
    // colspan/rowspan을 고려한 논리적 좌표로 범위 계산
    const startR = startTd.parentElement.rowIndex, startC = getCellColumnIndex(startTd);
    const endR = endTd.parentElement.rowIndex, endC = getCellColumnIndex(endTd);
    const minR = Math.min(startR, endR);
    const maxR = Math.max(startR + (startTd.rowSpan || 1) - 1, endR + (endTd.rowSpan || 1) - 1);
    const minC = Math.min(startC, endC);
    const maxC = Math.max(startC + (startTd.colSpan || 1) - 1, endC + (endTd.colSpan || 1) - 1);
    const isSingleCell = (startTd === endTd);
    if (!isSingleCell) startTable.classList.add('selecting-cells');
    startTable.querySelectorAll('td').forEach(td => {
        const r1 = td.parentElement.rowIndex, r2 = r1 + (td.rowSpan || 1) - 1;
        const c1 = getCellColumnIndex(td), c2 = c1 + (td.colSpan || 1) - 1;
        if (!isSingleCell && r2 >= minR && r1 <= maxR && c2 >= minC && c1 <= maxC) td.classList.add('selected-cell');
        else td.classList.remove('selected-cell');
    });
}

function clearCellSelection() {
    document.querySelectorAll('td.selected-cell').forEach(td => td.classList.remove('selected-cell'));
    document.querySelectorAll('table.selecting-cells').forEach(t => t.classList.remove('selecting-cells'));
}

/**
 * 이미 고른 칸은 그대로 두고 이 칸 하나만 넣거나 뺀다 (Ctrl·⌘ 클릭).
 * 떨어져 있는 칸들을 골라 =SUM(B1, B4, B7) 처럼 계산할 수 있다.
 */
function toggleCellSelection(td) {
    const table = td.closest('table');
    if (!table) return;
    // 다른 표에서 고른 칸은 지운다 — 표를 넘나드는 선택은 계산·합치기에서 쓸 수 없다
    document.querySelectorAll('td.selected-cell').forEach(c => {
        if (c.closest('table') !== table) c.classList.remove('selected-cell');
    });
    td.classList.toggle('selected-cell');
    table.classList.toggle('selecting-cells', !!table.querySelector('td.selected-cell'));
}

/** 기준 칸에서 여기까지 네모로 넓혀 고른다 (Shift 클릭) */
function extendCellSelection(anchor, td) {
    const sameTable = anchor && anchor.isConnected && anchor.closest('table') === td.closest('table');
    // 기준 칸이 없거나(처음 누름) 기준 칸을 다시 누르면 이 칸 하나만 고른다
    if (!sameTable || anchor === td) {
        clearCellSelection();
        toggleCellSelection(td);
        return;
    }
    selectCellRange(anchor, td);
}

/* ── 표 안에서의 키 조작 도우미 ──────────────────────────────────── */

/** 지금 커서가 놓인 칸 (표 밖이면 null) */
function caretCellNow() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    let node = sel.getRangeAt(0).startContainer;
    if (node && node.nodeType === Node.TEXT_NODE) node = node.parentElement;
    return (node && node.closest) ? node.closest('td, th') : null;
}

/** 이 칸의 글자가 이미 통째로 잡혀 있는가 (빈 칸은 잡을 게 없으므로 그렇다고 본다) */
function isWholeCellSelected(cell) {
    if (!cell.textContent.trim()) return true;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return false;
    const r = sel.getRangeAt(0);
    const whole = document.createRange();
    whole.selectNodeContents(cell);
    return r.compareBoundaryPoints(Range.START_TO_START, whole) <= 0
        && r.compareBoundaryPoints(Range.END_TO_END, whole) >= 0;
}

/** 어떤 요소의 글자를 통째로 잡는다 */
function selectContentsOf(el) {
    const r = document.createRange();
    r.selectNodeContents(el);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
}

function isWholeTablePicked(table) {
    const all = table.querySelectorAll('td');
    return all.length > 0 && Array.from(all).every(c => c.classList.contains('selected-cell'));
}

/** 표의 모든 칸을 고른 상태로 만든다 */
function pickWholeTable(table) {
    window.getSelection().removeAllRanges();
    clearCellSelection();
    table.classList.add('selecting-cells');
    table.querySelectorAll('td').forEach(c => c.classList.add('selected-cell'));
    if (!lastClickedCell || !table.contains(lastClickedCell)) {
        lastClickedCell = table.rows[0] && table.rows[0].cells[0];
    }
    updateTableTools();
}

/** 커서가 칸의 첫 줄('first') 또는 끝 줄('last')에 있는가 (위치를 알 수 없으면 true — 예전처럼 칸을 옮긴다) */
function caretOnEdgeLine(cell, which) {
    const sel = window.getSelection();
    if (!cell || !sel || !sel.rangeCount) return true;
    const range = sel.getRangeAt(0).cloneRange();
    range.collapse(which === 'first');
    const rect = range.getClientRects()[0];
    if (!rect || !rect.height) return true;
    const cr = cell.getBoundingClientRect();
    const cs = getComputedStyle(cell);
    const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 16) * 1.5;
    if (which === 'first') return rect.top - (cr.top + (parseFloat(cs.paddingTop) || 0)) < lh * 0.8;
    return (cr.bottom - (parseFloat(cs.paddingBottom) || 0)) - rect.bottom < lh * 0.8;
}

/* ── 줄 단위 들여쓰기 ───────────────────────────────────────────────
   본문은 white-space: pre-wrap 이라 줄 앞 공백이 그대로 보인다. */
const INDENT_TEXT = '   ';          // 3칸
const LINE_BLOCK_SEL = 'p,div,li,h1,h2,h3,h4,h5,h6,blockquote,pre';

/** 지금 고른 범위에 걸친 '줄'들 (가장 안쪽 블록만, 표 안은 제외) */
function selectedLineBlocks() {
    const editorBody = document.getElementById('editor-body');
    const sel = window.getSelection();
    if (!editorBody || !sel || !sel.rangeCount) return [];
    const range = sel.getRangeAt(0);
    const lines = [];
    editorBody.querySelectorAll(LINE_BLOCK_SEL).forEach(el => {
        if (el.closest('table')) return;                  // 표 안에서는 Tab이 칸 이동이다
        if (el.querySelector(LINE_BLOCK_SEL)) return;     // 블록을 감싸는 바깥 블록은 건너뛴다
        if (el.querySelector('table')) return;            // 표를 감싼 칸(.table-wrapper)도 줄이 아니다
        if (range.intersectsNode(el)) lines.push(el);
    });
    return lines;
}

/**
 * 고른 범위에 걸친 줄 가운데 블록으로 감싸이지 않은 줄을 줄마다 <div>로 감싼다.
 * Chrome은 처음 친 줄을 블록 없이 맨글로 두고, 붙여 넣거나 텍스트 파일로 넣은 줄은 <br>로만 나뉜다.
 * 그런 줄은 위의 selectedLineBlocks가 줄로 세지 못해, 여러 줄을 고르고 Tab을 누르면 고른 글이 통째로
 * 공백 3칸으로 바뀌었다. 화면 모양은 그대로이고 줄마다 블록이 될 뿐이다.
 * 반환: 새로 만든 줄 블록 (범위에 걸친 것)
 */
function wrapBareLines(range) {
    const editorBody = document.getElementById('editor-body');
    if (!editorBody || !range) return [];
    const isBlock = (n) => n.nodeType === 1 && (n.matches(LINE_BLOCK_SEL) || n.matches('table, ul, ol, hr') || n.classList.contains('table-wrapper'));
    // 나눌 곳: 본문 바로 아래, 그리고 (표 밖의) 가장 안쪽 블록 중 <br>로 줄이 나뉜 것
    const containers = [editorBody];
    editorBody.querySelectorAll(LINE_BLOCK_SEL).forEach(el => {
        if (el.closest('table') || el.querySelector(LINE_BLOCK_SEL) || el.querySelector('table')) return;
        if (el.querySelector(':scope > br') && range.intersectsNode(el)) containers.push(el);
    });
    // 1단계: 바꾸기 전에 줄(묶음)을 나누고 범위에 걸치는지 적어 둔다 (옮기기 시작하면 범위가 따라 움직인다)
    const plans = containers.map(container => {
        const runs = [];
        let cur = [];
        Array.from(container.childNodes).forEach(n => {
            if (isBlock(n)) { if (cur.length) runs.push({ nodes: cur, br: null }); cur = []; runs.push({ block: n }); return; }
            if (n.nodeName === 'BR') { runs.push({ nodes: cur, br: n }); cur = []; return; }
            cur.push(n);
        });
        if (cur.length) runs.push({ nodes: cur, br: null });
        runs.forEach(r => {
            if (r.block) return;
            r.touches = r.nodes.some(n => range.intersectsNode(n)) || (!!r.br && range.intersectsNode(r.br));
        });
        return { container, runs };
    });
    // 2단계: 감싸기
    const made = [];
    plans.forEach(({ container, runs }) => {
        const lineRuns = runs.filter(r => !r.block);
        if (container === editorBody) {
            lineRuns.forEach(r => {
                if (!r.touches) return;
                const div = document.createElement('div');
                container.insertBefore(div, r.nodes[0] || r.br);
                r.nodes.forEach(n => div.appendChild(n));
                if (!div.textContent && !div.querySelector('img')) { div.textContent = ''; div.appendChild(document.createElement('br')); }
                if (r.br) r.br.remove();
                made.push(div);
            });
        } else if (lineRuns.length > 1 && container.isConnected) {
            // <br>로 나뉜 블록: 줄마다 같은 모양(정렬 등 속성 유지)의 블록으로 나눈다
            const parent = container.parentNode;
            runs.forEach(r => {
                if (r.block) { parent.insertBefore(r.block, container); return; }
                const div = container.cloneNode(false);
                r.nodes.forEach(n => div.appendChild(n));
                if (!div.textContent && !div.querySelector('img')) { div.textContent = ''; div.appendChild(document.createElement('br')); }
                parent.insertBefore(div, container);
                if (r.br) r.br.remove();
                if (r.touches) made.push(div);
            });
            container.remove();
        }
    });
    return made;
}

function indentLine(el) {
    el.insertBefore(document.createTextNode(INDENT_TEXT), el.firstChild);
    el.normalize();   // 앞 공백을 한 덩어리로 합쳐 둔다 (저장본도 깔끔해진다)
}

/** 줄 앞의 공백을 최대 3칸까지 걷어낸다 */
function outdentLine(el) {
    // 앞서 걷어내고 남은 빈 글자 조각이 맨 앞에 있으면 거기서 막힌다. 먼저 합친다.
    el.normalize();
    let node = el.firstChild;
    while (node && node.nodeType !== Node.TEXT_NODE && node.firstChild) node = node.firstChild;
    if (!node || node.nodeType !== Node.TEXT_NODE) return;
    const m = /^[ \t\u00A0]{1,3}/.exec(node.textContent);
    if (m) node.textContent = node.textContent.slice(m[0].length);
}

/** 손본 줄들을 다시 고른 상태로 둔다 (Tab을 이어서 눌러 더 들여쓸 수 있게) */
function reselectLines(lines) {
    try {
        const first = lines[0], last = lines[lines.length - 1];
        const range = document.createRange();
        range.setStart(first, 0);
        range.setEnd(last, last.childNodes.length);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
    } catch (e) { /* 범위를 다시 잡지 못해도 들여쓰기 자체는 끝났다 */ }
}

function focusCell(cell, selectContent) {
    if (!cell) return;

    // 셀 선택 해제
    clearCellSelection();

    // 셀에 포커스
    cell.focus();

    // Tab으로 옮겨 온 경우에는 칸의 글자를 통째로 잡아 둔다.
    // 그래야 바로 쳐서 덮어쓸 수 있다 (엑셀·워드와 같은 동작).
    if (selectContent) {
        try { selectContentsOf(cell); lastClickedCell = cell; return; } catch (e) {}
    }

    // 커서를 셀의 시작점에 위치
    const sel = window.getSelection();
    const range = document.createRange();
    
    try {
        // 셀에 내용이 있으면
        if (cell.childNodes.length > 0) {
            const firstChild = cell.childNodes[0];
            if (firstChild.nodeType === Node.TEXT_NODE) {
                // 텍스트 노드면 시작점에 커서
                range.setStart(firstChild, 0);
                range.setEnd(firstChild, 0);
            } else if (firstChild.nodeName === 'BR') {
                // BR 태그면 셀 자체 선택
                range.selectNodeContents(cell);
                range.collapse(true);
            } else {
                // 다른 요소면 그 안에 커서
                range.selectNodeContents(firstChild);
                range.collapse(true);
            }
        } else {
            // 빈 셀이면 셀 자체 선택
            range.selectNodeContents(cell);
            range.collapse(true);
        }
        
        sel.removeAllRanges();
        sel.addRange(range);
    } catch (e) {
        // 에러 발생 시 셀 전체 선택
        range.selectNodeContents(cell);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
    }
    
    lastClickedCell = cell; 
}

/**
 * 커서가 셀의 끝에 있는지 확인
 */
function isCaretAtEnd(cell) {
    const selection = window.getSelection();
    if (!selection.rangeCount) return true;
    
    const range = selection.getRangeAt(0);
    if (!range.collapsed) return false;
    
    // 셀이 비어있거나 br만 있는 경우
    const text = cell.textContent;
    if (!text || text.trim() === '') return true;
    
    // 셀의 마지막 텍스트 노드 찾기
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT, null, false);
    let lastTextNode = null;
    let node;
    while (node = walker.nextNode()) {
        lastTextNode = node;
    }
    
    if (!lastTextNode) return true;
    
    // 커서가 마지막 텍스트 노드의 끝에 있는지 확인
    if (range.endContainer === lastTextNode && range.endOffset === lastTextNode.length) {
        return true;
    }
    
    // 커서가 셀 자체에 있고 오프셋이 자식 노드 수와 같은 경우
    if (range.endContainer === cell && range.endOffset === cell.childNodes.length) {
        return true;
    }
    
    return false;
}

/**
 * 커서가 셀의 시작에 있는지 확인
 */
function isCaretAtStart(cell) {
    const selection = window.getSelection();
    if (!selection.rangeCount) return true;
    
    const range = selection.getRangeAt(0);
    if (!range.collapsed) return false;
    
    // 셀이 비어있거나 br만 있는 경우
    const text = cell.textContent;
    if (!text || text.trim() === '') return true;
    
    // 셀의 첫 번째 텍스트 노드 찾기
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT, null, false);
    const firstTextNode = walker.nextNode();
    
    if (!firstTextNode) return true;
    
    // 커서가 첫 번째 텍스트 노드의 시작에 있는지 확인
    if (range.startContainer === firstTextNode && range.startOffset === 0) {
        return true;
    }
    
    // 커서가 셀 자체에 있고 오프셋이 0인 경우
    if (range.startContainer === cell && range.startOffset === 0) {
        return true;
    }
    
    return false;
}

let basicHandlingSetup = false;
function setupBasicHandling() {
    const editorBody = document.getElementById('editor-body');
    const editorContainer = document.getElementById('editor-container');
    if (!editorBody) return;
    if (basicHandlingSetup) return;
    basicHandlingSetup = true;

    // 하이퍼링크 보존 기능 설정 (복사/잘라내기/붙여넣기)
    setupLinkPreservation(editorBody, {
        onBeforePaste: () => saveBeforeChange('paste'),
        onAfterPaste: () => triggerAutoSave(),
        onPasteImage: (src) => {
            rememberImageInsertPoint();   // 자르기 창을 거쳐도 붙여 넣은 자리에 들어가게
            if (typeof window.processImageDataUrl === 'function') {
                window.processImageDataUrl(src);
            } else {
                insertImage(src);
            }
        },
        getSelectedElement: () => currentSelectedElement,
        clearSelectedElement: () => hideSelection()
    });

    // 손가락으로 누르면 브라우저가 뒤따라 마우스 동작(mousemove·mousedown)을 흉내 낸다. 그것을 칸 경계 끌기로 보면
    // 휴대폰에서 칸의 오른쪽·아래 10px를 눌렀을 때 커서가 안 들어가고, 첫 줄 칸 폭이 px로 못박혀 저장됐다.
    let lastTouchAt = 0;
    editorBody.addEventListener('touchstart', () => { lastTouchAt = Date.now(); }, { passive: true, capture: true });
    const fromTouch = (e) => !!(e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents) || Date.now() - lastTouchAt < 1000;

    // 이 칸의 오른쪽 선을 끌 때 폭을 바꿀 첫 줄 칸 (열 폭은 첫 줄 칸이 정한다).
    // 첫 줄에 가로로 합친 칸이 있으면 브라우저가 그 폭을 따르지 않아 엉뚱한 열이 넓어졌다 — 그런 표는 끌지 않는다.
    const colResizeHead = (td) => {
        const table = td.closest('table');
        const head = table && table.rows[0] ? Array.from(table.rows[0].cells) : [];
        if (head.some(c => c.colSpan > 1)) return null;
        return head[getCellColumnIndex(td) + (td.colSpan || 1) - 1] || null;
    };

    editorBody.onmousemove = (e) => {
        if (isColDragging || isRowDragging) return;
        // 마우스 모양은 본문 상자에 준다. 칸에 직접 주면 본문에 섞여 저장되어, 표 위를 지나가기만 해도 '고친 글'이 됐다.
        const td = editorBody.isContentEditable && !fromTouch(e) ? e.target.closest('td') : null;
        if (!td) { editorBody.style.cursor = ''; return; }
        const rect = td.getBoundingClientRect(); const padding = 10;
        const nearRight = (e.clientX > rect.right - padding);
        const nearBottom = (e.clientY > rect.bottom - padding);
        editorBody.style.cursor = nearRight && colResizeHead(td) ? 'col-resize' : nearBottom ? 'row-resize' : '';
    };

    editorBody.onmousedown = (e) => {
        if (!editorBody.isContentEditable) return;
        const td = e.target.closest('td');
        if (td) {
            const touch = fromTouch(e);
            if (!touch && editorBody.style.cursor === 'col-resize') {
                const table = td.closest('table');
                const headCell = colResizeHead(td);
                if (!headCell) return;
                saveBeforeChange('resize');
                isColDragging = true;
                resizeTargetTd = td;
                startX = e.clientX;

                // 폭이 정해진 표에서 한 열만 크기를 주면, 나머지 열들은 폭이 지정돼
                // 있지 않아 브라우저가 남은 공간을 자기들끼리 다시 나눠 가진다.
                // 그래서 선 하나를 끌면 다른 선들까지 따라 움직였다.
                // → 끌기 시작할 때 모든 열의 지금 폭을 그대로 못박아 둔다.
                resizeCols = Array.from(table.rows[0].cells);
                // (먼저 모두 잰 뒤에 정한다 — 하나씩 정하면 그때마다 나머지 폭이 바뀐다)
                const colW = resizeCols.map(cell => cell.offsetWidth);
                resizeCols.forEach((cell, i) => { cell.style.width = colW[i] + 'px'; });

                // 끄는 선은 '이 열과 다음 열의 경계'다. 한쪽이 늘면 다른 쪽이 줄어
                // 표 전체 폭과 나머지 선들은 그대로 유지된다.
                resizeHeadCell = headCell;
                resizeNextCell = resizeCols[resizeCols.indexOf(headCell) + 1] || null;
                startW = colW[resizeCols.indexOf(headCell)];
                startNextW = resizeNextCell ? colW[resizeCols.indexOf(resizeNextCell)] : 0;
                e.preventDefault();
                return;
            }
            else if (!touch && editorBody.style.cursor === 'row-resize') {
                saveBeforeChange('resize');
                isRowDragging = true;
                resizeTargetTd = td;
                startY = e.clientY;
                startH = td.parentElement.offsetHeight; // tr의 높이 기준
                e.preventDefault();
                return;
            }
            // Shift·Ctrl(⌘) 클릭으로도 칸을 고를 수 있다.
            //   Shift  = 기준 칸부터 여기까지 네모로
            //   Ctrl·⌘ = 이 칸 하나만 넣거나 빼기 (떨어진 칸끼리도 고를 수 있다)
            if (e.button === 0 && (e.shiftKey || e.metaKey || e.ctrlKey)) {
                e.preventDefault();                      // 글자 선택으로 넘어가지 않게
                window.getSelection().removeAllRanges();
                if (e.shiftKey) {
                    extendCellSelection(selectionStartCell || lastClickedCell, td);
                } else {
                    // 아직 고른 칸이 없다면, 방금 커서를 두었던 칸도 함께 고른다.
                    // (그냥 클릭은 커서만 옮길 뿐 칸을 고른 상태로 두지 않기 때문에,
                    //  "10 누르고 → Ctrl로 30, 40 찍기"가 자연스럽게 세 칸이 되도록)
                    const table = td.closest('table');
                    if (lastClickedCell && lastClickedCell !== td && lastClickedCell.isConnected
                        && lastClickedCell.closest('table') === table
                        && !table.querySelector('td.selected-cell')) {
                        toggleCellSelection(lastClickedCell);
                    }
                    toggleCellSelection(td);
                    selectionStartCell = td;             // 다음 Shift 클릭의 기준이 된다
                }
                lastClickedCell = td;
                modifierCellPick = true;                 // 곧 이어질 click에서 선택을 지우지 않도록
                setTimeout(updateTableTools, 0);
                return;
            }
            isSelectingCells = true; selectionStartCell = td; clearCellSelection();
        }
    };

    editorBody.ontouchstart = (e) => { if (!editorBody.isContentEditable) return; const cell = e.target.closest('td'); if (cell) { mobileLongPressTimer = setTimeout(() => { isSelectingCells = true; selectionStartCell = cell; clearCellSelection(); if (navigator.vibrate) navigator.vibrate(50); }, 600); } };
    editorBody.ontouchmove = (e) => { if (isSelectingCells && selectionStartCell) { e.preventDefault(); const touch = e.touches[0]; const cell = document.elementFromPoint(touch.clientX, touch.clientY)?.closest('td'); if (cell) selectCellRange(selectionStartCell, cell); } else { clearTimeout(mobileLongPressTimer); } };
    editorBody.ontouchend = () => {
        clearTimeout(mobileLongPressTimer);
        // 손가락으로 칸을 고르고 뗐을 때도 표 도구 바를 띄운다 (계산 버튼을 쓸 수 있도록)
        if (isSelectingCells && editorBody.querySelector('td.selected-cell')) {
            setTimeout(updateTableTools, 0);
        }
        isSelectingCells = false;
    };

    window.addEventListener('mousemove', (e) => {
        if (isColDragging && resizeHeadCell) {
            // CSS의 td { min-width: 80px } 보다 좁게 주면 브라우저가 무시해
            // 계산이 어긋나므로, 양쪽 모두 그 아래로는 내려가지 않게 막는다
            const MIN_COL = 80;
            let delta = e.clientX - startX;
            if (startW + delta < MIN_COL) delta = MIN_COL - startW;
            if (resizeNextCell && startNextW - delta < MIN_COL) delta = startNextW - MIN_COL;

            resizeHeadCell.style.width = (startW + delta) + 'px';
            // 마지막 열에는 오른쪽에 이웃이 없으므로 표가 그만큼 넓어진다
            if (resizeNextCell) resizeNextCell.style.width = (startNextW - delta) + 'px';
            updateSelectionBox();
        }
        else if (isRowDragging && resizeTargetTd) {
            const newHeight = startH + (e.clientY - startY);
            if (newHeight > 20) {
                // tr 요소에 높이 설정 (행 전체에 적용)
                const tr = resizeTargetTd.parentElement;
                if (tr) tr.style.height = newHeight + 'px';
                resizeTargetTd.style.height = newHeight + 'px';
                updateSelectionBox();
            }
        }
        else if (isSelectingCells && selectionStartCell) {
            const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest('td');
            if (cell && cell !== selectionStartCell) {
                window.getSelection().removeAllRanges();
                selectCellRange(selectionStartCell, cell);
            }
        }
    });

    window.addEventListener('mouseup', () => {
        // 드래그로 칸을 고르고 나면 표 도구 바를 띄운다.
        // (여기서 안 띄우면 계산 버튼이 보이지 않아 고른 칸으로 합계를 낼 수 없다)
        if (isSelectingCells && document.querySelector('#editor-body td.selected-cell')) {
            setTimeout(updateTableTools, 0);
        }
        if (isColDragging || isRowDragging) { triggerAutoSave(); } isColDragging = false; isRowDragging = false; resizeTargetTd = null; resizeHeadCell = null; resizeNextCell = null; resizeCols = []; isSelectingCells = false; document.querySelectorAll('table.selecting-cells').forEach(t => t.classList.remove('selecting-cells')); });

    editorBody.onclick = (e) => {
        if (!editorBody.isContentEditable) return;
        const target = e.target.closest('img, table'); 
        const cell = e.target.closest('td');
        
        if (cell) {
            lastClickedCell = cell;
            // Shift·Ctrl(⌘)로 고른 직후라면 방금 고른 것을 지우지 않는다
            if (modifierCellPick) { modifierCellPick = false; updateTableTools(); return; }
            // 단일 셀 클릭 시 선택 해제하고 일반 편집 모드 유지
            clearCellSelection();
            // 셀 클릭 시 해당 표를 자동으로 선택하여 플로팅 UI 표시
            const table = cell.closest('table');
            if (table && currentSelectedElement !== table) {
                selectTableFromCell(cell);
            } else {
                updateTableTools(); // 같은 표 안에서 다른 셀로 옮긴 경우 위치 표시 갱신
            }
        } else {
            hideTableTools(); // 표 밖을 누르면 도구 바를 닫는다
        }
        
        if (target) { 
            const selectedCells = document.querySelectorAll('td.selected-cell'); 
            if (selectedCells.length <= 1) { 
                e.stopPropagation(); 
                e.preventDefault(); 
                selectElement(target); 
            } 
        } else if (!cell) {
            // 셀 외부를 클릭하면 선택 해제
            hideSelection();
            clearCellSelection();
        }
    };

    // 읽기/책 모드에서 이미지를 탭하면 전체화면으로 보기 (편집 모드에선 선택 동작 유지)
    editorBody.addEventListener('click', (e) => {
        const img = e.target.closest('img');
        if (!img) return;
        if (state.currentViewMode === 'default' || state.currentViewMode === 'book-edit') return;
        e.preventDefault();
        openImageFullscreen(img.src);
    });

    /* ── 되돌리기·다시하기 (Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z, Cmd/Ctrl+Y) ──────────
       예전에는 이 단축키를 본문(#editor-body)에서만 받았다. 그래서 표 도구 바의
       버튼(줄 추가·칸 폭 균등·합계 등)을 누른 뒤에는 포커스가 그 버튼에 있어
       Cmd+Z가 아무 일도 하지 않았다. 표를 고치고 되돌리려는 순간이 바로 그때다.
       → 글 쓰는 화면이 열려 있는 동안에는 어디에 포커스가 있든 받는다. */
    document.addEventListener('keydown', (e) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        const k = e.key.toLowerCase();
        const isUndo = k === 'z' && !e.shiftKey;
        const isRedo = k === 'y' || (k === 'z' && e.shiftKey);
        if (!isUndo && !isRedo) return;

        const modal = document.getElementById('write-modal');
        if (!modal || modal.classList.contains('hidden')) return;   // 글 쓰는 화면일 때만
        // 읽기·책 모드에서는 되돌릴 편집이 없다
        if (state.currentViewMode !== 'default' && state.currentViewMode !== 'book-edit') return;

        // 글 쓰는 화면 안에서는 입력칸(글자 크기 등)에 있더라도 우리 되돌리기로 받는다.
        // 브라우저 기본 되돌리기에 맡기면 본문이 망가진다 — 우리가 되돌릴 때
        // 본문을 통째로 갈아 끼우기 때문에 브라우저가 기억하는 순서와 어긋나고,
        // 그 상태에서 기본 되돌리기가 돌면 글이 겹쳐 들어간다.
        e.preventDefault();
        formatDoc(isUndo ? 'undo' : 'redo');
    }, true);   // 본문 핸들러보다 먼저 받는다

    editorBody.onkeydown = (e) => {
        // 서식 단축키 (Cmd/Ctrl + B / I / U, Cmd/Ctrl+Shift+X = 취소선)
        // 브라우저 기본 동작에 맡기면 '셀을 여러 개 선택한 상태'에서는 아무 일도 일어나지 않는다.
        // 그 상태에서는 텍스트 선택(Range)이 없어서 기본 동작이 적용될 대상이 없기 때문이다.
        // 그래서 직접 formatDoc으로 넘겨, 표 안에서도 툴바 버튼과 똑같이 동작하게 한다.
        // (덤으로 실행취소 기록도 남는다 — 기본 동작은 기록되지 않았다)
        if ((e.ctrlKey || e.metaKey) && !e.altKey) {
            const k = e.key.toLowerCase();
            const shortcut = (!e.shiftKey && { b: 'bold', i: 'italic', u: 'underline' }[k])
                          || (e.shiftKey && k === 'x' ? 'strikeThrough' : null);
            if (shortcut) {
                e.preventDefault();
                formatDoc(shortcut);
                return;
            }
        }
        
        /* 표 안에서의 Cmd/Ctrl+A: 칸 → 표 전체 → 글 전체 순으로 넓혀 잡는다.
           예전에는 칸을 무시하고 곧바로 글 전체가 잡혀서, 칸 하나만 고쳐 쓰려 해도
           표가 통째로 지워질 위험이 있었다. */
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a') {
            const caret = caretCellNow();
            const picked = editorBody.querySelector('td.selected-cell');
            const table = (caret && caret.closest('table')) || (picked && picked.closest('table'));
            if (table) {
                e.preventDefault();
                if (picked && isWholeTablePicked(table)) {
                    // 3단계: 글 전체
                    clearCellSelection();
                    hideTableTools();
                    selectContentsOf(editorBody);
                } else if (caret && !isWholeCellSelected(caret)) {
                    // 1단계: 이 칸 안의 글자
                    clearCellSelection();
                    selectContentsOf(caret);
                } else {
                    // 2단계: 표의 모든 칸
                    pickWholeTable(table);
                }
                return;
            }
            // 표 밖이라면 예전처럼 글 전체 (브라우저 기본 동작)
        }

        // Escape: 골라 둔 칸을 푼다
        if (e.key === 'Escape' && editorBody.querySelector('td.selected-cell')) {
            e.preventDefault();
            clearCellSelection();
            hideTableTools();
            return;
        }

        // 표 셀 내에서 Tab과 화살표 키 처리
        let currentCell = null;
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
            let node = sel.getRangeAt(0).startContainer;
            if (node.nodeType === Node.TEXT_NODE) node = node.parentElement;
            currentCell = node?.closest ? node.closest('td') : null;
        }
        
        if (!currentCell) {
            // 셀이 아닌 곳에서는 기본 동작
            handleNonCellKeys(e);
            return;
        }
        
        const table = currentCell.closest('table');
        if (!table) {
            handleNonCellKeys(e);
            return;
        }
        
        const rowIdx = currentCell.parentElement.rowIndex;
        const colIdx = currentCell.cellIndex;
        const logicalColIdx = getCellColumnIndex(currentCell);
        const maxRow = table.rows.length - 1;
        const currentRowCells = table.rows[rowIdx].cells.length - 1;

        // Tab: 오른쪽 셀로 이동
        if (e.key === 'Tab' && !e.shiftKey) {
            e.preventDefault();
            e.stopPropagation();

            let nextCell = null;
            if (colIdx < currentRowCells) {
                // 오른쪽 셀로
                nextCell = table.rows[rowIdx].cells[colIdx + 1];
            } else if (rowIdx < maxRow) {
                // 다음 줄 첫 셀로
                nextCell = table.rows[rowIdx + 1].cells[0];
            } else {
                // 마지막 셀에서 Tab - 새 줄 추가
                currentSelectedElement = table;
                lastClickedCell = currentCell;
                addRow();
                nextCell = table.rows[rowIdx + 1]?.cells[0];
            }

            if (nextCell) {
                focusCell(nextCell, true);   // 바로 쳐서 덮어쓸 수 있게 글자를 잡아 준다
            }
            return;
        }

        // Shift+Tab: 왼쪽 셀로 이동
        if (e.key === 'Tab' && e.shiftKey) {
            e.preventDefault();
            e.stopPropagation();

            let prevCell = null;
            if (colIdx > 0) {
                prevCell = table.rows[rowIdx].cells[colIdx - 1];
            } else if (rowIdx > 0) {
                const prevRow = table.rows[rowIdx - 1];
                prevCell = prevRow.cells[prevRow.cells.length - 1];
            }

            if (prevCell) {
                focusCell(prevCell, true);
            }
            return;
        }

        // 화살표 위·아래: 칸의 첫 줄(위)·끝 줄(아래)에 커서가 있을 때만 위·아래 칸으로 옮긴다.
        // 예전에는 늘 막아서, 칸 안의 여러 줄 사이를 오갈 수 없었고, 표의 맨 위·아래 줄에서 표 밖으로 나갈 수도,
        // Shift+화살표로 글을 고를 수도 없었다. 그런 경우는 브라우저 기본 동작에 맡긴다.
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            if (e.shiftKey) return;
            const down = e.key === 'ArrowDown';
            if (!caretOnEdgeLine(currentCell, down ? 'last' : 'first')) return;
            // 세로로 합친 칸이면 합친 높이만큼 건너뛴다 (안 그러면 자기 자신이 다시 잡힌다)
            const targetRow = down ? rowIdx + Math.max(1, currentCell.rowSpan || 1) : rowIdx - 1;
            if (targetRow < 0 || targetRow > maxRow) return;
            const target = getCellAt(table, targetRow, logicalColIdx);
            if (!target) return;
            e.preventDefault();
            e.stopPropagation();
            focusCell(target);
            return;
        }

        // 화살표 오른쪽: 셀 끝에서 오른쪽 셀로 이동
        if (e.key === 'ArrowRight' && colIdx < currentRowCells) {
            if (isCaretAtEnd(currentCell)) {
                e.preventDefault();
                e.stopPropagation();
                const nextCell = table.rows[rowIdx].cells[colIdx + 1];
                if (nextCell) {
                    focusCell(nextCell);
                }
                return;
            }
        }

        // 화살표 왼쪽: 셀 시작에서 왼쪽 셀로 이동
        if (e.key === 'ArrowLeft' && colIdx > 0) {
            if (isCaretAtStart(currentCell)) {
                e.preventDefault();
                e.stopPropagation();
                const prevCell = table.rows[rowIdx].cells[colIdx - 1];
                if (prevCell) {
                    focusCell(prevCell);
                }
                return;
            }
        }
        
        // 나머지 키는 기본 동작
        handleNonCellKeys(e);
    };
    
    // 셀이 아닌 곳에서의 키 처리
    function handleNonCellKeys(e) {
        const selectedCells = document.querySelectorAll('td.selected-cell');

        /* Tab: 들여쓰기 (Shift+Tab: 내어쓰기)
           여러 줄을 고른 채로 Tab을 누르면 고른 글이 3칸 공백으로 바뀌어 사라졌다.
           insertText가 '고른 것을 지우고 그 자리에 넣는' 동작이기 때문이다.
           → 고른 줄이 여럿이면 줄마다 앞에 들여쓰기를 붙인다. */
        if (e.key === 'Tab') {
            e.preventDefault();
            const sel = window.getSelection();
            const hasSelection = !!(sel && sel.rangeCount && !sel.isCollapsed);

            // 글을 골랐거나 Shift+Tab이면 줄 단위로 들이고 내민다. 고른 글을 공백으로 덮어쓰는 일은 없다.
            if (hasSelection || (e.shiftKey && sel && sel.rangeCount)) {
                saveBeforeChange('indent');
                let lines = selectedLineBlocks();
                const wrapped = wrapBareLines(sel.getRangeAt(0));
                if (wrapped.length) {
                    lines = [...new Set([...lines, ...wrapped])]
                        .filter(el => el.isConnected)
                        .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1);
                }
                if (lines.length) {
                    if (e.shiftKey) lines.forEach(outdentLine);
                    else lines.forEach(indentLine);
                    if (hasSelection) reselectLines(lines);   // 이어서 또 누를 수 있게 고른 상태를 유지
                    triggerAutoSave();
                }
                return;
            }

            saveBeforeChange('typing');
            document.execCommand('insertText', false, INDENT_TEXT);
            return;
        }
        
        // Delete 키로 선택된 셀 또는 요소 삭제
        if (e.key === 'Delete' || e.key === 'Backspace') {
            if (selectedCells.length > 1) {
                e.preventDefault();
                saveBeforeChange('delete');
                selectedCells.forEach(cell => {
                    cell.innerHTML = '<br>';
                    cell.removeAttribute('data-formula');   // 지운 계산 칸이 다음 계산 때 되살아나지 않도록
                });
                // 지운 칸을 참조하던 합계 등을 다시 계산
                const clearedTable = selectedCells[0].closest('table');
                if (clearedTable) recalcTable(clearedTable);
                triggerAutoSave();
                return;
            }
            if (currentSelectedElement && currentSelectedElement.tagName !== 'TABLE' && document.activeElement?.tagName !== 'TD') {
                e.preventDefault(); 
                saveBeforeChange('delete'); 
                deleteSelectedElement(); 
                return;
            }
        }
        
        // 일반 타이핑 시 히스토리 기록 (단어 경계에서)
        if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
            if (WORD_BREAK_CHARS.includes(e.key)) {
                // 매 단어 경계마다 전체 본문을 직렬화하면 이미지가 많은 긴 글에서
                // 타이핑 렉의 원인이 되므로, beforeinput과 동일한 그룹핑 게이트를 적용
                const now = Date.now();
                if (lastInputType !== 'typing' || now - lastInputTime > TYPING_GROUP_DELAY) {
                    saveBeforeChange('typing');
                }
            }
        }
    }

    // IME 조합 이벤트 (한글 등)
    // 이미지를 눌러 선택한 뒤 글자를 입력했다면 이미지 선택은 끝난 것이다.
    // (선택이 남아 있으면 오타를 지우려고 누른 Backspace가 이미지를 지운다.
    //  한글 입력은 keydown이 'Process'로 와서 keydown으로는 잡을 수 없어 input에서 처리)
    editorBody.addEventListener('input', () => {
        if (currentSelectedElement && currentSelectedElement.tagName !== 'TABLE') hideSelection();
    });

    editorBody.addEventListener('compositionstart', () => {
        isComposing = true;
        // 조합 시작 전 상태 저장 — 단, 음절마다 조합이 반복되는 IME(안드로이드 등)에서
        // 매 음절 전체 본문 직렬화가 일어나지 않도록 타이핑 그룹핑 게이트를 적용
        const now = Date.now();
        if (lastInputType !== 'typing' || now - lastInputTime > TYPING_GROUP_DELAY) {
            pendingSnapshot = createSnapshot();
        }
    });
    
    editorBody.addEventListener('compositionend', () => {
        isComposing = false;
        // 조합 완료 후 히스토리에 저장
        if (pendingSnapshot) {
            pushToHistory(pendingSnapshot);
            pendingSnapshot = null;
        }
        lastInputTime = Date.now();
        lastInputType = 'typing';
    });

    // beforeinput: 변경 직전 상태를 Undo 시작점으로 캡처 (타이핑 그룹핑 적용)
    editorBody.addEventListener('beforeinput', () => {
        if (isComposing) return;
        const now = Date.now();
        if (lastInputType !== 'typing' || now - lastInputTime > TYPING_GROUP_DELAY) {
            const snapshot = createSnapshot();
            if (snapshot) pushToHistory(snapshot);
        }
        lastInputTime = now;
        lastInputType = 'typing';
    });

    editorBody.addEventListener('input', (e) => {
        // 굵게·색·크기 같은 서식은 글자를 고친 것이 아니다 (예전에는 합계 칸을 굵게 하면 식이 지워졌다)
        const isFormat = applyingFormat || /^format/.test(e.inputType || '');
        // 계산 결과가 보이는 칸(식을 친 뒤 Enter, 자동 합계 직후)에 바로 덮어 쓰는 중이면, 엑셀처럼 식을 걷어 내고
        // 친 글을 값으로 둔다. 그대로 두면 바로 아래의 다시 계산이 친 글을 결과로 덮어써 한 글자씩 되돌아갔다
        // (한글 조합 중인 글자도 지워졌다).
        const typingCell = caretCell();
        if (!isFormat && typingCell && typingCell.hasAttribute('data-formula') && typingCell.dataset.editingFormula !== '1') {
            typingCell.removeAttribute('data-formula');
            if (formulaEditingCell === typingCell) formulaEditingCell = null;
        }
        // 숫자를 고치면 같은 표의 계산 결과도 따라 바뀌어야 한다
        const table = (e.target.closest ? e.target.closest('table') : null)
            || (window.getSelection().anchorNode?.parentElement?.closest?.('table'));
        if (table) recalcTable(table);
        updateSelectionBox();
        triggerAutoSave();
    });

    /* ── 계산식이 든 칸을 눌렀을 때 ──────────────────────────────
       엑셀처럼, 그 칸에 들어가면 결과 대신 식이 보이고 고칠 수 있다.
       칸을 벗어나면 다시 계산해 결과를 보여준다. */
    const showFormulaForEditing = (cell) => {
        if (!cell || cell.dataset.editingFormula === '1') return;
        const f = cell.getAttribute('data-formula');
        if (!f) return;
        cell.dataset.editingFormula = '1';
        setCellText(cell, f);
    };
    const commitFormulaCell = (cell) => {
        if (!cell) return;
        const table = cell.closest('table');
        const typed = (cell.textContent || '').trim();
        if (cell.dataset.editingFormula === '1') delete cell.dataset.editingFormula;
        if (typed.startsWith('=')) {
            cell.setAttribute('data-formula', typed);
        } else {
            // 식을 지우고 다른 값을 적었으면 계산식도 함께 걷어낸다
            cell.removeAttribute('data-formula');
        }
        if (table) recalcTable(table);
    };

    let formulaEditingCell = null;
    let syncingFormulaCell = false;

    /** 글자 커서가 지금 어느 칸에 있는가 (본문 밖이면 null) */
    const caretCell = () => {
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount) return null;
        let node = sel.anchorNode;
        if (node && node.nodeType === 3) node = node.parentElement;
        if (!node || !node.closest || !editorBody.contains(node)) return null;
        return node.closest('td, th');
    };

    /**
     * 커서가 들어간 칸의 식을 펼치고, 빠져나온 칸은 다시 계산해 결과로 되돌린다.
     * td는 포커스를 받지 않아 focusin으로는 칸 이동을 알 수 없으므로 커서 위치로 판단한다.
     */
    const syncFormulaEditing = () => {
        if (syncingFormulaCell) return;          // 글자를 바꾸면 커서도 움직여 다시 불린다
        // 읽기·책 모드에서는 식을 펼치지 않는다 (탭만 해도 결과 대신 '=SUM(…)'이 보이던 문제)
        const cell = editorBody.isContentEditable ? caretCell() : null;
        if (cell === formulaEditingCell) return;
        // 합계 단추로 방금 계산한 칸(커서가 그 안에 있던 경우): 결과를 그대로 보여 주고 식은 펼치지 않는다
        if (cell && cell._justComputed) {
            delete cell._justComputed;
            if (formulaEditingCell && formulaEditingCell.isConnected && formulaEditingCell !== cell) {
                syncingFormulaCell = true;
                try { commitFormulaCell(formulaEditingCell); } finally { syncingFormulaCell = false; }
            }
            formulaEditingCell = cell;
            return;
        }
        syncingFormulaCell = true;
        try {
            if (formulaEditingCell && formulaEditingCell.isConnected) {
                commitFormulaCell(formulaEditingCell);
            }
            formulaEditingCell = null;
            if (cell && cell.hasAttribute('data-formula')) {
                showFormulaForEditing(cell);
                formulaEditingCell = cell;
            }
        } finally {
            syncingFormulaCell = false;
        }
    };
    document.addEventListener('selectionchange', () => {
        if (!editorBody.isConnected) return;
        syncFormulaEditing();
    });
    // 본문 안의 커서 자리를 늘 기억해 둔다.
    // 휴대폰에서는 도구 막대의 버튼을 누르면 커서가 본문을 벗어나, 이미지가 엉뚱한 곳(글 맨 앞)에 들어갔다.
    document.addEventListener('selectionchange', () => {
        if (!editorBody.isConnected) return;
        const sel = window.getSelection();
        if (!sel.rangeCount) return;
        const range = sel.getRangeAt(0);
        if (editorBody.contains(range.startContainer) && editorBody.contains(range.endContainer)) {
            lastEditorRange = range.cloneRange();
        }
    });
    // 편집기를 아예 벗어나면(다른 곳 클릭) 남아 있던 식을 확정한다
    editorBody.addEventListener('focusout', () => {
        setTimeout(() => {
            if (!formulaEditingCell) return;
            if (editorBody.contains(document.activeElement)) return;
            syncingFormulaCell = true;
            try { commitFormulaCell(formulaEditingCell); } finally { syncingFormulaCell = false; }
            formulaEditingCell = null;
            triggerAutoSave();
        }, 0);
    });
    // 표 안에서 '=' 로 시작하는 글자를 직접 쳐 넣고 Enter를 누르면 바로 계산한다
    editorBody.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.shiftKey) return;
        const cell = window.getSelection().anchorNode?.parentElement?.closest?.('td, th');
        if (!cell) return;
        if (!(cell.textContent || '').trim().startsWith('=')) return;
        e.preventDefault();
        commitFormulaCell(cell);
        // Enter를 누른 직후에는 결과를 보여준다.
        // 이 칸을 "이미 펼쳐 본 칸"으로 기억해 두면, 커서가 그대로 있어도 식이 다시 펼쳐지지 않는다.
        formulaEditingCell = cell.hasAttribute('data-formula') ? cell : null;
        // 결과로 글자를 바꿔 넣으면 커서가 칸 맨 앞으로 가서, 이어 친 글이 결과 앞에 붙었다 → 결과 뒤에 둔다
        try {
            const r = document.createRange(); r.selectNodeContents(cell); r.collapse(false);
            const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
        } catch (err) { /* 커서를 못 옮겨도 계산은 끝났다 */ }
        updateTableTools();
        triggerAutoSave();
    });
    
    const syncButtons = () => { if (currentSelectedElement) updateSelectionBox(); };
    editorContainer?.addEventListener('scroll', syncButtons);
    editorBody.addEventListener('scroll', (e) => { if (e.target.classList.contains('table-wrapper')) syncButtons(); }, true);
    
    // 제목/소제목도 Undo 히스토리에 포함
    const editTitle = document.getElementById('edit-title');
    const editSubtitle = document.getElementById('edit-subtitle');
    
    let titleTimer, subtitleTimer;
    editTitle?.addEventListener('input', () => { 
        clearTimeout(titleTimer);
        titleTimer = setTimeout(() => saveBeforeChange('title'), TYPING_GROUP_DELAY);
        triggerAutoSave(); 
    });
    editTitle?.addEventListener('focus', () => saveBeforeChange('title'));
    
    editSubtitle?.addEventListener('input', () => { 
        clearTimeout(subtitleTimer);
        subtitleTimer = setTimeout(() => saveBeforeChange('subtitle'), TYPING_GROUP_DELAY);
        triggerAutoSave(); 
    });
    editSubtitle?.addEventListener('focus', () => saveBeforeChange('subtitle'));
    
    window.addEventListener('resize', () => { updateSelectionBox(); if(state.currentViewMode === 'book' || state.currentViewMode === 'book-edit') handleBookResize(); });

    // 가상 키보드 등으로 visualViewport가 변할 때 책 모드 레이아웃을 다시 맞춰 하단이 가려지지 않도록 한다.
    // (scroll 이벤트에는 반응하지 않음 — 사용자가 스크롤할 때 커서로 화면이 튕기는 것을 방지)
    {
        const onViewportChange = () => {
            noteVisibleArea();   // 자판이 떴는지, 자판 없는 높이가 얼마인지 늘 살펴 둔다 (책 모드로 바꿀 때 쓴다)
            if (state.currentViewMode === 'book' || state.currentViewMode === 'book-edit') handleBookResize();
            else {
                // 화면 틀을 먼저 보이는 영역에 맞춘 뒤, 줄어든 본문 칸 안에서 커서가 보이게 한다
                syncDefaultViewportFrame();
                if (state.currentViewMode === 'default') scrollCaretIntoDefaultView();
            }
        };
        // FAITHS 틀 안이면 바깥 창의 알림도 받는다 (자판 때문에 밀리는 것은 바깥 화면이다)
        visibleAreaTargets().forEach(t => {
            t.addEventListener('resize', onViewportChange);
            // 자판이 올라오며 보이는 영역이 아래로 밀리면(scroll) 화면 틀도 따라 붙인다 (커서 스크롤은 하지 않는다)
            t.addEventListener('scroll', syncDefaultViewportFrame);
        });
        // 브라우저가 커서를 보이려고 화면 틀 자체(overflow:hidden)를 스크롤해 도구 막대를 밀어내면 곧바로 되돌린다
        const writeModalEl = document.getElementById('write-modal');
        // (책 모드는 style.css에서 아예 스크롤되지 않게 막았다 — 막지 못하는 옛 브라우저는 여기서 되돌리고 본문 올리기로 대신한다)
        writeModalEl?.addEventListener('scroll', () => {
            if (writeModalEl.scrollTop === 0) return;
            writeModalEl.scrollTop = 0;
            if (state.currentViewMode === 'book-edit') updateBookLift();
        }, { passive: true });
        // 본문을 올리고 내리는 움직임이 끝나면 사진 고르기 테두리를 제자리에 다시 맞춘다
        document.getElementById('editor-container')?.addEventListener('transitionend', (e) => {
            if (e.target === e.currentTarget && currentSelectedElement) updateSelectionBox();
        });
        noteVisibleArea();   // 처음 잰 높이 (글을 열 때는 아직 자판이 없다)
    }

    // 타이핑/방향키 이동 시에만 커서가 보이도록 스크롤 (focus·click 시에는 하지 않아 화면 튕김 방지)
    const editorBodyEl = document.getElementById('editor-body');
    if (editorBodyEl) {
        const ensureCaretVisible = () => {
            // 실제 편집(타이핑/방향키)이 시작되면 탭-페이지 고정을 풀어, 글이 다음 페이지로 넘어갈 때
            // 브라우저 스크롤 + 페이지 스냅으로 커서를 따라가게 한다 (캐럿 좌표에 의존하지 않음)
            if (state.currentViewMode === 'book-edit') { bookPinActive = false; requestAnimationFrame(followCaretInBook); }
            else if (state.currentViewMode === 'default') requestAnimationFrame(scrollCaretIntoDefaultView);
        };
        editorBodyEl.addEventListener('input', ensureCaretVisible);
        editorBodyEl.addEventListener('keyup', (e) => {
            if (state.currentViewMode !== 'book-edit' && state.currentViewMode !== 'default') return;
            if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown','Enter','Backspace','Delete'].includes(e.key)) {
                ensureCaretVisible();
            }
        });
        // 데스크톱 등 마우스 클릭으로 커서를 둘 때: 캐럿 좌표 대신 '보이던 페이지'를 잠시 고정해
        // 브라우저 자동 스크롤로 페이지가 바뀌지 않게 한다 (터치는 touchend에서 처리)
        editorBodyEl.addEventListener('mousedown', () => {
            if (state.currentViewMode !== 'book-edit') return;
            if (Date.now() - lastBookTouchTime < 800) return; // 터치로 발생한 에뮬레이트 mousedown 무시
            const container = document.getElementById('editor-container');
            if (!container) return;
            const stride = Math.floor(container.clientWidth);
            if (stride <= 0) return;
            currentBookPageIndex = Math.round(container.scrollLeft / stride);
            bookPinActive = true;
        });
    }
}

/**
 * 저장된 본문을 innerHTML에 넣기 전에 위험 요소만 제거합니다.
 * 서식은 그대로 보존하고 script/이벤트 핸들러/javascript: URL만 차단.
 * (PDF 내보내기 등 본문을 실제 DOM에 넣는 다른 경로에서도 공용으로 사용)
 */
// 본문에 남겨 두면 위험한 요소.
// - svg/math: <animate>·<set>이 href를 javascript: 로 바꿀 수 있다 (앱은 본문에 SVG를 쓰지 않음)
// - noscript: DOMParser(스크립트 꺼짐)는 안쪽을 보통 태그로 읽지만, 실제 화면(innerHTML, 스크립트 켜짐)은
//   안쪽을 글자로 읽는다. 이 차이로 '정화할 때는 글자, 화면에서는 태그'가 되는 글을 만들 수 있어
//   공유 링크 하나로 스크립트가 실행됐다. 안의 글을 그대로 내보내는 xmp·noembed 등도 함께 지운다.
export const UNSAFE_BODY_TAGS = 'script, iframe, object, embed, applet, form, meta, link, style, base, svg, math, noscript, xmp, noembed, noframes, plaintext, template, frame, frameset';

function sanitizeEntryHtmlOnce(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll(UNSAFE_BODY_TAGS).forEach(el => el.remove());
    // 주석도 지운다 (위 파서 차이 공격에서 주석이 글자 행세를 했다)
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_COMMENT);
    const comments = []; let c; while ((c = walker.nextNode())) comments.push(c);
    comments.forEach(n => n.remove());
    // 예전 판이 표 칸에 섞어 저장한 마우스 모양을 걷어 낸다
    doc.body.querySelectorAll('td[style*="cursor"]').forEach(td => {
        td.style.cursor = '';
        if (!td.getAttribute('style')) td.removeAttribute('style');
    });
    doc.body.querySelectorAll('*').forEach(el => {
        Array.from(el.attributes).forEach(attr => {
            const name = attr.name.toLowerCase();
            if (name.startsWith('on')) el.removeAttribute(attr.name);
            // 스킴 안에 탭·개행을 끼우면 정규식 비교를 빠져나가지만 브라우저는 javascript: 로 해석한다.
            // 공용 판정(isSafeUrl)이 공백류를 걷어낸 뒤 허용 목록으로 검사한다.
            else if ((name === 'href' || name === 'src' || name === 'xlink:href' || name === 'srcdoc' ||
                      name === 'formaction' || name === 'srcset' || name === 'action' || name === 'data') &&
                     !isSafeUrl(attr.value)) el.removeAttribute(attr.name);
        });
    });
    return doc.body.innerHTML;
}

export function sanitizeEntryHtml(html) {
    if (!html) return '';
    // 정화한 결과를 다시 읽었을 때 모양이 또 바뀌면, 화면에서도 정화 때와 다르게 읽힐 수 있다는 뜻이다.
    // 더 바뀌지 않을 때까지 되풀이하고, 끝내 굳지 않으면 글자만 남긴다.
    let out = sanitizeEntryHtmlOnce(html);
    for (let i = 0; i < 3; i++) {
        const again = sanitizeEntryHtmlOnce(out);
        if (again === out) return out;
        out = again;
    }
    const text = new DOMParser().parseFromString(out, 'text/html').body.textContent || '';
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const TRANSIENT_CLASSES = ['scrolled-end', 'selected-cell', 'selecting-cells', 'tt-row-mark', 'tt-col-mark', 'tt-cell-mark'];
const TRANSIENT_CLASS_SELECTOR = TRANSIENT_CLASSES.map(c => '.' + c).join(', ');

/**
 * 본문 요소를 복제하여 책 모드 레이아웃 흔적(축소된 이미지 크기, data-book-* 속성)을
 * 제거한 깨끗한 HTML을 반환합니다. 저장 시 사용.
 */
export function getCleanBodyHtml(bodyEl) {
    if (!bodyEl) return '';
    // 책 모드 흔적(data-book-*)이 없으면 전체 복제 없이 innerHTML을 그대로 사용
    // (일반 편집 중 매 저장마다 대용량 본문을 깊은 복제하던 비용 제거 → 타이핑 끊김 완화)
    // 계산식을 고치는 중인 칸은 화면에 식이 보이고 있다. 그대로 저장하면
    // 결과가 아니라 식 글자가 저장되므로, 저장본에서는 결과로 되돌린다.
    const editingFormula = bodyEl.querySelector('[data-editing-formula="1"]');
    const hasBookArtifacts = state.currentViewMode === 'book'
        || state.currentViewMode === 'book-edit'
        || !!bodyEl.querySelector('[data-book-orig-width]');
    // 화면에서만 잠깐 붙는 표시(표 가로 스크롤 끝, 칸 고르기, 표 도구가 가리키는 줄·칸)는 저장하지 않는다.
    // 저장하면 읽기만 해도 본문이 바뀐 것으로 보여 수정 시각이 갱신됐다.
    const hasTransient = !!bodyEl.querySelector(TRANSIENT_CLASS_SELECTOR);
    if (!hasBookArtifacts && !editingFormula && !hasTransient) return bodyEl.innerHTML;
    const clone = bodyEl.cloneNode(true);
    clone.querySelectorAll(TRANSIENT_CLASS_SELECTOR).forEach(el => {
        el.classList.remove(...TRANSIENT_CLASSES);
        if (el.classList.length === 0) el.removeAttribute('class');
    });
    clone.querySelectorAll('img').forEach(img => {
        if (img.dataset.bookOrigWidth !== undefined) {
            img.style.width = img.dataset.bookOrigWidth || '';
            img.style.height = img.dataset.bookOrigHeight || '';
            img.style.maxWidth = '';
            img.style.maxHeight = '';
        }
    });
    clone.querySelectorAll('[data-editing-formula]').forEach(cell => {
        delete cell.dataset.editingFormula;
    });
    clone.querySelectorAll('table').forEach(recalcTable);
    clone.querySelectorAll('*').forEach(el => {
        Array.from(el.attributes).forEach(attr => {
            if (attr.name.startsWith('data-book-')) el.removeAttribute(attr.name);
        });
    });
    return clone.innerHTML;
}

export function openEditor(isEdit, entryData) {
    hideTransientPopups(); // 홈 화면에서 열려 있던 팝업/메뉴를 닫고 에디터로 진입
    state.isEditMode = isEdit; const writeModal = document.getElementById('write-modal'); openModal(writeModal); clearBookViewportFrame(); clearBookLift(); writeModal.scrollTop = 0; currentBookPageIndex = 0; bookFollowRange = null; savedRange = null; lastEditorRange = null; imageInsertRange = null; setupBasicHandling();
    // 이전 글의 TTS 구간이 남아 새 글을 엉뚱한 위치부터 읽는 것을 방지
    import('./tts.js').then(m => m.clearTTSRangeForNewEntry && m.clearTTSRangeForNewEntry()).catch(() => {});
    // 이전 글의 맞춤법 검사 결과(밑줄·목록)도 지운다
    import('./spellcheck.js').then(m => m.resetSpellcheck && m.resetSpellcheck()).catch(() => {});
    const catName = state.allCategories.find(c => c.id === state.currentCategory)?.name || '기록';
    document.getElementById('display-category').innerText = catName; document.getElementById('display-date').innerText = entryData ? entryData.date : new Date().toLocaleDateString('ko-KR');
    const editTitle = document.getElementById('edit-title'), editSubtitle = document.getElementById('edit-subtitle'), editBody = document.getElementById('editor-body');
    
    if(isEdit && entryData) {
        state.editingId = entryData.id;
        editTitle.value = entryData.title || '';
        editSubtitle.value = entryData.subtitle || ''; 
        editBody.innerHTML = sanitizeEntryHtml(entryData.body || '');
        recalcAll(editBody);   // 저장된 결과가 지금 숫자와 어긋나지 않도록
        linkifyContents(editBody, true);
        setupTableWrapperScroll(editBody);
        state.currentFontFamily = entryData.fontFamily || 'Pretendard';
        state.currentFontSize = entryData.fontSize || 16;
        applyFontStyle(state.currentFontFamily, state.currentFontSize); 
    }
    else {
        state.editingId = Date.now().toString();
        editTitle.value = ''; editSubtitle.value = ''; editBody.innerHTML = '';
        state.currentFontFamily = 'Pretendard';
        state.currentFontSize = 16;
        applyFontStyle('Pretendard', 16); 
        // 그사이 벌써 본문을 눌러 쓰기 시작했으면 커서를 빼앗지 않는다
        setTimeout(() => { if (document.activeElement !== editBody) editTitle.focus(); }, 100);
    }
    
    const sizeInput = document.getElementById('font-size-input');
    if (sizeInput) sizeInput.value = state.currentFontSize;
    const fontSelect = document.getElementById('font-selector');
    if (fontSelect) fontSelect.value = state.currentFontFamily;

    toggleViewMode('default');

    // 초기 상태 저장 (Undo 히스토리 시작점)
    saveInitialState();
    snapshotOpenedEntry(isEdit ? entryData : null);
}

// 글을 연 직후의 모습. 열면서 화면에서만 붙는 것(주소를 링크로 바꾸기, 기본 글꼴 채우기, 표 계산 다시 하기)이
// 있어서, 읽기만 하고 닫아도 '바뀐 글'로 저장되어 수정 시각이 갱신됐다. 그러면 수정순 목록에서 맨 위로 올라가고,
// 두 기기에서 같은 글을 읽기만 해도 '동기화 충돌 사본'이 생길 수 있었다. 닫을 때 이 모습과 같으면 저장하지 않는다.
let openedSnapshot = null;
function snapshotOpenedEntry(entry) {
    const editBody = document.getElementById('editor-body');
    if (!entry || !editBody) { openedSnapshot = null; return; }
    openedSnapshot = {
        id: entry.id,
        stored: { title: entry.title, subtitle: entry.subtitle, body: entry.body, fontFamily: entry.fontFamily, fontSize: entry.fontSize },
        title: document.getElementById('edit-title')?.value ?? '',
        subtitle: document.getElementById('edit-subtitle')?.value ?? '',
        body: getCleanBodyHtml(editBody),
        fontFamily: state.currentFontFamily,
        fontSize: state.currentFontSize
    };
}

/** 저장하려는 내용이 글을 연 뒤로 손대지 않은 그대로인가 (data.js의 saveEntry가 씀) */
export function isUnchangedSinceOpen(stored, title, subtitle, body) {
    const o = openedSnapshot;
    if (!o || !stored || o.id !== stored.id) return false;
    // 그사이 이 글이 다른 곳(자동 저장·동기화)에서 바뀌었으면 기준으로 쓸 수 없다 (되돌린 편집을 놓치지 않게)
    const s = o.stored;
    if (stored.title !== s.title || stored.subtitle !== s.subtitle || stored.body !== s.body
        || stored.fontFamily !== s.fontFamily || stored.fontSize !== s.fontSize) return false;
    return title === o.title && subtitle === o.subtitle && body === o.body
        && state.currentFontFamily === o.fontFamily && state.currentFontSize === o.fontSize;
}

// 충돌 해소 시 다른 기기의 내용을 에디터에 강제로 다시 불러온다 (포커스 여부와 무관하게 교체)
export function reloadEntryIntoEditor(entry) {
    const writeModal = document.getElementById('write-modal');
    if (!writeModal || writeModal.classList.contains('hidden') || !entry) return;
    const editTitle = document.getElementById('edit-title'), editSubtitle = document.getElementById('edit-subtitle'), editBody = document.getElementById('editor-body');
    if (editTitle) editTitle.value = entry.title || '';
    if (editSubtitle) editSubtitle.value = entry.subtitle || '';
    if (editBody) {
        editBody.innerHTML = sanitizeEntryHtml(entry.body || '');
        bookFollowRange = null; // 잡아 둔 글자 자리는 바뀐 본문에 없다
        linkifyContents(editBody, true);
        setupTableWrapperScroll(editBody);
    }
    state.editingId = entry.id;
    lastLocalEditTime = 0; // 외부 내용으로 교체했으므로 로컬 편집 보호창 해제
    // 대기 중이던 자동저장이 방금 불러온 내용을 새 타임스탬프로 되올리지 않도록 취소
    if (autoSaveTimer) { clearTimeout(autoSaveTimer); autoSaveTimer = null; }
    // 본문을 통째로 교체했으므로 실행취소 히스토리를 새로 시작 (이전 로컬 편집 복원 방지)
    saveInitialState();
    snapshotOpenedEntry(entry);
    // 책 모드였다면 레이아웃·페이지 내비를 다시 계산
    if (state.currentViewMode === 'book' || state.currentViewMode === 'book-edit') {
        updateBookLayout();
        updateBookNav();
    }
}

export function refreshEditorContent() {
    const writeModal = document.getElementById('write-modal');
    if (!writeModal || writeModal.classList.contains('hidden') || !state.editingId) return;
    // 최근 로컬 편집 후 5초 이내이면 동기화로 인한 덮어쓰기 방지
    if (Date.now() - lastLocalEditTime < 5000) return;
    // 표 편집 모달이 열려있으면 덮어쓰기 방지
    const tableModal = document.getElementById('table-modal');
    if (tableModal && !tableModal.classList.contains('hidden')) return;
    const latestEntry = state.entries.find(e => e.id === state.editingId);
    if (!latestEntry) return;
    const editTitle = document.getElementById('edit-title'), editSubtitle = document.getElementById('edit-subtitle'), editBody = document.getElementById('editor-body');
    if (!editTitle || !editSubtitle || !editBody) return;
    const isEditableMode = state.currentViewMode === 'default' || state.currentViewMode === 'book-edit';
    if (!isEditableMode || document.activeElement !== editBody) {
        // 제목을 비워 둔 글은 '제목 없음'으로 저장된다. 그것을 제목 칸에 그대로 채우면 사용자가 쓴 것처럼 보였다.
        const emptyTitleSaved = !editTitle.value && latestEntry.title === '제목 없음';
        if (editTitle.value !== latestEntry.title && !emptyTitleSaved) editTitle.value = latestEntry.title || '';
        if (editSubtitle.value !== latestEntry.subtitle) editSubtitle.value = latestEntry.subtitle || '';
        // 편집 가능한 모드에서는 본문을 자동 교체하지 않음 (편집 중인 글 보호 — 충돌은 동기화가 사본으로 남긴다)
        // 책 모드에서는 정리된 형태로 비교해 불필요한 재설정(커서/스크롤 흔들림) 방지
        if (!isEditableMode && getCleanBodyHtml(editBody) !== latestEntry.body) {
            editBody.innerHTML = sanitizeEntryHtml(latestEntry.body || '');
            bookFollowRange = null; // 잡아 둔 글자 자리는 바뀐 본문에 없다
            linkifyContents(editBody);
            setupTableWrapperScroll(editBody);
            // 새 본문의 이미지 크기·쪽 나눔을 다시 계산해야 쪽 밖으로 넘치지 않는다 (reloadEntryIntoEditor와 동일)
            if (state.currentViewMode === 'book' || state.currentViewMode === 'book-edit') { updateBookLayout(); updateBookNav(); }
            // 읽기 화면의 본문을 받아 온 글로 통째로 바꿨으니 '연 직후 모습'도 새로 잡는다
            // (편집 가능한 화면에서는 본문을 바꾸지 않으므로 기준도 그대로 둔다 — 쓰던 내용을 놓치지 않게)
            snapshotOpenedEntry(latestEntry);
            // 되돌리기도 새로 시작한다. 안 그러면 되돌리기가 받아 오기 전의 옛글을 불러와 다른 기기의 편집을 덮었다.
            saveInitialState();
        }
    }
}

/** 도구 막대를 접거나 펴고, 접기 단추의 화살표도 맞춘다 (모드를 바꿀 때 화살표만 예전 상태로 남지 않게) */
function setToolbarCollapsed(toolbar, collapsed) {
    if (!toolbar) return;
    toolbar.classList.toggle('collapsed', collapsed);
    const icon = toolbar.querySelector('#toolbar-toggle-btn i');
    if (icon) icon.className = collapsed ? 'ph ph-caret-down' : 'ph ph-caret-up';
}

export function toggleViewMode(mode) {
    const container = document.getElementById('editor-container'), writeModal = document.getElementById('write-modal'), editBody = document.getElementById('editor-body'), editTitle = document.getElementById('edit-title'), editSubtitle = document.getElementById('edit-subtitle'), editorToolbar = document.getElementById('editor-toolbar');
    const wasBookMode = state.currentViewMode === 'book' || state.currentViewMode === 'book-edit', oldScrollTop = container ? container.scrollTop : 0, oldHeight = container ? container.clientHeight : 0, lastPageIndex = currentBookPageIndex;
    const isBookToBook = wasBookMode && (mode === 'book' || mode === 'book-edit');
    const willBeBookMode = mode === 'book' || mode === 'book-edit';
    // 편집(default) ↔ 보기(readOnly)는 본문 레이아웃이 동일한 흐름 모드 전환 → 보던 스크롤 위치를 그대로 유지
    const isFlowToFlow = !wasBookMode && !willBeBookMode;
    const anchor = (isBookToBook || isFlowToFlow) ? null : findVisibleAnchor();
    // 책 편집 → 책 읽기: 지금 화면의 글자 자리(커서가 이 쪽에 있으면 커서)를 잡아 둔다.
    // 두 모드는 쪽 나눔이 같아 같은 쪽을 그대로 보여 주면 되지만, 폰에서는 곧이어 자판이 내려가며
    // 쪽이 다시 나뉜다. 그때 이 자리가 든 쪽으로 간다 (handleBookResize).
    bookFollowRange = (state.currentViewMode === 'book-edit' && mode === 'book') ? captureBookFollowRange() : null;
    // 편집 모드에서 벗어날 때 보류 중인 자동 저장을 즉시 반영 (디바운스 중 모드 전환으로 인한 편집 유실 방지)
    const wasEditable = state.currentViewMode === 'default' || state.currentViewMode === 'book-edit';
    const willBeEditable = mode === 'default' || mode === 'book-edit';
    if (wasEditable && !willBeEditable && !state.isShareView) {
        // 편집을 마치면 바로 올린다 (다른 기기와 충돌하면 두 판을 모두 남긴다 — drive.js)
        if (autoSaveTimer) {
            clearTimeout(autoSaveTimer);
            autoSaveTimer = null;
            saveEntry()
                .then(() => syncNow())
                .catch(err => console.error('자동 저장 실패:', err));
        } else {
            syncNow();
        }
    }
    state.currentViewMode = mode;
    // 음성 읽기(tts.js)가 듣는다 — 편집 모드로 바뀌면 음성을 멈추고 음성 바를 닫는다 (음성 버튼으로 들어간 때는 계속 읽는다)
    window.dispatchEvent(new CustomEvent('view-mode-change', { detail: mode }));
    hideTableTools(); // 모드가 바뀌면 표 도구 바는 닫는다 (읽기 모드에서 뜨지 않도록)
    const btnReadOnly = document.getElementById('btn-readonly'), btnBookMode = document.getElementById('btn-bookmode');
    if(btnReadOnly) btnReadOnly.classList.toggle('active', mode === 'readOnly');
    if(btnBookMode) btnBookMode.classList.toggle('active', mode === 'book' || mode === 'book-edit');
    if(!isBookToBook && container) { clearBookLift(); container.style.removeProperty('height'); container.style.overflow = ''; container.style.columnWidth = ''; container.style.columnGap = ''; container.scrollLeft = 0; }
    if (wasBookMode && !isBookToBook) { const body = document.getElementById('editor-body'); if (body) body.querySelectorAll('img').forEach(img => { if (img.dataset.bookOrigWidth === undefined) return; /* 책 배치를 거치지 않은 사진은 크기를 그대로 둔다 (예전에는 '' 로 지워졌다) */ img.style.maxHeight = ''; img.style.maxWidth = ''; img.style.width = img.dataset.bookOrigWidth || ''; img.style.height = img.dataset.bookOrigHeight || ''; delete img.dataset.bookOrigWidth; delete img.dataset.bookOrigHeight; delete img.dataset.bookTargetW; delete img.dataset.bookTargetH; }); }
    writeModal.classList.remove('mode-read-only', 'mode-book', 'mode-book-edit');
    if (!wasBookMode && (mode === 'book' || mode === 'book-edit')) {
        // 책 모드 진입 직전(기본 레이아웃 상태)에서 이미지 렌더링 크기를 기록해 둔다.
        captureBookTargetSizes();
    }
    document.querySelectorAll('.book-nav, #page-indicator, #book-slider-container, #btn-scroll-top').forEach(el => el.classList.add('hidden'));
    hideSelection();
    toggleBookEventListeners(mode === 'book' || mode === 'book-edit');
    if (mode === 'book') {
        editTitle.readOnly = true; editSubtitle.readOnly = true; editBody.contentEditable = "false";
        linkifyContents(editBody);
        writeModal.classList.add('mode-book');
        updateBookLayout();
        setToolbarCollapsed(editorToolbar, true);
        if (!isBookToBook) {
            if (!scrollAnchorIntoView(anchor, 'book')) {
                if (!wasBookMode && oldHeight > 0) currentBookPageIndex = Math.floor(oldScrollTop / oldHeight);
                if (container) container.scrollLeft = currentBookPageIndex * Math.floor(container.clientWidth);
            }
        } else if (container) {
            // 책 편집 → 책 읽기: 보던 쪽에 그대로 머문다 (두 모드는 쪽 나눔이 같다).
            // 위에서 모드 클래스를 잠깐 뗀 사이 화면 틀을 맞추느라(syncBookViewportFrame) 책 모양이 아닌 채로
            // 배치가 한 번 일어나 가로 스크롤이 줄어든다. 되돌려 두지 않으면 한 쪽쯤 앞으로 밀려 열렸다.
            container.scrollLeft = currentBookPageIndex * Math.floor(container.clientWidth);
        }
        updateBookNav();
    }
    else if (mode === 'book-edit') {
        editTitle.readOnly = false; editSubtitle.readOnly = false; editBody.contentEditable = "true";
        writeModal.classList.add('mode-book', 'mode-book-edit');
        // 스크롤 편집처럼 도구 막대를 펼친다. 막대 자리는 책 읽기에서도 비워 두었으므로
        // 쪽 크기가 그대로라, 같은 쪽에 같은 글이 같은 자리에 보인다.
        setToolbarCollapsed(editorToolbar, false);
        updateBookLayout();
        if (isBookToBook && container) container.scrollLeft = currentBookPageIndex * Math.floor(container.clientWidth);
        updateBookNav();
        updateBookLift({ fromZero: true, animate: false });   // 책 모양이 다 잡힌 뒤에 맞춘다
    }
    else if (mode === 'readOnly') {
        editTitle.readOnly = true; editSubtitle.readOnly = true; editBody.contentEditable = "false";
        linkifyContents(editBody);
        writeModal.classList.add('mode-read-only');
        setToolbarCollapsed(editorToolbar, true);
        requestAnimationFrame(() => {
            // 편집↔보기는 동일한 흐름 레이아웃이므로 보던 위치를 그대로 유지 (앵커 추정으로 인한 튕김 방지)
            if (isFlowToFlow) { if (container) container.scrollTop = oldScrollTop; }
            else if (!scrollAnchorIntoView(anchor, 'normal') && wasBookMode && container) {
                container.scrollTop = lastPageIndex * oldHeight;
            }
        });
    }
    else {
        editTitle.readOnly = false; editSubtitle.readOnly = false; editBody.contentEditable = "true";
        setToolbarCollapsed(editorToolbar, false);
        requestAnimationFrame(() => {
            if (isFlowToFlow) { if (container) container.scrollTop = oldScrollTop; }
            else if (!scrollAnchorIntoView(anchor, 'normal') && wasBookMode && container) {
                container.scrollTop = lastPageIndex * oldHeight;
            }
        });
    }
}

export function formatDoc(cmd, value = null) { 
    const editor = document.getElementById('editor-body'); if (!editor) return;

    if (cmd === 'undo') {
        if (performUndo()) {
            triggerAutoSave();
        }
        return;
    }
    if (cmd === 'redo') {
        if (performRedo()) {
            triggerAutoSave();
        }
        return;
    }

    saveBeforeChange('format');
    if (!document.activeElement?.closest('#editor-body')) editor.focus();

    if (cmd.startsWith('justify')) {
        const selectedCells = document.querySelectorAll('td.selected-cell');
        const alignMap = { 'justifyLeft': 'left', 'justifyCenter': 'center', 'justifyRight': 'right' };
        const alignValue = alignMap[cmd];
        if (selectedCells.length > 0) { selectedCells.forEach(cell => cell.style.textAlign = alignValue); }
        else if (currentSelectedElement && currentSelectedElement.tagName === 'IMG') {
            const img = currentSelectedElement;
            img.style.display = 'block';
            if (alignValue === 'left') { img.style.marginLeft = '0'; img.style.marginRight = 'auto'; }
            else if (alignValue === 'right') { img.style.marginLeft = 'auto'; img.style.marginRight = '0'; }
            else { img.style.marginLeft = 'auto'; img.style.marginRight = 'auto'; }
            updateSelectionBox();
        }
        else { const selection = window.getSelection(); const td = selection.anchorNode?.nodeType === 3 ? selection.anchorNode.parentElement?.closest('td') : selection.anchorNode?.closest('td'); if (td) td.style.textAlign = alignValue; else execFormat(cmd, value); }
    } else {
        let targetCells = Array.from(document.querySelectorAll('td.selected-cell'));
        // 셀을 따로 고르지 않고 '표'만 선택한 상태에서 단축키를 누른 경우 → 표 전체에 적용
        if (targetCells.length === 0 && currentSelectedElement && currentSelectedElement.tagName === 'TABLE') {
            const sel0 = window.getSelection();
            const hasTextSelection = sel0 && sel0.rangeCount > 0 && !sel0.getRangeAt(0).collapsed;
            const caretInTable = sel0 && sel0.rangeCount > 0 &&
                currentSelectedElement.contains(sel0.getRangeAt(0).startContainer);
            if (!hasTextSelection && !caretInTable) {
                targetCells = Array.from(currentSelectedElement.querySelectorAll('td'));
            }
        }
        if (targetCells.length > 0) {
            const sel = window.getSelection();
            targetCells.forEach(cell => {
                const range = document.createRange(); range.selectNodeContents(cell);
                sel.removeAllRanges(); sel.addRange(range);
                execFormat(cmd, value);
            });
        } else { execFormat(cmd, value); }
    }
    triggerAutoSave(); 
}

// 서식을 입히는 동안 생기는 input 이벤트를 '친 글'로 보지 않게 하는 표시
let applyingFormat = false;
function execFormat(cmd, value) {
    applyingFormat = true;
    try { return document.execCommand(cmd, false, value); } finally { applyingFormat = false; }
}

/** 고른 표 칸이 있으면 그 칸들의 글자 모양만 바꾼다 (없으면 false) */
function styleSelectedCells(prop, value) {
    const cells = document.querySelectorAll('#editor-body td.selected-cell, #editor-body th.selected-cell');
    cells.forEach(cell => {
        cell.style[prop] = value;
        cell.querySelectorAll('[style]').forEach(el => { el.style[prop] = ''; });   // 안쪽 글자에 따로 준 모양이 이기지 않게
    });
    return cells.length > 0;
}

export function changeGlobalFontSize(newSize) {
    const selection = window.getSelection();
    const size = parseInt(newSize);
    if (isNaN(size) || size < 1) return;

    // 글 전체 기본 크기(state)는 선택 없이 바꿀 때만 바꾼다.
    // 일부 글자만 바꿨는데 state까지 바뀌면, 저장 후 다시 열 때 글 전체가 그 크기로 열린다.
    saveBeforeChange('fontSize');

    // 글자 크기 입력칸 업데이트
    const sizeInput = document.getElementById('font-size-input');
    if (sizeInput) sizeInput.value = size;

    if (styleSelectedCells('fontSize', size + 'px')) {
        // 표의 칸을 골랐으면 그 칸들만 바꾼다 (예전에는 글 전체 크기가 바뀌었다)
    } else if (selection.rangeCount > 0 && selection.toString().length > 0) {
        execFormat('fontSize', '7');
        const fontTags = document.querySelectorAll('font[size="7"]');
        const newSpans = [];
        fontTags.forEach(t => {
            const span = document.createElement('span');
            span.style.fontSize = size + 'px';
            span.innerHTML = t.innerHTML;
            t.parentNode.replaceChild(span, t);
            newSpans.push(span);
        });
        // 선택 영역 복원 (span 내부를 선택해야 detectSelectionFontSize가 올바른 크기를 감지)
        if (newSpans.length > 0) {
            const newRange = document.createRange();
            const firstSpan = newSpans[0];
            const lastSpan = newSpans[newSpans.length - 1];
            newRange.setStart(firstSpan, 0);
            newRange.setEnd(lastSpan, lastSpan.childNodes.length);
            selection.removeAllRanges();
            selection.addRange(newRange);
        }
    } else {
        // 손글씨 글꼴은 4px 크게 보여 준다(applyFontStyle). 그만큼 빼고 저장해야 다시 열었을 때 더 커지지 않는다.
        applyFontStyle(state.currentFontFamily, Math.max(1, state.currentFontFamily === 'Nanum Pen Script' ? size - 4 : size));
    }
    triggerAutoSave();
}

export function changeGlobalFontFamily(newFont) {
    const selection = window.getSelection();
    // 일부 글자만 바꿀 때는 글 전체 기본 글꼴(state)을 건드리지 않는다 (applyFontStyle이 전체 변경 시 갱신)
    saveBeforeChange('fontFamily');

    if (styleSelectedCells('fontFamily', newFont)) {
        // 표의 칸을 골랐으면 그 칸들만 바꾼다
    } else if (selection.rangeCount > 0 && selection.toString().length > 0) {
        execFormat('fontName', 'temp_font');
        const fontTags = document.querySelectorAll('font[face="temp_font"]');
        fontTags.forEach(t => {
            const span = document.createElement('span');
            span.style.fontFamily = newFont;
            span.innerHTML = t.innerHTML;
            t.parentNode.replaceChild(span, t);
        });
    } else {
        applyFontStyle(newFont, state.currentFontSize);
    }
    triggerAutoSave();
}

/**
 * [중요] 제목과 소제목은 글꼴만 변경하고 크기는 고정
 */
export function applyFontStyle(f, s) { 
    state.currentFontFamily = f; state.currentFontSize = s; 
    const body = document.getElementById('editor-body'), title = document.getElementById('edit-title'), subtitle = document.getElementById('edit-subtitle');
    const isHand = (f === 'Nanum Pen Script'); const baseSize = isHand ? s + 4 : s;
    
    if(body) { 
        body.style.fontFamily = f; 
        body.style.fontSize = baseSize + 'px'; 
    }
    // 제목과 소제목은 글꼴만 업데이트 (크기는 CSS !important로 고정됨)
    if(title) { 
        title.style.fontFamily = f; 
    }
    if(subtitle) { 
        subtitle.style.fontFamily = f; 
    }
}

/**
 * MS Word 스타일 글자 크기 단계별 증가
 */
const FONT_SIZE_PRESETS = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];

export function increaseFontSize() {
    const current = detectSelectionFontSize() || state.currentFontSize;
    let next = FONT_SIZE_PRESETS.find(s => s > current);
    if (!next) next = Math.min(current + 2, 200);
    const sizeInput = document.getElementById('font-size-input');
    if (sizeInput) sizeInput.value = next;
    changeGlobalFontSize(next);
}

export function decreaseFontSize() {
    const current = detectSelectionFontSize() || state.currentFontSize;
    let next = [...FONT_SIZE_PRESETS].reverse().find(s => s < current);
    if (!next) next = Math.max(current - 1, 1);
    const sizeInput = document.getElementById('font-size-input');
    if (sizeInput) sizeInput.value = next;
    changeGlobalFontSize(next);
}

/**
 * 현재 선택 영역 또는 커서 위치의 글자 크기를 감지합니다.
 */
export function detectSelectionFontSize() {
    const selection = window.getSelection();
    if (!selection.rangeCount) return state.currentFontSize;

    let node = selection.anchorNode;
    if (!node) return state.currentFontSize;
    if (node.nodeType === 3) node = node.parentElement;
    if (!node) return state.currentFontSize;

    // editor-body 안에 있는지 확인
    const editorBody = document.getElementById('editor-body');
    if (!editorBody || !editorBody.contains(node)) return state.currentFontSize;

    const computed = window.getComputedStyle(node);
    const px = parseFloat(computed.fontSize);
    return Math.round(px) || state.currentFontSize;
}

/* --- 리사이징 및 기타 유틸리티 --- */
function selectElement(el) { currentSelectedElement = el; createSelectionUI(); updateSelectionBox(); }
function hideSelection() {
    hideTableTools(); 
    currentSelectedElement = null; 
    ['img-selection-box','resize-handle','img-delete-btn','img-resize-group'].forEach(cls => { 
        document.querySelectorAll('.'+cls).forEach(e => e.style.display = 'none'); 
    }); 
    // 툴바의 표 편집 버튼 숨김
    const toolbarTableEditBtn = document.getElementById('toolbar-table-edit-btn');
    if (toolbarTableEditBtn) toolbarTableEditBtn.style.display = 'none';
}

/**
 * 현재 커서가 있는 셀의 표를 선택
 */
function selectTableFromCell(cell) {
    if (!cell) return;
    const table = cell.closest('table');
    if (table) {
        currentSelectedElement = table;
        lastClickedCell = cell;
        createSelectionUI();
        updateSelectionBox();
        updateTableTools();
    }
}

function createSelectionUI() {
    if (!selectionBox) {
        selectionBox = document.createElement('div'); selectionBox.className = 'img-selection-box'; document.body.appendChild(selectionBox);
        resizeHandle = document.createElement('div'); resizeHandle.className = 'resize-handle se'; document.body.appendChild(resizeHandle);
        resizeHandle.onmousedown = (e) => startResize(e);
        resizeHandle.ontouchstart = (e) => startResizeTouch(e);
        deleteBtn = document.createElement('button'); deleteBtn.className = 'img-delete-btn'; deleteBtn.innerHTML = '<i class="ph ph-trash"></i> 삭제'; document.body.appendChild(deleteBtn);
        deleteBtn.onclick = () => { saveBeforeChange('delete'); deleteSelectedElement(); };
        resizeBtnGroup = document.createElement('div'); resizeBtnGroup.className = 'img-resize-group';
        [25, 50, 75, 100].forEach(size => { 
            const btn = document.createElement('button'); 
            btn.className = 'img-resize-btn'; 
            btn.innerText = size + '%'; 
            btn.onclick = () => { 
                if (currentSelectedElement) { 
                    saveBeforeChange('resize'); 
                    currentSelectedElement.style.width = size + '%'; 
                    currentSelectedElement.style.height = 'auto'; 
                    // 표인 경우 table-layout도 설정
                    if (currentSelectedElement.tagName === 'TABLE') {
                        currentSelectedElement.style.tableLayout = 'fixed';
                    }
                    markBookImageResized(currentSelectedElement);
                    updateSelectionBox();
                    triggerAutoSave();
                } 
            }; 
            resizeBtnGroup.appendChild(btn);
        });
        // 자르기(다시 자르기) 버튼 — 이미지에서만 표시
        cropBtn = document.createElement('button');
        cropBtn.className = 'img-resize-btn img-crop-btn';
        cropBtn.innerHTML = '<i class="ph ph-crop"></i> 자르기';
        cropBtn.onclick = () => {
            const img = currentSelectedElement;
            if (!img || img.tagName !== 'IMG' || typeof window.openImageCropper !== 'function') return;
            saveBeforeChange('crop');
            window.openImageCropper(img.src, (result, wasCropped) => {
                if (!wasCropped || !result) return;
                // 자르기 결과는 원본 해상도 무손실 PNG라 그대로 넣으면 본문이 수 MB로 불어난다.
                // 새로 삽입하는 경로와 동일한 상한(1280px)을 적용한 뒤 넣는다.
                const apply = (src) => {
                    img.style.height = 'auto'; // 비율이 바뀌었으므로 세로 자동
                    img.addEventListener('load', () => { updateSelectionBox(); markBookImageResized(img); }, { once: true });
                    img.src = src;
                    updateSelectionBox();
                    triggerAutoSave();
                };
                if (typeof window.compressImageDataUrl === 'function') {
                    window.compressImageDataUrl(result, 1280, 0.82).then(apply).catch(() => apply(result));
                } else {
                    apply(result);
                }
            });
        };
        resizeBtnGroup.appendChild(cropBtn);
        document.body.appendChild(resizeBtnGroup);
    }
    const isTable = !!(currentSelectedElement && currentSelectedElement.tagName === 'TABLE');
    selectionBox.style.display = 'block';
    resizeHandle.style.display = 'block';
    // 표는 표 도구 바에 폭·삭제가 이미 있으므로 이 떠 있는 버튼들은 감춘다 (겹쳐 보이던 문제).
    // 이미지에는 그대로 필요하므로 이미지일 때만 표시한다.
    deleteBtn.style.display = isTable ? 'none' : 'flex';
    resizeBtnGroup.style.display = isTable ? 'none' : 'flex';
    // 자르기 버튼은 이미지일 때만 노출
    if (cropBtn) cropBtn.style.display = (currentSelectedElement && currentSelectedElement.tagName === 'IMG') ? 'flex' : 'none';
    
    // 툴바의 표 편집 버튼 표시/숨김
    const toolbarTableEditBtn = document.getElementById('toolbar-table-edit-btn');
    if (toolbarTableEditBtn) {
        toolbarTableEditBtn.style.display = currentSelectedElement.tagName === 'TABLE' ? 'flex' : 'none';
    }
}
// 선택된 요소가 본문 영역 안에서 실제로 보이는지 (스크롤로 위/아래로 벗어났는지)
function isSelectionInView(rect) {
    const container = document.getElementById('editor-container');
    if (!container) return true;
    const cr = container.getBoundingClientRect();
    // 조금이라도 겹쳐 있으면 보이는 것으로 본다
    return rect.bottom > cr.top + 2 && rect.top < cr.bottom - 2;
}

function updateSelectionBox() {
    if (!currentSelectedElement || !selectionBox) return;
    // 오버레이들은 position:fixed 라 '뷰포트 좌표'를 그대로 쓴다.
    // 예전에는 absolute + window.scrollY 보정이었는데, 조상에 위치·transform이 걸리거나
    // 스크롤 상태가 얽히면 박스가 엉뚱한 자리에 그려졌다. 보정 자체를 없애 그 여지를 제거.
    const rect = currentSelectedElement.getBoundingClientRect();
    const isTable = currentSelectedElement.tagName === 'TABLE';

    // 선택 표시는 document.body에 붙어 있어 본문 영역에 잘리지 않는다.
    // 그래서 표를 선택한 채 맨 위/맨 아래로 스크롤하면 표를 따라간 박스가
    // 헤더 위 등 엉뚱한 자리에 그려졌다. 화면 밖으로 나가면 아예 감춘다.
    const visible = isSelectionInView(rect);
    selectionBox.style.display = visible ? 'block' : 'none';
    resizeHandle.style.display = visible ? 'block' : 'none';
    // 이미지용 떠 있는 버튼들도 함께 (표에서는 원래 감춰져 있다)
    const showFloating = visible && !isTable;
    if (deleteBtn) deleteBtn.style.display = showFloating ? 'flex' : 'none';
    if (resizeBtnGroup) resizeBtnGroup.style.display = showFloating ? 'flex' : 'none';
    if (!visible) return;

    selectionBox.style.top = rect.top + 'px'; selectionBox.style.left = rect.left + 'px';
    selectionBox.style.width = rect.width + 'px'; selectionBox.style.height = rect.height + 'px';
    resizeHandle.style.top = (rect.bottom - 11) + 'px'; resizeHandle.style.left = (rect.right - 11) + 'px';
    const centerX = rect.left + rect.width / 2;
    resizeBtnGroup.style.top = (rect.bottom + 15) + 'px'; resizeBtnGroup.style.left = centerX + 'px';
    deleteBtn.style.top = (rect.bottom + 55) + 'px'; deleteBtn.style.left = centerX + 'px';
}
function deleteSelectedElement() { if (currentSelectedElement) { currentSelectedElement.remove(); hideSelection(); triggerAutoSave(); } }

// 이미지 전체화면 보기 (읽기/책 모드에서 이미지 탭 시) — 다시 탭하면 닫힘
function fullscreenEscHandler(e) { if (e.key === 'Escape') leaveImageFullscreen(); }
function openImageFullscreen(src) {
    if (!src) return;
    if (!imgFullscreenOverlay) {
        imgFullscreenOverlay = document.createElement('div');
        imgFullscreenOverlay.className = 'img-fullscreen-overlay';
        const im = document.createElement('img');
        im.className = 'img-fullscreen-img';
        im.alt = '';
        imgFullscreenOverlay.appendChild(im);
        imgFullscreenOverlay.addEventListener('click', leaveImageFullscreen);
        document.body.appendChild(imgFullscreenOverlay);
    }
    imgFullscreenOverlay.querySelector('img').src = src;
    imgFullscreenOverlay.classList.add('show');
    document.addEventListener('keydown', fullscreenEscHandler);
    // 뒤로가기로 그림만 닫히게 기록을 하나 쌓는다 (안 그러면 뒤로가기가 글을 통째로 닫는다)
    history.pushState({ modal: 'open', image: true }, null, '');
}
export function isImageFullscreenOpen() {
    return !!(imgFullscreenOverlay && imgFullscreenOverlay.classList.contains('show'));
}
/** 눌러서·Esc로 닫을 때: 쌓아 둔 기록을 되돌리면 popstate에서 closeImageFullscreen이 불린다 */
function leaveImageFullscreen() {
    if (history.state && history.state.image) history.back();
    else closeImageFullscreen();
}
export function closeImageFullscreen() {
    if (imgFullscreenOverlay) {
        imgFullscreenOverlay.classList.remove('show');
        // 대용량 base64 이미지가 닫힌 뒤에도 DOM에 남아 메모리를 점유하지 않도록 해제
        const im = imgFullscreenOverlay.querySelector('img');
        if (im) im.src = '';
    }
    document.removeEventListener('keydown', fullscreenEscHandler);
}
let isResizing = false, startX2, startY2, startWidth2, startHeight2;

function startResize(e) { 
    e.preventDefault(); 
    saveBeforeChange('resize'); 
    isResizing = true; 
    startX2 = e.clientX; 
    startY2 = e.clientY; 
    startWidth2 = currentSelectedElement.clientWidth; 
    startHeight2 = currentSelectedElement.clientHeight; 
    if (currentSelectedElement.tagName === 'TABLE') { 
        startTableFontSize = parseInt(window.getComputedStyle(currentSelectedElement).fontSize) || 16; 
        currentSelectedElement.style.tableLayout = 'fixed';
    } 
    document.addEventListener('mousemove', resizing); 
    document.addEventListener('mouseup', stopResize); 
}

function startResizeTouch(e) {
    e.preventDefault();
    saveBeforeChange('resize');
    isResizing = true;
    const touch = e.touches[0];
    startX2 = touch.clientX;
    startY2 = touch.clientY;
    startWidth2 = currentSelectedElement.clientWidth;
    startHeight2 = currentSelectedElement.clientHeight;
    if (currentSelectedElement.tagName === 'TABLE') {
        startTableFontSize = parseInt(window.getComputedStyle(currentSelectedElement).fontSize) || 16;
        currentSelectedElement.style.tableLayout = 'fixed';
    }
    document.addEventListener('touchmove', resizingTouch, { passive: false });
    document.addEventListener('touchend', stopResizeTouch);
}

function resizing(e) {
    if (!isResizing || !currentSelectedElement) return;
    const deltaX = e.clientX - startX2, newWidth = startWidth2 + deltaX, scaleRatio = newWidth / startWidth2, newHeight = startHeight2 + (e.clientY - startY2);
    if (currentSelectedElement.tagName === 'IMG') {
        // 이미지는 가로만 조절하고 세로는 자동(원본 비율 유지) → 찌그러짐 방지
        if (newWidth > 40) { currentSelectedElement.style.width = newWidth + 'px'; currentSelectedElement.style.height = 'auto'; }
        updateSelectionBox();
        return;
    }
    if (newWidth > 50) {
        currentSelectedElement.style.width = newWidth + 'px';
        if (currentSelectedElement.tagName === 'TABLE') {
            currentSelectedElement.style.fontSize = (startTableFontSize * scaleRatio) + 'px';
        }
    }
    if (newHeight > 30) currentSelectedElement.style.height = newHeight + 'px';
    updateSelectionBox();
}

function resizingTouch(e) {
    if (!isResizing || !currentSelectedElement) return;
    e.preventDefault();
    const touch = e.touches[0];
    const deltaX = touch.clientX - startX2, newWidth = startWidth2 + deltaX, scaleRatio = newWidth / startWidth2, newHeight = startHeight2 + (touch.clientY - startY2);
    if (currentSelectedElement.tagName === 'IMG') {
        // 이미지는 가로만 조절하고 세로는 자동(원본 비율 유지)
        if (newWidth > 40) { currentSelectedElement.style.width = newWidth + 'px'; currentSelectedElement.style.height = 'auto'; }
        updateSelectionBox();
        return;
    }
    if (newWidth > 50) {
        currentSelectedElement.style.width = newWidth + 'px';
        if (currentSelectedElement.tagName === 'TABLE') {
            currentSelectedElement.style.fontSize = (startTableFontSize * scaleRatio) + 'px';
        }
    }
    if (newHeight > 30) currentSelectedElement.style.height = newHeight + 'px';
    updateSelectionBox();
}

function stopResize() {
    isResizing = false;
    document.removeEventListener('mousemove', resizing);
    document.removeEventListener('mouseup', stopResize);
    markBookImageResized(currentSelectedElement);
    triggerAutoSave();
}

function stopResizeTouch() {
    isResizing = false;
    document.removeEventListener('touchmove', resizingTouch);
    document.removeEventListener('touchend', stopResizeTouch);
    markBookImageResized(currentSelectedElement);
    triggerAutoSave();
}

// ── 표 격자 계산 ───────────────────────────────────────────────
// colspan/rowspan이 있으면 tr.cells의 인덱스와 화면상의 칸 위치가 어긋난다.
// 실제로 보이는 격자를 만들어 두면 병합된 표에서도 줄·칸을 정확히 넣고 뺄 수 있다.
// grid[r][c] === 그 자리를 차지하는 <td> (병합 셀은 여러 자리에 같은 셀이 들어감)
function buildTableGrid(table) {
    const grid = [];
    const rows = table.rows;
    for (let r = 0; r < rows.length; r++) {
        if (!grid[r]) grid[r] = [];
        let c = 0;
        for (const cell of rows[r].cells) {
            while (grid[r][c]) c++; // 위에서 내려온 rowspan 자리를 건너뜀
            const cs = Math.max(1, cell.colSpan || 1);
            const rs = Math.max(1, cell.rowSpan || 1);
            for (let dr = 0; dr < rs; dr++) {
                const rr = r + dr;
                if (!grid[rr]) grid[rr] = [];
                for (let dc = 0; dc < cs; dc++) grid[rr][c + dc] = cell;
            }
            c += cs;
        }
    }
    const width = grid.reduce((m, row) => Math.max(m, row.length), 0);
    return { grid, rowCount: rows.length, colCount: width };
}

// 셀이 화면상 어느 줄·칸에 있는지 (병합 고려)
function getCellPosition(table, cell) {
    const { grid } = buildTableGrid(table);
    for (let r = 0; r < grid.length; r++) {
        for (let c = 0; c < (grid[r] || []).length; c++) {
            if (grid[r][c] === cell) return { row: r, col: c };
        }
    }
    return null;
}

function makeCell(sample) {
    const td = document.createElement('td');
    td.innerHTML = '<br>';
    if (sample) {
        // 표 서식(테두리·정렬 등)이 새 칸에서도 이어지도록 최소한만 복사
        if (sample.style.textAlign) td.style.textAlign = sample.style.textAlign;
        if (sample.style.width) td.style.width = sample.style.width;
    }
    return td;
}

/** 지정한 줄의 위/아래에 새 줄을 넣는다 (병합 셀 고려) */
function insertRowAt(table, rowIdx, where) {
    const { grid, colCount } = buildTableGrid(table);
    const at = where === 'above' ? rowIdx : rowIdx + 1;
    const newRow = table.insertRow(Math.min(at, table.rows.length));
    for (let c = 0; c < colCount; ) {
        // 새 줄을 가로지르는 rowspan이 있으면 칸을 새로 만들지 않고 rowspan만 늘린다
        const above = at > 0 ? (grid[at - 1] || [])[c] : null;
        const below = (grid[at] || [])[c];
        const spans = above && below && above === below;
        if (spans) {
            above.rowSpan = Math.max(1, above.rowSpan || 1) + 1;
            c += Math.max(1, above.colSpan || 1);
            continue;
        }
        const sample = (grid[rowIdx] || [])[c] || null;
        newRow.appendChild(makeCell(sample));
        c += 1;
    }
    return newRow;
}

/** 지정한 줄을 지운다 (병합 셀 고려) */
function removeRowAt(table, rowIdx) {
    const { grid, colCount } = buildTableGrid(table);
    if (table.rows.length <= 1) return false;
    const handled = new Set();
    for (let c = 0; c < colCount; c++) {
        const cell = (grid[rowIdx] || [])[c];
        if (!cell || handled.has(cell)) continue;
        handled.add(cell);
        const rs = Math.max(1, cell.rowSpan || 1);
        if (rs > 1) {
            // 여러 줄에 걸친 셀: 지우지 않고 높이만 줄인다.
            cell.rowSpan = rs - 1;
            // 지워지는 줄에서 시작하던 셀이면 다음 줄로 옮겨 준다
            if (cell.parentElement === table.rows[rowIdx]) {
                const nextRow = table.rows[rowIdx + 1];
                if (nextRow) {
                    const belowRef = (grid[rowIdx + 1] || []).find((x, i) => i > c && x && x !== cell && x.parentElement === nextRow);
                    nextRow.insertBefore(cell, belowRef || null);
                }
            }
        }
    }
    table.deleteRow(rowIdx);
    return true;
}

/** 지정한 칸의 왼쪽/오른쪽에 새 칸을 넣는다 (병합 셀 고려) */
function insertColumnAt(table, colIdx, where) {
    const { grid, rowCount } = buildTableGrid(table);
    const at = where === 'left' ? colIdx : colIdx + 1;
    const widened = new Set();
    for (let r = 0; r < rowCount; r++) {
        const row = table.rows[r];
        const left = at > 0 ? (grid[r] || [])[at - 1] : null;
        const right = (grid[r] || [])[at];
        if (left && right && left === right) {
            // 삽입 위치를 가로지르는 병합 셀: 칸을 만들지 않고 폭만 늘린다
            if (!widened.has(left)) { left.colSpan = Math.max(1, left.colSpan || 1) + 1; widened.add(left); }
            continue;
        }
        // 그 자리가 위 줄에서 내려온 세로 병합 칸이면, 이 줄에 속한 다음 칸 앞에 넣는다
        // (null이면 줄 끝에 붙어 아래 칸들이 한 칸씩 밀린다)
        const refCell = (grid[r] || []).slice(at).find(x => x && x.parentElement === row) || null;
        const sample = (grid[r] || [])[colIdx] || null;
        row.insertBefore(makeCell(sample), refCell);
    }
}

/** 지정한 칸을 지운다 (병합 셀 고려) */
function removeColumnAt(table, colIdx) {
    const { grid, rowCount, colCount } = buildTableGrid(table);
    if (colCount <= 1) return false;
    const handled = new Set();
    for (let r = 0; r < rowCount; r++) {
        const cell = (grid[r] || [])[colIdx];
        if (!cell || handled.has(cell)) continue;
        handled.add(cell);
        const cs = Math.max(1, cell.colSpan || 1);
        if (cs > 1) cell.colSpan = cs - 1;   // 여러 칸에 걸친 셀은 폭만 줄인다
        else if (cell.parentElement) cell.parentElement.removeChild(cell);
    }
    return true;
}

// ── 표 도구 바 ────────────────────────────────────────────────
// 표 안을 누르면 표 바로 아래(공간이 없으면 위)에 떠서, 지금 어느 줄·칸을 다루는지
// 알려주고 그 자리에서 바로 넣고 뺄 수 있게 한다.
// 예전에는 툴바의 작은 아이콘을 찾아 모달을 열어야 했고, 그 모달이 표를 가려
// 결과를 볼 수 없었다.

function getTableTools() { return document.getElementById('table-tools'); }

// 지금 다루는 줄·칸에 옅은 표시를 넣어, 무엇이 바뀔지 눈으로 알 수 있게 한다
function highlightActiveCells(table, row, col) {
    clearTableHighlight();
    if (!table) return;
    const { grid } = buildTableGrid(table);
    (grid[row] || []).forEach(c => c && c.classList.add('tt-row-mark'));
    grid.forEach(r => { const c = (r || [])[col]; if (c) c.classList.add('tt-col-mark'); });
    const cur = (grid[row] || [])[col];
    if (cur) cur.classList.add('tt-cell-mark');
}

function clearTableHighlight() {
    document.querySelectorAll('.tt-row-mark, .tt-col-mark, .tt-cell-mark').forEach(el => {
        el.classList.remove('tt-row-mark', 'tt-col-mark', 'tt-cell-mark');
    });
}

export function hideTableTools() {
    const tools = getTableTools();
    if (tools) tools.classList.add('hidden');
    const sec = document.getElementById('table-tools-edit');
    const btn = document.getElementById('tt-toggle-edit');
    if (sec) sec.classList.add('hidden');           // 다음에 열 때는 기본(접힌) 상태로
    if (btn) { btn.classList.remove('active'); btn.setAttribute('aria-expanded', 'false'); }
    clearTableHighlight();
}

export function updateTableTools() {
    const tools = getTableTools();
    if (!tools) return;
    // 편집 가능한 모드에서만 (읽기·책 읽기 모드에서는 표시하지 않음)
    const editable = state.currentViewMode === 'default' || state.currentViewMode === 'book-edit';
    const t = editable ? activeTableCell() : null;
    if (!t || !t.table.isConnected) { hideTableTools(); return; }

    const { rowCount, colCount } = buildTableGrid(t.table);
    const posEl = document.getElementById('table-tools-pos');
    const picked = Array.from(t.table.querySelectorAll('td.selected-cell'));
    if (posEl) {
        if (picked.length >= 2) {
            // 여러 칸을 골랐을 때는 자리 대신 고른 것의 요약을 보여 준다.
            // 버튼을 누르기 전에 값이 맞는지 눈으로 확인할 수 있다.
            const nums = picked.map(c => parseNumber(c.textContent)).filter(n => n !== null);
            let text = `${picked.length}칸 선택`;
            if (nums.length > 0) {
                const sum = nums.reduce((a, b) => a + b, 0);
                text += ` · 합 ${formatResult(sum)} · 평균 ${formatResult(sum / nums.length)}`;
            }
            posEl.textContent = text;
        } else {
            posEl.textContent = `${t.row + 1}번째 줄 · ${t.col + 1}번째 칸  (${rowCount}×${colCount})`;
        }
    }

    // 마지막 하나는 지울 수 없으므로 버튼을 흐리게 해 미리 알려준다
    const rowDel = document.getElementById('tt-row-del');
    const colDel = document.getElementById('tt-col-del');
    if (rowDel) rowDel.disabled = rowCount <= 1;
    if (colDel) colDel.disabled = colCount <= 1;
    const merge = document.getElementById('tt-merge');
    if (merge) merge.disabled = picked.length < 2;

    // 현재 표 폭을 버튼에 표시 (직접 끌어서 조절한 경우 등 해당 없으면 아무것도 선택하지 않음)
    const curW = (t.table.style.width || '').trim();
    document.querySelectorAll('#table-tools .tt-w').forEach(btn => {
        btn.classList.toggle('active', curW === btn.dataset.w + '%');
    });

    // 이 칸에 계산식이 들어 있으면 무엇인지 보여준다
    const fBox = document.getElementById('table-tools-formula');
    const fText = document.getElementById('tt-formula-text');
    const formula = t.cell.getAttribute('data-formula');
    if (fBox && fText) {
        if (formula) {
            fText.textContent = `${columnLabel(t.col)}${t.row + 1} = ${formula.replace(/^=/, '')}`;
            fBox.classList.remove('hidden');
        } else {
            fBox.classList.add('hidden');
        }
    }

    highlightActiveCells(t.table, t.row, t.col);
    tools.classList.remove('hidden');
    positionTableTools(t.table);
}

/**
 * 스크롤 중에는 위치만 다시 잡는다.
 * updateTableTools()는 격자를 새로 만들고 강조 표시까지 다시 칠하므로
 * 스크롤마다 부르면 큰 표에서 버벅인다.
 */
export function repositionTableTools() {
    const tools = getTableTools();
    if (!tools || tools.classList.contains('hidden')) return;
    const t = activeTableCell();
    if (!t) { hideTableTools(); return; }
    positionTableTools(t.table);
}

function positionTableTools(table) {
    const tools = getTableTools();
    if (!tools || !table) return;
    const wrapper = table.closest('.table-wrapper') || table;
    const r = wrapper.getBoundingClientRect();   // 뷰포트 좌표 (도구 바도 position:fixed)
    const th = tools.offsetHeight || 130;
    const tw = tools.offsetWidth || 300;
    const area = getVisibleArea();   // 자판에 가리지 않은 영역 (FAITHS 화면 안에서 열렸을 때까지 따진다)
    const vh = area.top + area.height;

    // 표가 본문 영역 밖으로 스크롤되면 도구 바도 감춘다 (엉뚱한 자리에 떠 있지 않도록)
    if (!isSelectionInView(r)) { tools.style.visibility = 'hidden'; return; }
    tools.style.visibility = '';

    // 표 바로 아래 가운데. 아래 공간이 부족하면 표 위로 올린다.
    let top = r.bottom + 8;
    if (r.bottom + 8 + th > vh) top = Math.max(area.top + 8, Math.min(r.top - th - 8, vh - th - 8));
    // 가로: 표 중앙에 맞춘다.
    // 다만 도구 바가 표보다 넓으면(좁은 표) 표 중앙에 맞출 수 없어 화면 밖으로 밀리므로,
    // 그때는 본문 영역 중앙에 둔다 — 한쪽에 치우쳐 붙는 것보다 자연스럽다.
    const container = document.getElementById('editor-container');
    const cr = container ? container.getBoundingClientRect() : null;
    const anchor = (tw > r.width && cr) ? cr : r;
    let left = anchor.left + (anchor.width - tw) / 2;
    const maxLeft = Math.max(8, window.innerWidth - tw - 8);
    left = Math.min(Math.max(8, left), maxLeft);

    tools.style.top = `${Math.round(top)}px`;
    tools.style.left = `${Math.round(left)}px`;
}

// ── 표 편집 동작 (표 도구 바에서 호출) ──────────────────────────
function activeTableCell() {
    let table = (currentSelectedElement && currentSelectedElement.tagName === 'TABLE'
                 && currentSelectedElement.isConnected) ? currentSelectedElement : null;
    // 드래그로 칸만 골랐을 때는 표가 "선택된 요소"로 잡혀 있지 않다.
    // 그래도 고른 칸이 있으면 그 칸이 든 표를 대상으로 삼는다 — 안 그러면 계산 버튼이 뜨지 않는다.
    if (!table) {
        const picked = document.querySelector('#editor-body td.selected-cell, #editor-body th.selected-cell')
            || (lastClickedCell && lastClickedCell.isConnected ? lastClickedCell : null);
        table = picked ? picked.closest('table') : null;
    }
    if (!table) return null;
    const cell = (lastClickedCell && table.contains(lastClickedCell)) ? lastClickedCell : table.rows[0]?.cells[0];
    if (!cell) return null;
    const pos = getCellPosition(table, cell);
    return pos ? { table, cell, ...pos } : null;
}

function afterTableEdit(focusTarget) {
    if (focusTarget) { focusCell(focusTarget); lastClickedCell = focusTarget; }
    updateSelectionBox();
    updateTableTools();
    triggerAutoSave();
}

// 줄·칸을 넣거나 지운 뒤: 계산식 주소를 옮기고 다시 계산한다.
// (예전에는 그대로 둬서 합계가 옛 값을 보이다가, 다른 칸을 고치는 순간 엉뚱한 칸을 더한 값으로 바뀌었다)
function reflowFormulas(table, shift) {
    shiftFormulaRefs(table, shift);
    recalcTable(table);
}
// 합친 칸(세로·가로로 걸친 칸)에서 '아래에·오른쪽에 추가'는 그 칸의 맨 아래·맨 오른쪽 다음에 넣는다.
// (예전에는 맨 윗줄 기준이라, 두 줄에 걸친 칸이면 그 두 줄 사이에 끼어들어 칸이 세 줄로 늘어났다)
const lastRowOf = (t) => t.row + Math.max(1, t.cell.rowSpan || 1) - 1;
const lastColOf = (t) => t.col + Math.max(1, t.cell.colSpan || 1) - 1;

export function addRowAbove() {
    const t = activeTableCell(); if (!t) return;
    saveBeforeChange('tableEdit');
    const row = insertRowAt(t.table, t.row, 'above');
    reflowFormulas(t.table, { atRow: t.row, delta: 1 });
    afterTableEdit(row?.cells[Math.min(t.col, row.cells.length - 1)]);
}

export function addRowBelow() {
    const t = activeTableCell(); if (!t) return;
    saveBeforeChange('tableEdit');
    const last = lastRowOf(t);
    const row = insertRowAt(t.table, last, 'below');
    reflowFormulas(t.table, { atRow: last + 1, delta: 1 });
    afterTableEdit(row?.cells[Math.min(t.col, row.cells.length - 1)]);
}

export function addColumnLeft() {
    const t = activeTableCell(); if (!t) return;
    saveBeforeChange('tableEdit');
    insertColumnAt(t.table, t.col, 'left');
    reflowFormulas(t.table, { atCol: t.col, delta: 1 });
    const g = buildTableGrid(t.table);
    afterTableEdit((g.grid[t.row] || [])[t.col]);
}

export function addColumnRight() {
    const t = activeTableCell(); if (!t) return;
    saveBeforeChange('tableEdit');
    const last = lastColOf(t);
    insertColumnAt(t.table, last, 'right');
    reflowFormulas(t.table, { atCol: last + 1, delta: 1 });
    const g = buildTableGrid(t.table);
    afterTableEdit((g.grid[t.row] || [])[last + 1]);
}

export function deleteRow() {
    const t = activeTableCell(); if (!t) return;
    if (t.table.rows.length <= 1) { alert('줄이 하나뿐이라 지울 수 없습니다.\n표 전체를 지우려면 "표 삭제"를 눌러 주세요.'); return; }
    saveBeforeChange('tableEdit');
    removeRowAt(t.table, t.row);
    reflowFormulas(t.table, { atRow: t.row, delta: -1 });
    const g = buildTableGrid(t.table);
    const newRow = Math.min(t.row, g.rowCount - 1);
    afterTableEdit((g.grid[newRow] || [])[Math.min(t.col, (g.grid[newRow] || []).length - 1)]);
}

export function deleteColumn() {
    const t = activeTableCell(); if (!t) return;
    const before = buildTableGrid(t.table);
    if (before.colCount <= 1) { alert('칸이 하나뿐이라 지울 수 없습니다.\n표 전체를 지우려면 "표 삭제"를 눌러 주세요.'); return; }
    saveBeforeChange('tableEdit');
    removeColumnAt(t.table, t.col);
    reflowFormulas(t.table, { atCol: t.col, delta: -1 });
    const g = buildTableGrid(t.table);
    const newCol = Math.min(t.col, g.colCount - 1);
    afterTableEdit((g.grid[t.row] || [])[newCol]);
}

/**
 * 표 폭을 화면(본문 너비) 대비 비율로 맞춘다.
 * 표는 기본이 '내용에 맞춘 폭'이라 좁게 만들 수 없었는데,
 * 25/50/75/100% 버튼으로 한 번에 조절할 수 있게 한다.
 */
export function setTableWidth(pct) {
    const t = activeTableCell(); if (!t) return;
    saveBeforeChange('tableEdit');
    const table = t.table;
    // 기본 CSS의 min-width(100%)와 칸별 최소폭을 풀어야 실제로 좁아진다
    table.classList.add('tbl-sized');
    table.style.width = pct + '%';
    table.style.minWidth = '0';
    // 칸을 직접 끌어서 잡아둔 고정 폭이 남아 있으면 표 폭을 바꿔도 줄지 않으므로 정리한다
    table.querySelectorAll('td').forEach(td => { td.style.width = ''; });
    updateSelectionBox();
    updateTableTools();
    triggerAutoSave();
}

/**
 * 칸 폭을 모두 같게 맞춘다.
 * 퍼센트로 넣어 두므로 나중에 표 폭을 25%·50%로 바꿔도 균등이 그대로 유지된다.
 * 합쳐진 칸은 걸친 칸 수만큼 넓게 잡는다.
 */
export function equalizeColumns() {
    const t = activeTableCell(); if (!t) return;
    const table = t.table;
    const { colCount } = buildTableGrid(table);
    const head = table.rows[0];
    if (!colCount || !head) return;
    saveBeforeChange('tableEdit');
    // 선을 끌어서 잡아 둔 고정 폭을 먼저 걷어낸다 (남아 있으면 퍼센트가 먹지 않는다)
    table.querySelectorAll('td, th').forEach(cell => { cell.style.width = ''; });
    Array.from(head.cells).forEach(cell => {
        const span = Math.max(1, cell.colSpan || 1);
        cell.style.width = (Math.round(span / colCount * 10000) / 100) + '%';
    });
    updateSelectionBox();
    updateTableTools();
    triggerAutoSave();
}

/**
 * 줄 높이를 모두 같게 맞춘다.
 * 글이 많은 줄이 눌리지 않도록, 지금 가장 높은 줄에 맞춘다.
 */
export function equalizeRows() {
    const t = activeTableCell(); if (!t) return;
    const table = t.table;
    const rows = Array.from(table.rows);
    if (!rows.length) return;
    saveBeforeChange('tableEdit');
    // 먼저 지정된 높이를 걷어내고 글에 맞는 본래 높이를 잰다
    rows.forEach(tr => {
        tr.style.height = '';
        Array.from(tr.cells).forEach(cell => { cell.style.height = ''; });
    });
    const tallest = Math.max(...rows.map(tr => tr.offsetHeight));
    if (tallest > 0) rows.forEach(tr => { tr.style.height = tallest + 'px'; });
    updateSelectionBox();
    updateTableTools();
    triggerAutoSave();
}

/**
 * 고른 칸이 없을 때, 지금 칸에서 위쪽으로 이어지는 숫자 칸들을 잡는다.
 * 머리글("1주")이나 빈 칸을 만나면 거기서 멈추므로 숫자 덩어리만 정확히 잡힌다.
 * 위쪽에 숫자가 없으면 같은 줄의 왼쪽을 본다 (가로로 늘어놓은 표).
 * 이미 계산식이 든 칸은 건너뛴다 — 합계를 또 더하면 두 배가 된다.
 */
function autoRangeCells(table, row, col) {
    const grid = buildGrid(table);
    const self = (grid[row] || [])[col];

    // 어디까지가 숫자 덩어리인지 가릴 때는 계산할 때보다 깐깐하게 본다.
    // 계산은 "12명"도 12로 읽지만, 여기서는 "1월"·"1주" 같은 이름표에서 멈춰야 한다.
    // (그러지 않으면 "1월"이 1로 읽혀 합계에 슬쩍 끼어든다)
    const looksLikePlainNumber = (text) => {
        const t = String(text == null ? '' : text).trim();
        return t !== '' && /^-?[\d,]+(\.\d+)?\s*(원|₩|\$|%)?$/.test(t);
    };

    const at = (i, step) => {
        const r = step === 'up' ? row - i : row;
        const c = step === 'up' ? col : col - i;
        if (r < 0 || c < 0) return null;
        const cell = (grid[r] || [])[c];
        return (!cell || cell === self) ? null : cell;
    };

    const scan = (step) => {
        const first = at(1, step);
        if (!first) return [];
        // 바로 위(옆)가 이미 계산 칸이면 그 계산 칸들만 모은다 — 소계들의 총계.
        // 숫자까지 같이 더하면 소계에 든 값을 두 번 더하게 된다.
        const wantFormula = first.hasAttribute('data-formula');
        const found = [];
        for (let i = 1; i < 200; i++) {
            const cell = at(i, step);
            if (!cell) break;
            const isFormula = cell.hasAttribute('data-formula');
            if (wantFormula ? !isFormula : (isFormula || !looksLikePlainNumber(cell.textContent))) break;
            found.unshift(cell);
        }
        return found;
    };

    const up = scan('up');
    return up.length > 0 ? up : scan('left');
}

/**
 * 고른 칸들의 합계·평균 등을 계산해 결과 칸에 넣는다.
 * 세로로 골랐으면 바로 아래 칸, 가로로 골랐으면 바로 오른쪽 칸에 넣는다.
 * 그 자리가 표 밖이면 줄이나 칸을 하나 새로 만든다.
 */
export function insertTableFunction(fn) {
    const t = activeTableCell();
    if (!t) return;
    const table = t.table;
    let cells = Array.from(table.querySelectorAll('td.selected-cell'));
    // 자동으로 잡은 범위는 커서 칸의 위(또는 왼쪽)이므로 결과는 커서 칸에 넣는다
    const autoPicked = cells.length === 0;
    // 아무것도 고르지 않았으면 엑셀처럼 바로 위(없으면 왼쪽)로 이어지는 숫자들을 잡는다
    if (cells.length === 0) {
        cells = autoRangeCells(table, t.row, t.col);
        if (cells.length === 0) {
            alert('계산할 칸을 먼저 골라 주세요.\n끌어서 고르거나, Shift+클릭(여기까지) · Ctrl(⌘)+클릭(하나씩)으로 고를 수 있습니다.\n\n숫자가 늘어선 바로 아래(또는 오른쪽) 빈 칸에서 누르면 저절로 잡힙니다.');
            return;
        }
    }

    saveBeforeChange('tableEdit');
    const formula = buildRangeFormula(table, cells, fn);
    if (!formula) return;

    let spot = autoPicked ? { cell: t.cell } : targetCellFor(table, cells);
    if (spot && !spot.cell) {
        // 결과를 넣을 자리가 없으면 줄(또는 칸)을 하나 늘린다
        if (spot.vertical) insertRowAt(table, spot.at.row);
        else insertColumnAt(table, spot.at.col);
        spot = targetCellFor(table, cells);
    }
    const target = spot && spot.cell;
    if (!target) return;
    // 결과를 넣을 칸에 글이 적혀 있으면 덮기 전에 묻는다
    const existing = target.hasAttribute('data-formula') ? '' : target.textContent.trim();
    if (existing && !confirm(`계산 결과를 넣을 칸에 '${existing.slice(0, 20)}'이(가) 적혀 있습니다.\n지우고 계산 결과를 넣을까요?`)) return;

    // 커서가 이미 결과 칸 안에 있었는가 (빈 칸에서 합계를 누른 경우)
    const sel0 = window.getSelection();
    const caretWasInTarget = !!(sel0 && sel0.rangeCount && target.contains(sel0.getRangeAt(0).startContainer));
    applyFormula(target, formula);
    clearCellSelection();
    // 결과 칸으로 커서를 옮기지는 않는다 — 옮기면 결과 대신 식이 펼쳐져 보인다.
    // 다만 커서가 이미 그 칸에 있었으면, 글자를 바꿔 넣으며 칸 맨 앞으로 간 커서를 결과 뒤로 돌려 둔다
    // (안 그러면 이어 친 글이 결과 앞에 붙었다). 식은 펼치지 않도록 '방금 계산한 칸' 표시를 남긴다.
    if (caretWasInTarget) {
        target._justComputed = true;
        try {
            const r = document.createRange(); r.selectNodeContents(target); r.collapse(false);
            sel0.removeAllRanges(); sel0.addRange(r);
        } catch (e) { /* 커서를 못 옮겨도 계산은 끝났다 */ }
    }
    lastClickedCell = target;
    afterTableEdit();
}

/** 결과 칸에서 계산식을 빼고 지금 보이는 값만 남긴다 */
export function clearTableFunction() {
    const t = activeTableCell();
    if (!t || !t.cell.hasAttribute('data-formula')) return;
    saveBeforeChange('tableEdit');
    clearFormula(t.cell);
    updateTableTools();
    triggerAutoSave();
}

/** 표 편집(줄·칸) 영역 펼치기/접기 */
export function toggleTableEditSection(force) {
    const sec = document.getElementById('table-tools-edit');
    const btn = document.getElementById('tt-toggle-edit');
    if (!sec) return;
    const open = force !== undefined ? force : sec.classList.contains('hidden');
    sec.classList.toggle('hidden', !open);
    if (btn) { btn.classList.toggle('active', open); btn.setAttribute('aria-expanded', String(open)); }
    const t = activeTableCell();
    if (t) positionTableTools(t.table); // 높이가 바뀌었으니 위치 다시 계산
}

/** 표 전체 삭제 */
export function deleteTable() {
    const t = activeTableCell(); if (!t) return;
    if (!confirm('이 표를 삭제하시겠습니까?')) return;
    saveBeforeChange('tableEdit');
    const wrapper = t.table.closest('.table-wrapper');
    (wrapper || t.table).remove();
    currentSelectedElement = null;
    lastClickedCell = null;
    hideTableTools();
    hideSelection();
    triggerAutoSave();
}

// 기존 호출부(표 편집 모달) 호환용
export function addRow() { addRowBelow(); }
export function addColumn() { addColumnRight(); }

/**
 * 선택된 셀들을 합치기
 */
export function mergeCells() {
    const selectedCells = document.querySelectorAll('td.selected-cell');
    if (selectedCells.length < 2) {
        alert('합칠 셀을 2개 이상 선택해 주세요.\n끌어서 고르거나, Shift+클릭(여기까지) · Ctrl(⌘)+클릭(하나씩)으로 고를 수 있습니다.');
        return;
    }
    
    const table = selectedCells[0].closest('table');
    if (!table) return;
    
    // 선택된 셀들의 행/열 인덱스 수집
    let minRow = Infinity, maxRow = -1, minCol = Infinity, maxCol = -1;
    const cellsInfo = [];
    
    let coveredArea = 0;
    selectedCells.forEach(cell => {
        // colspan/rowspan을 고려한 논리적 좌표 사용
        const rowIdx = cell.parentElement.rowIndex;
        const colIdx = getCellColumnIndex(cell);
        const rowSpan = cell.rowSpan || 1;
        const colSpan = cell.colSpan || 1;

        minRow = Math.min(minRow, rowIdx);
        maxRow = Math.max(maxRow, rowIdx + rowSpan - 1);
        minCol = Math.min(minCol, colIdx);
        maxCol = Math.max(maxCol, colIdx + colSpan - 1);
        coveredArea += rowSpan * colSpan;

        cellsInfo.push({ cell, rowIdx, colIdx });
    });

    // 직사각형 영역 확인
    const expectedCount = (maxRow - minRow + 1) * (maxCol - minCol + 1);
    if (coveredArea !== expectedCount) {
        alert('직사각형 형태로만 셀을 합칠 수 있습니다.');
        return;
    }
    
    saveBeforeChange('mergeCell');

    // 식을 펼쳐 고치던 칸은 결과로 되돌린 뒤 합친다
    cellsInfo.forEach(({ cell }) => { delete cell.dataset.editingFormula; });
    recalcTable(table);
    
    // 내용 수집 (행 순서대로)
    let mergedContent = '';
    cellsInfo.sort((a, b) => a.rowIdx - b.rowIdx || a.colIdx - b.colIdx);
    
    cellsInfo.forEach(info => {
        const content = info.cell.innerHTML.trim();
        if (content && content !== '<br>') {
            if (mergedContent) mergedContent += ' ';
            mergedContent += content;
        }
    });
    
    // 첫 번째 셀 (왼쪽 위) - 논리 좌표 기준으로 선택된 셀 중에서 찾음
    const firstCell = cellsInfo[0].cell;
    if (!firstCell) return;

    const colsToMerge = maxCol - minCol + 1;
    const rowsToMerge = maxRow - minRow + 1;

    // 글이 든 칸과 합치면 계산식은 걷어 내고 결과만 남긴다.
    // 식을 남겨 두면 다음 계산 때 결과가 합친 글을 통째로 덮어써 글이 사라졌다.
    if (cellsInfo.some(({ cell }) => cell !== firstCell && cell.textContent.trim())) clearFormula(firstCell);

    // 첫 번째 셀을 제외한 선택된 셀들만 정확히 삭제 (인덱스 추측 대신 실제 셀 제거)
    cellsInfo.forEach(info => {
        if (info.cell !== firstCell) info.cell.remove();
    });
    
    // 첫 번째 셀에 colspan, rowspan 설정
    if (colsToMerge > 1) {
        firstCell.colSpan = colsToMerge;
    }
    if (rowsToMerge > 1) {
        firstCell.rowSpan = rowsToMerge;
    }
    
    firstCell.innerHTML = mergedContent || '<br>';
    firstCell.classList.remove('selected-cell');

    // 병합 후 셀이 하나도 남지 않은 행은 제거 (이후 행/열 편집 인덱스 어긋남 방지)
    let removedRows = 0;
    const emptyRows = Array.from(table.rows).filter(row => row.cells.length === 0).map(row => row.rowIndex);
    // 아래에서부터 지우며, 다른 칸의 계산식이 가리키는 줄 번호도 함께 맞춘다
    emptyRows.reverse().forEach(i => { table.rows[i].remove(); shiftFormulaRefs(table, { atRow: i, delta: -1 }); removedRows++; });
    // 지워진 행만큼 세로 병합 칸 수도 줄인다 (그대로 두면 아래 행까지 덮어 표가 밀린다)
    if (removedRows > 0) firstCell.rowSpan = Math.max(1, rowsToMerge - removedRows);

    // 선택 해제
    clearCellSelection();
    recalcTable(table);
    focusCell(firstCell);
    triggerAutoSave();
}

/**
 * 셀의 실제 열 인덱스 계산 (colspan 고려)
 */
function getCellColumnIndex(cell) {
    // 위 줄에서 내려온 세로 병합 칸까지 반영한 논리적 열 번호 (같은 줄 colSpan 합계만으로는 어긋난다)
    const table = cell.closest('table');
    const pos = table ? getCellPosition(table, cell) : null;
    if (pos) return pos.col;
    let colIndex = 0;
    for (const c of cell.parentElement.cells) {
        if (c === cell) break;
        colIndex += c.colSpan || 1;
    }
    return colIndex;
}

/**
 * 논리 좌표(행, 열)에 있는 셀 (위에서 내려온 세로 병합 칸 포함)
 */
function getCellAt(table, rowIndex, colIndex) {
    const { grid } = buildTableGrid(table);
    return (grid[rowIndex] || [])[colIndex] || null;
}


export function insertSticker(emoji) { saveBeforeChange('insert'); document.execCommand('insertText', false, emoji); triggerAutoSave(); }
/** 지금 커서 자리가 본문 안이면 그 자리를, 아니면 본문에 마지막으로 있던 자리를 돌려준다 */
function currentEditorRange(editor) {
    const sel = window.getSelection();
    if (sel.rangeCount) {
        const r = sel.getRangeAt(0);
        if (editor.contains(r.startContainer) && editor.contains(r.endContainer)) return r.cloneRange();
    }
    if (lastEditorRange && editor.contains(lastEditorRange.startContainer) && editor.contains(lastEditorRange.endContainer)) {
        // 마지막 자리로만 쓴다. 그때 골라 둔 글까지 되살리면, 제목을 누른 뒤 사진을 넣을 때 본문이 통째로 바뀌었다.
        const r = lastEditorRange.cloneRange();
        r.collapse(false);
        return r;
    }
    return null;
}

/**
 * 이미지를 넣을 자리를 기억한다.
 * 이미지 버튼을 누를 때(또는 그림을 붙여 넣을 때) 부른다 —
 * 사진 고르기 화면과 자르기 창을 오가는 사이에 커서가 사라져도 이 자리에 넣는다.
 */
export function rememberImageInsertPoint() {
    const editor = document.getElementById('editor-body');
    imageInsertRange = editor ? currentEditorRange(editor) : null;
}

export function insertImage(src) {
    const editor = document.getElementById('editor-body');
    if (editor) {
        // 기억해 둔 자리 → 지금 본문 안 커서 → 본문 끝 순서로 넣을 자리를 정한다
        let range = (imageInsertRange && editor.contains(imageInsertRange.startContainer) && editor.contains(imageInsertRange.endContainer))
            ? imageInsertRange : currentEditorRange(editor);
        if (!range) {
            range = document.createRange();
            range.selectNodeContents(editor);
            range.collapse(false);
        }
        // focus()는 커서가 본문 밖이면 글 맨 앞으로 옮기므로, 먼저 포커스를 준 뒤 자리를 되돌린다
        editor.focus({ preventScroll: true });
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
    }
    imageInsertRange = null;
    saveBeforeChange('insert');
    document.execCommand('insertImage', false, src);
    triggerAutoSave();
    if (state.currentViewMode === 'book' || state.currentViewMode === 'book-edit') { updateBookLayout(); updateBookNav(); }
}
/** 본문에 커서를 놓는다. 자리를 모르면 글 끝 (focus()만 부르면 글 맨 앞으로 가므로 자리를 먼저 정해 둔다) */
function placeCaretForInsert(editor, range) {
    if (!range || !editor.contains(range.startContainer)) {
        range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
    }
    editor.focus({ preventScroll: true });
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
}

export function insertPlainText(text) {
    if (!text) return;
    const editor = document.getElementById('editor-body');
    if (!editor) return;
    saveBeforeChange('insert');
    placeCaretForInsert(editor, currentEditorRange(editor));
    const escape = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const html = escape(text).replace(/\r\n|\r|\n/g, '<br>');
    document.execCommand('insertHTML', false, html);
    triggerAutoSave();
    if (state.currentViewMode === 'book' || state.currentViewMode === 'book-edit') { updateBookLayout(); updateBookNav(); }
}
export function insertTable(rows, cols) {
    saveBeforeChange('insert');
    let tableHtml = '<div class="table-wrapper"><table><tbody>';
    for (let i = 0; i < rows; i++) {
        tableHtml += '<tr>';
        for (let j = 0; j < cols; j++) {
            tableHtml += '<td><br></td>';
        }
        tableHtml += '</tr>';
    }
    tableHtml += '</tbody></table></div><p><br></p>';
    const editor = document.getElementById('editor-body');
    // 표 창을 열 때 기억한 자리 → 본문의 마지막 커서 자리 → 글 끝
    const saved = savedRange && editor.contains(savedRange.startContainer) ? savedRange : currentEditorRange(editor);
    savedRange = null;
    placeCaretForInsert(editor, saved);

    document.execCommand('insertHTML', false, tableHtml);

    // 새로 삽입된 표에 스크롤 이벤트 리스너 추가
    setTimeout(() => {
        setupTableWrapperScroll(editor);
    }, 100);

    triggerAutoSave();
}
export function createHyperlink() { const selection = window.getSelection(); if (selection.rangeCount > 0 && selection.toString().length > 0) { const url = prompt("연결할 주소(URL)를 입력하세요:", "https://"); if (url && url !== "https://") { let href = url.trim(); if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href)) href = 'https://' + href; if (!/^https?:\/\//i.test(href)) { alert("http(s) 주소만 링크로 사용할 수 있습니다."); return; } saveBeforeChange('link'); document.execCommand('createLink', false, href); const anchor = selection.anchorNode?.parentElement; if (anchor && anchor.tagName === 'A') { anchor.target = '_blank'; anchor.rel = 'noopener noreferrer'; anchor.style.color = '#2563EB'; anchor.style.textDecoration = 'underline'; anchor.style.cursor = 'pointer'; } triggerAutoSave(); } } else { alert("링크를 걸 문구를 먼저 드래그하여 선택해주세요."); } }

/**
 * 표 편집 모달 열기 (편집 모드)
 */
export function openTableEditModal() {
    const tableModal = document.getElementById('table-modal');
    const tableModalTitle = document.getElementById('table-modal-title');
    const tableInsertSection = document.getElementById('table-insert-section');
    const tableEditSection = document.getElementById('table-edit-section');
    const btnConfirmTable = document.getElementById('btn-confirm-table');
    
    if (tableModal) {
        tableModalTitle.textContent = '표 편집';
        tableInsertSection.classList.add('hidden');
        tableEditSection.classList.remove('hidden');
        btnConfirmTable.classList.add('hidden');
        tableModal.classList.remove('hidden');
    }
}

/**
 * 표 삽입 모달 열기 (삽입 모드)
 */
export function openTableInsertModal() {
    const tableModal = document.getElementById('table-modal');
    const tableModalTitle = document.getElementById('table-modal-title');
    const tableInsertSection = document.getElementById('table-insert-section');
    const tableEditSection = document.getElementById('table-edit-section');
    const btnConfirmTable = document.getElementById('btn-confirm-table');
    
    if (tableModal) {
        tableModalTitle.textContent = '표 삽입';
        tableInsertSection.classList.remove('hidden');
        tableEditSection.classList.add('hidden');
        btnConfirmTable.classList.remove('hidden');
        tableModal.classList.remove('hidden');
    }
}
