// Background service worker for GoWa Studio (Chrome Extension Manifest V3)
// Supports Side Panel API, Quick WA Context Menus, Commands, and Seamless Fullscreen Tab Revolver

// ============================================================================
// 1. CHROME EXTENSION SIDE PANEL & CONTEXT MENU
// ============================================================================

const CONTEXT_MENU_GLOBAL_ID = 'open-gowa-sidebar';
const CONTEXT_MENU_WA_CHECK_ID = 'gowa-wa-check-number';
const CONTEXT_MENU_WA_SEND_ID = 'gowa-wa-quick-send';
const CONTEXT_MENU_OPEN_PANEL_IDS = new Set([
  CONTEXT_MENU_GLOBAL_ID,
  CONTEXT_MENU_WA_CHECK_ID,
  CONTEXT_MENU_WA_SEND_ID,
]);

function ensureSidePanelBehavior() {
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch((err) => {
      console.warn('setPanelBehavior failed:', err);
    });
  }
}

async function openGoWaSidePanelForTab(tab) {
  if (!chrome.sidePanel || typeof chrome.sidePanel.open !== 'function' || !tab) return;
  if (typeof tab.windowId === 'number') {
    try {
      await chrome.sidePanel.open({ windowId: tab.windowId });
      return;
    } catch (e) {
      if (typeof tab.id === 'number') {
        try {
          await chrome.sidePanel.open({ tabId: tab.id });
          return;
        } catch (e2) {
          console.warn('Gagal membuka side panel:', e2);
          return;
        }
      }
      console.warn('Gagal membuka side panel:', e);
      return;
    }
  }
  if (typeof tab.id === 'number') {
    try {
      await chrome.sidePanel.open({ tabId: tab.id });
    } catch (e) {
      console.warn('Gagal membuka side panel:', e);
    }
  }
}

function setupContextMenus() {
  if (!chrome.contextMenus) return;
  try {
    chrome.contextMenus.removeAll(() => {
      void chrome.runtime.lastError;
      chrome.contextMenus.create(
        {
          id: CONTEXT_MENU_GLOBAL_ID,
          title: 'Buka GoWa Studio di Sidebar',
          contexts: ['all'],
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
      chrome.contextMenus.create(
        {
          id: CONTEXT_MENU_WA_CHECK_ID,
          title: 'Cek Nomor WA di GoWa Studio',
          contexts: ['selection'],
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
      chrome.contextMenus.create(
        {
          id: CONTEXT_MENU_WA_SEND_ID,
          title: 'Kirim Pesan WA via GoWa Studio',
          contexts: ['selection'],
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
    });
  } catch (err) {
    console.warn('[GoWa Studio] Gagal mendaftarkan context menu:', err);
  }
}

ensureSidePanelBehavior();

chrome.runtime.onInstalled.addListener(() => {
  setupContextMenus();
  ensureSidePanelBehavior();
});

// Fallback action click handler if setPanelBehavior is unavailable
if (chrome.action && chrome.action.onClicked && !(chrome.sidePanel && chrome.sidePanel.setPanelBehavior)) {
  chrome.action.onClicked.addListener(async (tab) => {
    await openGoWaSidePanelForTab(tab);
  });
}

// Handle context menu click (global sidebar + selection quick WA actions)
if (chrome.contextMenus && chrome.contextMenus.onClicked) {
  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info && CONTEXT_MENU_OPEN_PANEL_IDS.has(info.menuItemId) && tab) {
      if (
        (info.menuItemId === CONTEXT_MENU_WA_CHECK_ID || info.menuItemId === CONTEXT_MENU_WA_SEND_ID) &&
        info.selectionText &&
        chrome.storage &&
        chrome.storage.local
      ) {
        try {
          await chrome.storage.local.set({
            gowa_pending_wa_action: {
              action: info.menuItemId,
              selectionText: String(info.selectionText).trim(),
              ts: Date.now(),
            },
          });
        } catch {
          // ignore storage write failure
        }
      }
      await openGoWaSidePanelForTab(tab);
    }
  });
}

// ============================================================================
// 2. SEAMLESS FULLSCREEN TAB REVOLVER ENGINE (MANIFEST V3)
// ============================================================================

let rotationTimer = null;
let heartbeatInterval = null;

const DEFAULT_REVOLVER_CONFIG = {
  isRotating: false,
  activeWindowId: null,
  tabIds: [],
  currentRotationStep: 0,
  intervalSeconds: 10,
  autoReload: true,
  warmUpBeforeStart: true,
  forceLockFullscreen: true,
  previousWindowState: 'maximized',
  lastRotatedTimestamp: 0,
};

async function getRevolverState() {
  try {
    return await chrome.storage.local.get(DEFAULT_REVOLVER_CONFIG);
  } catch {
    return { ...DEFAULT_REVOLVER_CONFIG };
  }
}

async function setRevolverState(partial) {
  try {
    await chrome.storage.local.set(partial);
  } catch (err) {
    console.warn('[TabRevolver] Failed to persist state:', err);
  }
}

const TABS_PERMISSION_ERROR =
  'Izin akses tab ("tabs") belum diberikan. Buka GoWa Studio → Tab Revolver lalu klik "Izinkan Akses Tab untuk Tab Revolver" terlebih dahulu.';

async function hasTabsPermission() {
  if (!chrome.permissions || typeof chrome.permissions.contains !== 'function') {
    return true;
  }
  try {
    return Boolean(await chrome.permissions?.contains({ permissions: ['tabs'] }));
  } catch {
    return false;
  }
}

function isRestrictedUrl(url) {
  if (!url || typeof url !== 'string') return true;
  return (
    url.startsWith('chrome://') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('chrome-untrusted://') ||
    url.startsWith('chrome-search://') ||
    url.startsWith('edge://') ||
    url.startsWith('about:') ||
    url.startsWith('devtools://') ||
    url.startsWith('view-source:')
  );
}

async function enforceFullscreen(windowId) {
  try {
    const win = await chrome.windows.get(windowId);
    if (win.state !== 'fullscreen') {
      await chrome.windows.update(windowId, { state: 'fullscreen' });
    }
  } catch (err) {
    console.warn('[TabRevolver] Could not enforce fullscreen on window:', windowId, err);
  }
}

async function restoreWindowState(windowId, targetState) {
  try {
    const validState = targetState === 'fullscreen' || !targetState ? 'maximized' : targetState;
    await chrome.windows.update(windowId, { state: validState });
  } catch (err) {
    console.warn('[TabRevolver] Could not restore window state:', err);
  }
}

async function applyAntiDiscard(tabIds) {
  for (const tabId of tabIds) {
    try {
      await chrome.tabs.update(tabId, { autoDiscardable: false });
    } catch {
      // Safe catch for restricted internal tabs
    }
  }
}

async function warmUpTabs(tabIds) {
  for (const tabId of tabIds) {
    try {
      await chrome.tabs.update(tabId, { active: true });
      await new Promise((resolve) => setTimeout(resolve, 400));
    } catch {
      // Tab may have closed or be restricted
    }
  }
  if (tabIds.length > 0) {
    try {
      await chrome.tabs.update(tabIds[0], { active: true });
    } catch {}
  }
}

async function triggerLookaheadReload(tabIds, currentIdx) {
  if (tabIds.length <= 1) return;
  const nextPlusOneIdx = (currentIdx + 1) % tabIds.length;
  const lookaheadTabId = tabIds[nextPlusOneIdx];

  try {
    const tab = await chrome.tabs.get(lookaheadTabId);
    if (!isRestrictedUrl(tab.url)) {
      await chrome.tabs.reload(lookaheadTabId);
    }
  } catch {
    // Non-blocking catch
  }
}

async function executeRotationStep() {
  const state = await getRevolverState();
  if (!state.isRotating || !state.activeWindowId || !Array.isArray(state.tabIds) || state.tabIds.length === 0) {
    await stopRotation();
    return;
  }

  if (!(await hasTabsPermission())) {
    console.warn('[TabRevolver]', TABS_PERMISSION_ERROR);
    await stopRotation();
    return;
  }

  const { activeWindowId, tabIds, intervalSeconds, autoReload, forceLockFullscreen } = state;

  try {
    const win = await chrome.windows.get(activeWindowId);
    if (forceLockFullscreen && win.state !== 'fullscreen') {
      await chrome.windows.update(activeWindowId, { state: 'fullscreen' });
    }
  } catch {
    console.warn('[TabRevolver] Target window closed. Halting rotation.');
    await stopRotation();
    return;
  }

  const prevStep = Number.isInteger(state.currentRotationStep) ? state.currentRotationStep : 0;
  const nextStep = (prevStep + 1) % tabIds.length;
  const targetTabId = tabIds[nextStep];

  try {
    await chrome.tabs.update(targetTabId, { active: true });

    if (autoReload) {
      triggerLookaheadReload(tabIds, nextStep).catch(() => {});
    }

    await setRevolverState({
      currentRotationStep: nextStep,
      lastRotatedTimestamp: Date.now(),
    });
  } catch (err) {
    console.warn(`[TabRevolver] Tab ${targetTabId} missing, removing from pool:`, err);
    const updatedTabs = tabIds.filter((id) => id !== targetTabId);
    if (updatedTabs.length === 0) {
      await stopRotation();
      return;
    }
    await setRevolverState({
      tabIds: updatedTabs,
      currentRotationStep: nextStep % updatedTabs.length,
    });
  }

  scheduleNextStep(intervalSeconds);
}

function scheduleNextStep(seconds) {
  if (rotationTimer) clearTimeout(rotationTimer);
  const ms = Math.max(3000, Number(seconds || 10) * 1000);
  rotationTimer = setTimeout(() => {
    executeRotationStep().catch(console.error);
  }, ms);
}

function createWatchdogAlarm() {
  if (chrome.alarms && chrome.alarms.create) {
    try {
      const maybePromise = chrome.alarms.create('revolver-watchdog', { periodInMinutes: 0.5 });
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          try {
            chrome.alarms.create('revolver-watchdog', { periodInMinutes: 1 });
          } catch {}
        });
      }
    } catch {
      try {
        chrome.alarms.create('revolver-watchdog', { periodInMinutes: 1 });
      } catch {}
    }
  }
}

function startHeartbeat() {
  heartbeatInterval = true;
  createWatchdogAlarm();
}

function stopHeartbeat() {
  heartbeatInterval = null;
  if (chrome.alarms && chrome.alarms.clear) {
    chrome.alarms.clear('revolver-watchdog');
  }
}

if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === 'revolver-watchdog') {
      const state = await getRevolverState();
      if (!state.isRotating) {
        stopHeartbeat();
        return;
      }
      if (!heartbeatInterval) {
        startHeartbeat();
      }
      const elapsed = Date.now() - (state.lastRotatedTimestamp || 0);
      const threshold = Math.max(10000, (state.intervalSeconds || 10) * 1500);
      if (elapsed > threshold) {
        console.warn('[TabRevolver] Watchdog detected frozen cycle. Resuming rotation.');
        executeRotationStep().catch(console.error);
      }
    }
  });
}

// Resume rotation automatically if MV3 Service Worker restarted while rotating
async function resumeRotationIfActive() {
  const state = await getRevolverState();
  if (state.isRotating && state.activeWindowId && Array.isArray(state.tabIds) && state.tabIds.length > 0) {
    if (!(await hasTabsPermission())) {
      await stopRotation();
      return;
    }
    startHeartbeat();
    scheduleNextStep(state.intervalSeconds);
  }
}

if (chrome.runtime && chrome.runtime.onStartup) {
  chrome.runtime.onStartup.addListener(() => {
    ensureSidePanelBehavior();
    setupContextMenus();
    resumeRotationIfActive().catch(() => {});
  });
}

resumeRotationIfActive().catch(() => {});

async function startRotation(options = {}) {
  if (!(await hasTabsPermission())) {
    throw new Error(TABS_PERMISSION_ERROR);
  }

  if (rotationTimer) clearTimeout(rotationTimer);

  const currentWindow = options.windowId
    ? await chrome.windows.get(options.windowId)
    : await chrome.windows.getCurrent({ populate: true });

  const windowId = currentWindow.id;
  const previousState = currentWindow.state !== 'fullscreen' ? currentWindow.state : 'maximized';

  let tabIds = options.tabIds;
  if (!tabIds || tabIds.length === 0) {
    const tabsInWindow = await chrome.tabs.query({ windowId });
    tabIds = tabsInWindow.filter((t) => !isRestrictedUrl(t.url)).map((t) => t.id);
  }

  if (tabIds.length === 0) {
    throw new Error('Tidak ada tab yang dapat di-rotasi pada jendela ini.');
  }

  const intervalSeconds = Math.max(3, parseInt(options.intervalSeconds || 10, 10));
  const autoReload = options.autoReload !== false;
  const warmUpBeforeStart = options.warmUpBeforeStart !== false;
  const forceLockFullscreen = options.forceLockFullscreen !== false;

  await applyAntiDiscard(tabIds);

  if (warmUpBeforeStart) {
    await warmUpTabs(tabIds);
  }

  if (forceLockFullscreen) {
    await enforceFullscreen(windowId);
  }

  await setRevolverState({
    isRotating: true,
    activeWindowId: windowId,
    tabIds,
    currentRotationStep: 0,
    intervalSeconds,
    autoReload,
    warmUpBeforeStart,
    forceLockFullscreen,
    previousWindowState: previousState,
    lastRotatedTimestamp: Date.now(),
  });

  startHeartbeat();
  scheduleNextStep(intervalSeconds);

  return { success: true, count: tabIds.length };
}

async function stopRotation() {
  if (rotationTimer) {
    clearTimeout(rotationTimer);
    rotationTimer = null;
  }
  stopHeartbeat();

  const state = await getRevolverState();
  if (state.activeWindowId) {
    await restoreWindowState(state.activeWindowId, state.previousWindowState);
  }

  await setRevolverState({
    isRotating: false,
    activeWindowId: null,
    tabIds: [],
    currentRotationStep: 0,
  });

  return { success: true };
}

if (chrome.windows && chrome.windows.onRemoved) {
  chrome.windows.onRemoved.addListener(async (removedWindowId) => {
    const state = await getRevolverState();
    if (state.isRotating && state.activeWindowId === removedWindowId) {
      await stopRotation();
    }
  });
}

if (chrome.tabs && chrome.tabs.onRemoved) {
  chrome.tabs.onRemoved.addListener(async (closedTabId) => {
    const state = await getRevolverState();
    if (state.isRotating && Array.isArray(state.tabIds) && state.tabIds.includes(closedTabId)) {
      const updated = state.tabIds.filter((id) => id !== closedTabId);
      if (updated.length === 0) {
        await stopRotation();
      } else {
        const safeStep = (state.currentRotationStep || 0) % updated.length;
        await setRevolverState({ tabIds: updated, currentRotationStep: safeStep });
      }
    }
  });
}

if (chrome.permissions?.onRemoved) {
  chrome.permissions.onRemoved.addListener(async (removed) => {
    if (Array.isArray(removed?.permissions) && removed.permissions.includes('tabs')) {
      const state = await getRevolverState();
      if (state.isRotating) {
        await stopRotation();
      }
    }
  });
}

// ============================================================================
// 3. KEYBOARD SHORTCUTS & RUNTIME MESSAGING
// ============================================================================

if (chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener(async (command) => {
    if (command === 'toggle_command_palette') {
      try {
        await chrome.runtime.sendMessage({ action: 'TOGGLE_COMMAND_PALETTE' });
      } catch {
        // Side panel or extension page may not be open
      }
    } else if (command === 'toggle-rotation') {
      const state = await getRevolverState();
      if (state.isRotating) {
        await stopRotation();
      } else {
        if (!(await hasTabsPermission())) {
          console.warn('[TabRevolver]', TABS_PERMISSION_ERROR);
          if (chrome.notifications?.create) {
            try {
              chrome.notifications.create({
                type: 'basic',
                iconUrl: 'icons/icon-128.png',
                title: 'GoWa Studio — Izin Akses Tab Diperlukan',
                message: TABS_PERMISSION_ERROR,
              });
            } catch {
              // Ignore notification creation failures
            }
          }
          return { success: false, error: TABS_PERMISSION_ERROR };
        }
        try {
          const activeWindow = await chrome.windows.getLastFocused({ populate: true });
          if (activeWindow && activeWindow.id) {
            await startRotation({ windowId: activeWindow.id });
          }
        } catch (err) {
          console.warn('[TabRevolver] Gagal memulai rotasi via shortcut:', err?.message || err);
          return { success: false, error: err?.message || TABS_PERMISSION_ERROR };
        }
      }
    }
  });
}

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (!request || typeof request !== 'object') return false;

  if (request.action === 'START_ROTATION') {
    startRotation(request.config || {})
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === 'STOP_ROTATION') {
    stopRotation()
      .then(() => sendResponse({ success: true }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === 'GET_STATE' || request.action === 'GET_REVOLVER_STATE') {
    getRevolverState()
      .then((state) => sendResponse({ success: true, state }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  return false;
});
