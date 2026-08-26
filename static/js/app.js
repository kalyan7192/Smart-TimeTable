// app.js - Main Application State, Dashboard & Settings Controller

// Universal Date Display Formatter (Always DD-MM-YYYY across all screens)
function formatDateDisplay(dateVal) {
    if (!dateVal) return '';
    if (typeof dateVal === 'string') {
        const trimmed = dateVal.trim();
        if (/^\d{2}-\d{2}-\d{4}$/.test(trimmed)) {
            return trimmed;
        }
        if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
            const parts = trimmed.slice(0, 10).split('-');
            return `${parts[2]}-${parts[1]}-${parts[0]}`;
        }
    }
    if (dateVal instanceof Date && !isNaN(dateVal.getTime())) {
        const dd = String(dateVal.getDate()).padStart(2, '0');
        const mm = String(dateVal.getMonth() + 1).padStart(2, '0');
        const yyyy = dateVal.getFullYear();
        return `${dd}-${mm}-${yyyy}`;
    }
    try {
        const d = new Date(dateVal);
        if (!isNaN(d.getTime())) {
            const dd = String(d.getDate()).padStart(2, '0');
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const yyyy = d.getFullYear();
            return `${dd}-${mm}-${yyyy}`;
        }
    } catch (e) {}
    return String(dateVal);
}
window.formatDateDisplay = formatDateDisplay;

// Accurate Local System Date Helper (Avoids UTC offset timezone bugs - returns YYYY-MM-DD for storage/inputs)
function getLocalDateString(d = new Date()) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

// Universal System Time Helper (Returns real-time device date & clock for backend scheduling)
function getClientSystemDateTime() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    const seconds = String(now.getSeconds()).padStart(2, '0');
    return {
        date: `${year}-${month}-${day}`,
        time: `${hours}:${minutes}`,
        iso: `${year}-${month}-${day}T${hours}:${minutes}:${seconds}`,
        fullDate: now
    };
}
window.getClientSystemDateTime = getClientSystemDateTime;

// Returns current time rounded up to next 15-minute slot (e.g. 14:02 -> 14:15)
function getNextQuarterHourTimeString(offsetMinutes = 0) {
    const now = new Date();
    if (offsetMinutes > 0) {
        now.setMinutes(now.getMinutes() + offsetMinutes);
    }
    const mins = Math.ceil(now.getMinutes() / 15) * 15;
    now.setMinutes(mins, 0, 0);
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
}
window.getNextQuarterHourTimeString = getNextQuarterHourTimeString;


const state = {
    currentTab: 'dashboard',
    tasks: [],
    fixedEvents: [],
    availability: [],
    schedule: null,
    holidays: [],
    todayAvailability: null,
    dateOverrides: [],
    settings: {
        defaultWorkingHours: { start: "09:00", end: "17:00" },
        minimumDuration: 15,
        autoGenerate: true,
        showFreeTime: true
    },
    selectedDate: getLocalDateString(new Date()),
    taskFilter: 'all'
};


document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    initNavigation();
    initDatePicker();
    initTaskFilters();
    initFloatingClock();
    checkAuthStatus();


    // ── MODAL CLOSE FIX ─────────────────────────────────────────────
    // Ensure Bootstrap modal backdrop is always cleaned up when any
    // modal is closed (covers ✕ button, Cancel button, ESC key, backdrop click).
    document.addEventListener('hidden.bs.modal', () => {
        document.querySelectorAll('.modal-backdrop').forEach(el => el.remove());
        document.body.classList.remove('modal-open');
        document.body.style.removeProperty('padding-right');
        document.body.style.removeProperty('overflow');
    });

    // ── GLOBAL DISMISS CLICK INTERCEPTOR ────────────────────────────
    // Guarantees all [data-bs-dismiss="modal"] buttons (✕, Cancel, etc.) work reliably
    document.addEventListener('click', (e) => {
        const dismissBtn = e.target.closest('[data-bs-dismiss="modal"]');
        if (dismissBtn) {
            const modalEl = dismissBtn.closest('.modal');
            if (modalEl) closeModal(modalEl.id);
        }
    });

    // ── USER-FRIENDLY KEYBOARD SHORTCUTS (ESC TO CLOSE DIALOGS) ─────
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' || e.key === 'Esc') {
            // Find and close any open modal
            const openModals = document.querySelectorAll('.modal.show, .modal[style*="display: block"]');
            openModals.forEach(modalEl => {
                closeModal(modalEl.id);
            });
        }
    });
});

// --- SECURITY & PASSWORD AUTHENTICATION (Password: 190507) ---
let isAppUnlocked = false;

function checkAuthStatus() {
    // Every visit/reload requires entering the password anew — no persistent saving
    isAppUnlocked = false;
    const overlay = document.getElementById('authLockOverlay');
    const pwdInput = document.getElementById('authPasswordInput');

    if (overlay) overlay.classList.remove('unlocked');
    if (pwdInput) {
        pwdInput.value = '';
        setTimeout(() => pwdInput.focus(), 300);
    }
}

async function handleAuthLogin(event) {
    if (event) event.preventDefault();
    const pwdInput = document.getElementById('authPasswordInput');
    const errEl = document.getElementById('authErrorMsg');
    const cardEl = document.querySelector('.auth-lock-card');
    const overlay = document.getElementById('authLockOverlay');
    const unlockBtn = document.getElementById('authUnlockBtn');

    if (!pwdInput) return;
    const password = pwdInput.value.trim();

    if (!password) {
        if (errEl) {
            errEl.textContent = 'Please enter the passcode.';
            errEl.classList.remove('d-none');
        }
        return;
    }

    if (unlockBtn) unlockBtn.innerHTML = `<i class="fa-solid fa-circle-notch fa-spin me-2"></i> Verifying...`;

    try {
        const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password })
        });
        const data = await res.json();

        if (res.ok && data.success) {
            isAppUnlocked = true;
            if (errEl) errEl.classList.add('d-none');
            if (overlay) overlay.classList.add('unlocked');
            showToast("Welcome! Smart TimeTable unlocked. 🔓", "success");
            loadSettings();
            loadAllData();
            loadHolidays();
        } else {
            if (errEl) {
                errEl.innerHTML = `<i class="fa-solid fa-circle-exclamation me-1"></i> ${data.error || 'Incorrect password. Please try again.'}`;
                errEl.classList.remove('d-none');
            }
            if (cardEl) {
                cardEl.classList.remove('shake-anim');
                void cardEl.offsetWidth; // Trigger reflow
                cardEl.classList.add('shake-anim');
            }
            pwdInput.select();
        }
    } catch (err) {
        // Fallback offline verification
        if (password === '190507') {
            isAppUnlocked = true;
            if (errEl) errEl.classList.add('d-none');
            if (overlay) overlay.classList.add('unlocked');
            showToast("Welcome! Smart TimeTable unlocked. 🔓", "success");
            loadSettings();
            loadAllData();
            loadHolidays();
        } else {
            if (errEl) {
                errEl.innerHTML = `<i class="fa-solid fa-circle-exclamation me-1"></i> Incorrect password. Please try again.`;
                errEl.classList.remove('d-none');
            }
        }
    } finally {
        if (unlockBtn) unlockBtn.innerHTML = `<i class="fa-solid fa-right-to-bracket me-2"></i> Login`;
    }
}

function toggleAuthPasswordVisibility() {
    const pwdInput = document.getElementById('authPasswordInput');
    const eyeIcon = document.getElementById('authEyeIcon');
    if (!pwdInput) return;
    const isMasked = !pwdInput.classList.contains('show-plain');
    if (isMasked) {
        pwdInput.classList.add('show-plain');
        if (eyeIcon) {
            eyeIcon.classList.remove('fa-eye');
            eyeIcon.classList.add('fa-eye-slash');
        }
    } else {
        pwdInput.classList.remove('show-plain');
        if (eyeIcon) {
            eyeIcon.classList.remove('fa-eye-slash');
            eyeIcon.classList.add('fa-eye');
        }
    }
}

function lockApp() {
    isAppUnlocked = false;
    const overlay = document.getElementById('authLockOverlay');
    const pwdInput = document.getElementById('authPasswordInput');
    const errEl = document.getElementById('authErrorMsg');

    if (errEl) errEl.classList.add('d-none');
    if (pwdInput) pwdInput.value = '';
    if (overlay) overlay.classList.remove('unlocked');
    showToast("Smart TimeTable is locked. 🔒", "info");
    if (pwdInput) {
        setTimeout(() => pwdInput.focus(), 300);
    }
}

window.handleAuthLogin = handleAuthLogin;
window.toggleAuthPasswordVisibility = toggleAuthPasswordVisibility;
window.lockApp = lockApp;


function initTheme() {
    const savedTheme = localStorage.getItem('smarttask_theme') || 'light';
    document.documentElement.setAttribute('data-theme', savedTheme);
    updateThemeIcon(savedTheme);
}

function toggleTheme() {
    const currentTheme = document.documentElement.getAttribute('data-theme') || 'light';
    const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', newTheme);
    localStorage.setItem('smarttask_theme', newTheme);
    updateThemeIcon(newTheme);
    showToast(`Switched to ${newTheme} mode`, 'info');
}

function updateThemeIcon(theme) {
    const icon = document.getElementById('themeToggleIcon');
    if (icon) {
        icon.className = theme === 'dark' ? 'fa-solid fa-sun text-warning' : 'fa-solid fa-moon';
    }
}

// Safe Bootstrap Modal Helpers
// Handles cases where Bootstrap CDN may not be fully loaded yet
function openModal(id) {
    const el = document.getElementById(id);
    if (!el) { console.warn('Modal not found:', id); return; }
    if (typeof bootstrap !== 'undefined') {
        const existing = bootstrap.Modal.getInstance(el);
        if (existing) { existing.show(); return; }
        new bootstrap.Modal(el).show();
    } else {
        // Fallback: manually toggle Bootstrap classes if JS not loaded
        el.style.display = 'block';
        el.classList.add('show');
        document.body.classList.add('modal-open');
    }
}

function closeModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    if (typeof bootstrap !== 'undefined') {
        const m = bootstrap.Modal.getInstance(el);
        if (m) {
            m.hide();
        } else {
            el.style.display = 'none';
            el.classList.remove('show');
            el.setAttribute('aria-hidden', 'true');
            el.removeAttribute('aria-modal');
        }
    } else {
        el.style.display = 'none';
        el.classList.remove('show');
    }
    setTimeout(() => {
        const anyOpen = document.querySelector('.modal.show, .modal[style*="display: block"]');
        if (!anyOpen) {
            document.querySelectorAll('.modal-backdrop').forEach(b => b.remove());
            document.body.classList.remove('modal-open');
            document.body.style.removeProperty('padding-right');
            document.body.style.removeProperty('overflow');
        }
    }, 150);
}


// Toast Notification Helper
function showToast(message, type = 'info') {
    const toastEl = document.getElementById('liveToast');
    const toastMsg = document.getElementById('toastMessage');
    if (!toastEl || !toastMsg) return;
    toastEl.className = `toast align-items-center text-white border-0 shadow-lg bg-${type}`;
    toastMsg.textContent = message;
    if (typeof bootstrap !== 'undefined') {
        const toast = new bootstrap.Toast(toastEl, { delay: 4000 });
        toast.show();
    } else {
        // Fallback visual notification
        toastEl.style.display = 'block';
        toastEl.style.opacity = '1';
        setTimeout(() => { toastEl.style.display = 'none'; }, 4000);
    }
}

// Navigation Tab Switching
function initNavigation() {
    initNavbarToggler();

    const navLinks = document.querySelectorAll('#mainNav .nav-link');
    navLinks.forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            const tabName = link.dataset.tab;
            if (tabName) {
                switchToTab(tabName);
                closeMobileNavbar();
            }
        });
    });
}

function initNavbarToggler() {
    const toggler = document.querySelector('.navbar-toggler');
    const navCollapse = document.getElementById('mainNavbarContent');
    if (!toggler || !navCollapse) return;

    // Direct, reliable click handler
    toggler.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (typeof bootstrap !== 'undefined' && bootstrap.Collapse) {
            const bsCollapse = bootstrap.Collapse.getOrCreateInstance(navCollapse, { toggle: false });
            bsCollapse.toggle();
        } else {
            navCollapse.classList.toggle('show');
        }
    });

    // Close menu when clicking anywhere outside navbar
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.navbar-minimal') && navCollapse.classList.contains('show')) {
            closeMobileNavbar();
        }
    });
}

function closeMobileNavbar() {
    const navCollapse = document.getElementById('mainNavbarContent');
    if (navCollapse && navCollapse.classList.contains('show')) {
        if (typeof bootstrap !== 'undefined' && bootstrap.Collapse) {
            const bsCollapse = bootstrap.Collapse.getInstance(navCollapse);
            if (bsCollapse) bsCollapse.hide();
            else navCollapse.classList.remove('show');
        } else {
            navCollapse.classList.remove('show');
        }
    }
}

function switchToTab(tabName) {
    closeMobileNavbar();
    state.currentTab = tabName;
    document.querySelectorAll('#mainNav .nav-link').forEach(l => {
        l.classList.toggle('active', l.dataset.tab === tabName);
    });
    document.querySelectorAll('.tab-section').forEach(sec => {
        sec.classList.add('d-none');
        sec.classList.remove('active');
    });

    const targetSec = document.getElementById(tabName);
    if (targetSec) {
        targetSec.classList.remove('d-none');
        targetSec.classList.add('active');
    }

    if (tabName === 'dashboard') loadDashboard();
    if (tabName === 'timetable') renderMatrixTimetable();
    if (tabName === 'tasks') renderTasksView();
    if (tabName === 'weekly') renderWeeklyWorkload();
    if (tabName === 'events') renderFixedEventsTable();
    if (tabName === 'availability') renderAvailabilitySettings();
    if (tabName === 'analytics') renderAnalytics();
    if (tabName === 'settings') { populateSettingsForm(); loadHolidays(); }

}

function initDatePicker() {
    const picker = document.getElementById('timetableDatePicker');
    if (picker) {
        picker.value = state.selectedDate;
        picker.addEventListener('change', (e) => {
            state.selectedDate = e.target.value;
            if (document.getElementById('matrixSubView') && !document.getElementById('matrixSubView').classList.contains('d-none')) {
                renderMatrixTimetable();
            } else {
                renderTimetableGrid();
            }
        });
    }
}

// Data Fetching with Response Validation
async function loadAllData() {
    try {
        const sysTime = getClientSystemDateTime();
        const curDate = state.selectedDate || sysTime.date;
        const [tasksRes, eventsRes, availRes, schedRes, holidaysRes, todayAvailRes, dateOverridesRes] = await Promise.all([
            fetch('/api/tasks'),
            fetch('/api/fixed-events'),
            fetch('/api/availability'),
            fetch(`/api/timetable?startDate=${curDate}&clientNow=${encodeURIComponent(sysTime.iso)}`),
            fetch('/api/holidays'),
            fetch(`/api/availability/today?date=${curDate}&clientNow=${encodeURIComponent(sysTime.iso)}`),
            fetch('/api/availability/date-overrides')
        ]);

        if (!tasksRes.ok || !eventsRes.ok || !availRes.ok || !schedRes.ok) {
            throw new Error("One or more server requests failed.");
        }

        state.tasks = await tasksRes.json() || [];
        state.fixedEvents = await eventsRes.json() || [];
        state.availability = await availRes.json() || [];
        state.schedule = await schedRes.json() || null;
        if (holidaysRes && holidaysRes.ok) {
            state.holidays = await holidaysRes.json() || [];
        }
        if (todayAvailRes && todayAvailRes.ok) {
            state.todayAvailability = await todayAvailRes.json() || null;
        }
        if (dateOverridesRes && dateOverridesRes.ok) {
            state.dateOverrides = await dateOverridesRes.json() || [];
        }


        // Re-render dashboard & floating clock status
        loadDashboard();
        updateFloatingClock();

        // Re-render the active view to reflect all changes immediately
        if (state.currentTab === 'tasks') renderTasksView();
        else if (state.currentTab === 'timetable') renderMatrixTimetable();
        else if (state.currentTab === 'weekly') renderWeeklyWorkload();
        else if (state.currentTab === 'events') renderFixedEventsTable();
        else if (state.currentTab === 'availability') renderAvailabilitySettings();
        else if (state.currentTab === 'analytics') renderAnalytics();
        else if (state.currentTab === 'settings') renderHolidayList();

        // Check for deadline shortfalls / insufficient time and prompt dialog
        checkAndPromptDeadlineShortfalls();

        // Check for elapsed/uncompleted tasks to prompt the user
        checkAndPromptOverdueTasks();
    } catch (err) {
        console.error("Error loading application data:", err);
        showToast("Error connecting to server backend", "danger");
    }
}



// --- DEADLINE SHORTFALL / INSUFFICIENT TIME PROMPTER ---
let currentShortfallBaseDeadline = '';

function selectShortfallOption(option) {
    const btnExtend = document.getElementById('btnShortfallOptExtend');
    const btnHours = document.getElementById('btnShortfallOptHours');
    const panelExtend = document.getElementById('shortfallPanelExtend');
    const panelHours = document.getElementById('shortfallPanelHours');

    if (option === 'extend') {
        if (btnExtend) {
            btnExtend.className = 'btn btn-sm rounded-pill btn-primary fw-bold';
        }
        if (btnHours) {
            btnHours.className = 'btn btn-sm rounded-pill btn-light text-secondary fw-semibold';
        }
        if (panelExtend) panelExtend.classList.remove('d-none');
        if (panelHours) panelHours.classList.add('d-none');
    } else {
        if (btnExtend) {
            btnExtend.className = 'btn btn-sm rounded-pill btn-light text-secondary fw-semibold';
        }
        if (btnHours) {
            btnHours.className = 'btn btn-sm rounded-pill btn-success fw-bold';
        }
        if (panelExtend) panelExtend.classList.add('d-none');
        if (panelHours) panelHours.classList.remove('d-none');
    }
}

function onShortfallDeadlineDateChange(dateStr) {
    const badge = document.getElementById('shortfallNewDeadlineDayBadge');
    if (!badge || !dateStr) {
        if (badge) badge.textContent = '';
        return;
    }
    const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    try {
        const dObj = new Date(dateStr + 'T00:00:00');
        const dayName = days[dObj.getDay()];
        badge.textContent = dayName;
    } catch (e) {
        badge.textContent = '';
    }
}

function adjustShortfallDeadline(daysToAdd) {
    const input = document.getElementById('shortfallNewDeadlineInput');
    if (!input) return;

    let base = currentShortfallBaseDeadline ? new Date(currentShortfallBaseDeadline + 'T00:00:00') : new Date();
    if (isNaN(base.getTime())) base = new Date();

    base.setDate(base.getDate() + daysToAdd);
    const newDateStr = getLocalDateString(base);
    input.value = newDateStr;
    onShortfallDeadlineDateChange(newDateStr);
}

function setShortfallExtraPreset(start, end) {
    const startIn = document.getElementById('shortfallExtraStartInput');
    const endIn = document.getElementById('shortfallExtraEndInput');
    if (startIn) startIn.value = start;
    if (endIn) endIn.value = end;
}

function checkAndPromptDeadlineShortfalls() {
    if (!state.schedule || !state.schedule.shortfalls || state.schedule.shortfalls.length === 0) return;

    // Find the first unresolved shortfall that hasn't been dismissed in this session
    const shortfall = state.schedule.shortfalls.find(s => !sessionStorage.getItem('dismissed_shortfall_' + s.taskId));
    if (!shortfall) return;

    const modalEl = document.getElementById('deadlineShortfallModal');
    if (!modalEl) return;

    document.getElementById('shortfallTaskId').value = shortfall.taskId;
    document.getElementById('shortfallTaskTitle').innerText = shortfall.taskTitle;
    document.getElementById('shortfallMessage').innerText = `Available working hours before deadline (${formatDateDisplay(shortfall.deadline)}) are not enough to complete this task. Shortfall of ${shortfall.deficitMinutes} mins (${shortfall.deficitHours} hrs).`;

    document.getElementById('shortfallRequiredTime').innerText = `${Math.round(shortfall.requiredMinutes / 60 * 10) / 10}h (${shortfall.requiredMinutes}m)`;
    document.getElementById('shortfallAvailableTime').innerText = `${Math.round(shortfall.scheduledBeforeDeadlineMins / 60 * 10) / 10}h (${shortfall.scheduledBeforeDeadlineMins}m)`;
    document.getElementById('shortfallDeficitTime').innerText = `-${shortfall.deficitMinutes}m (-${shortfall.deficitHours}h)`;

    currentShortfallBaseDeadline = shortfall.deadline || getLocalDateString(new Date());

    // Populate day select dropdown
    const daySelect = document.getElementById('shortfallExtraDaySelect');
    if (daySelect) {
        const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
        daySelect.innerHTML = (shortfall.datesBeforeDeadline || []).map(dStr => {
            const dObj = new Date(dStr + 'T00:00:00');
            const dayName = days[dObj.getDay()];
            const isToday = dStr === getLocalDateString(new Date());
            return `<option value="${dayName}" data-date="${dStr}">${formatDateDisplay(dStr)} (${dayName}${isToday ? ' - Today' : ''})</option>`;
        }).join('');

        if (daySelect.options.length === 0) {
            const today = new Date();
            const dayName = days[today.getDay()];
            const dStr = getLocalDateString(today);
            daySelect.innerHTML = `<option value="${dayName}" data-date="${dStr}">${formatDateDisplay(dStr)} (${dayName} - Today)</option>`;
        }
    }

    // Default new extended deadline: current deadline + 2 days
    const newDeadInput = document.getElementById('shortfallNewDeadlineInput');
    if (newDeadInput) {
        newDeadInput.min = getLocalDateString(new Date());
        let currD = shortfall.deadline ? new Date(shortfall.deadline + 'T00:00:00') : new Date();
        if (isNaN(currD.getTime())) currD = new Date();
        currD.setDate(currD.getDate() + 2);
        const defStr = getLocalDateString(currD);
        newDeadInput.value = defStr;
        onShortfallDeadlineDateChange(defStr);
    }

    selectShortfallOption('extend');
    openModal('deadlineShortfallModal');
}

async function submitShortfallExtraHours() {
    const taskId = document.getElementById('shortfallTaskId').value;
    const daySelect = document.getElementById('shortfallExtraDaySelect');
    const dayName = daySelect ? daySelect.value : "Monday";
    const startTime = document.getElementById('shortfallExtraStartInput').value || "20:00";
    const endTime = document.getElementById('shortfallExtraEndInput').value || "22:00";

    if (taskId) {
        sessionStorage.setItem('dismissed_shortfall_' + taskId, 'true');
    }

    try {
        const res = await fetch('/api/availability/add-extra-hours', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ day: dayName, startTime, endTime })
        });
        if (res.ok) {
            closeModal('deadlineShortfallModal');
            showToast(`Extra hours added (${startTime} - ${endTime}) on ${dayName}! Timetable re-optimized. 🎉`, "success");
            await loadAllData();
            await triggerTimetableGeneration();
        } else {
            const data = await res.json();
            showToast(data.error || "Failed to add extra hours", "danger");
        }
    } catch (err) {
        showToast("Server connection error", "danger");
    }
}

async function submitShortfallExtendDeadline() {
    const taskId = document.getElementById('shortfallTaskId').value;
    const newDeadline = document.getElementById('shortfallNewDeadlineInput').value;

    if (!taskId || !newDeadline) {
        showToast("Please pick a new deadline date", "warning");
        return;
    }

    if (taskId) {
        sessionStorage.setItem('dismissed_shortfall_' + taskId, 'true');
    }

    try {
        const res = await fetch(`/api/tasks/${taskId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ deadline: newDeadline })
        });
        if (res.ok) {
            closeModal('deadlineShortfallModal');
            showToast(`Deadline extended to ${formatDateDisplay(newDeadline)}! Timetable re-optimized. 📅`, "success");
            await loadAllData();
            await triggerTimetableGeneration();
        } else {
            showToast("Failed to extend deadline", "danger");
        }
    } catch (err) {
        showToast("Server connection error", "danger");
    }
}

function dismissShortfallModal(dontAskAgain = false) {
    const taskId = document.getElementById('shortfallTaskId').value;
    if (taskId) {
        sessionStorage.setItem('dismissed_shortfall_' + taskId, 'true');
    }
    closeModal('deadlineShortfallModal');
}


// --- AUTOMATIC UNCOMPLETED / ELAPSED TASK PROMPTER ---
function checkAndPromptOverdueTasks() {
    if (!state.schedule || !state.schedule.timetable) return;

    const now = new Date();
    const todayStr = getLocalDateString(now);
    const currentHoursMins = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    // Find any uncompleted task scheduled for today or past days whose time has elapsed
    const overdueScheduleItem = state.schedule.timetable.find(item => {
        const task = state.tasks.find(t => (t.id && t.id === item.taskId) || (t._id && t._id === item.taskId));
        if (!task || task.completed) return false;

        const tId = task.id || task._id;
        if (sessionStorage.getItem(`prompted_${tId}`)) return false;

        if (item.date < todayStr) return true;
        if (item.date === todayStr && item.endTime <= currentHoursMins) return true;
        return false;
    });

    if (overdueScheduleItem) {
        const task = state.tasks.find(t => (t.id && t.id === overdueScheduleItem.taskId) || (t._id && t._id === overdueScheduleItem.taskId));
        if (task) {
            openOverduePromptModal(task, overdueScheduleItem);
        }
    }
}

function openOverduePromptModal(task, schedItem) {
    const titleEl = document.getElementById('overduePromptTaskTitle');
    const timeEl = document.getElementById('overduePromptTime');
    const remInput = document.getElementById('overdueRemainingMinsInput');
    const taskIdInput = document.getElementById('overduePromptTaskId');
    const reschedBox = document.getElementById('overdueRescheduleBox');

    if (!titleEl) return;

    const tId = task.id || task._id;
    taskIdInput.value = tId;
    titleEl.textContent = task.title;
    timeEl.textContent = `${formatDateDisplay(schedItem.date)} at ${schedItem.startTime} – ${schedItem.endTime}`;
    
    const defRem = task.remainingDuration || task.estimatedDuration || 60;
    if (remInput) remInput.value = defRem;
    if (reschedBox) reschedBox.classList.add('d-none');

    openModal('uncompletedTaskPromptModal');
}

function toggleOverdueRescheduleBox(show = true) {
    const box = document.getElementById('overdueRescheduleBox');
    if (!box) return;
    if (show) {
        box.classList.remove('d-none');
    } else {
        box.classList.toggle('d-none');
    }
}

function setOverdueRemainingMins(mins) {
    const input = document.getElementById('overdueRemainingMinsInput');
    if (input) input.value = mins;
}

async function markOverdueTaskCompleted() {
    const taskId = document.getElementById('overduePromptTaskId').value;
    if (taskId) {
        sessionStorage.setItem(`prompted_${taskId}`, 'true');
    }
    closeModal('uncompletedTaskPromptModal');
    await toggleTaskComplete(taskId, true);
    showToast("Task completed! Proceeding with next scheduled tasks. 🎉", "success");
    await loadAllData();
}

async function submitOverdueReschedule() {
    const taskId = document.getElementById('overduePromptTaskId').value;
    const remainingDuration = parseInt(document.getElementById('overdueRemainingMinsInput').value) || 60;

    if (taskId) {
        sessionStorage.setItem(`prompted_${taskId}`, 'true');
    }

    try {
        const res = await fetch(`/api/tasks/${taskId}/reschedule`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ remainingDuration })
        });
        const data = await res.json();

        if (data.success) {
            closeModal('uncompletedTaskPromptModal');
            showToast(`Task remaining ${remainingDuration} mins moved to next hour/slot! 🚀`, "success");
            await loadAllData();
        } else {
            showToast(data.error || "Error rescheduling task", "danger");
        }
    } catch (err) {
        showToast("Error connecting to server", "danger");
    }
}


// --- DASHBOARD FUNCTIONS ---
function loadDashboard() {
    const todayObj = new Date();
    const todayStr = getLocalDateString(todayObj);
    const dayName = todayObj.toLocaleDateString('en-US', { weekday: 'long' });

    // Update greeting banner
    const greetingEl = document.getElementById('dashGreetingTitle');
    const todayDateLabel = document.getElementById('dashTodayDateLabel');
    const dayStatusBadge = document.getElementById('dashDayStatusBadge');
    const scheduledSummary = document.getElementById('dashTodayScheduledSummary');

    if (greetingEl) {
        const hour = todayObj.getHours();
        const timeGreeting = hour < 12 ? 'Good Morning' : hour < 17 ? 'Good Afternoon' : 'Good Evening';
        greetingEl.textContent = `👋 ${timeGreeting}!`;
    }
    if (todayDateLabel) {
        todayDateLabel.textContent = `${dayName}, ${formatDateDisplay(todayStr)}`;
    }

    // Check holiday / weekly off status for today
    const holidayEntry = (state.holidays || []).find(h => h.date === todayStr);
    const weeklyOff = state.settings?.weeklyOffDays || ['Saturday', 'Sunday'];
    const isWeeklyOff = weeklyOff.includes(dayName);

    if (dayStatusBadge) {
        if (holidayEntry) {
            if (holidayEntry.isWorkingOverride) {
                dayStatusBadge.className = 'badge bg-success text-white rounded-pill px-3 py-1';
                dayStatusBadge.innerHTML = '<i class="fa-solid fa-briefcase me-1"></i> Working Day (Override)';
            } else {
                dayStatusBadge.className = 'badge bg-danger text-white rounded-pill px-3 py-1';
                dayStatusBadge.innerHTML = `<i class="fa-solid fa-umbrella-beach me-1"></i> Holiday: ${holidayEntry.label || 'Off'}`;
            }
        } else if (isWeeklyOff) {
            dayStatusBadge.className = 'badge bg-secondary text-white rounded-pill px-3 py-1';
            dayStatusBadge.innerHTML = '<i class="fa-solid fa-calendar-xmark me-1"></i> Weekly Off Day';
        } else {
            dayStatusBadge.className = 'badge bg-success-subtle text-success border border-success-subtle rounded-pill px-3 py-1';
            dayStatusBadge.innerHTML = '<i class="fa-solid fa-briefcase me-1"></i> Active Working Day';
        }
    }

    // Calculate metrics
    const pending = state.tasks.filter(t => !t.completed);
    const completed = state.tasks.filter(t => t.completed);
    const overdue = state.tasks.filter(t => !t.completed && t.deadline && t.deadline < todayStr);
    const total = state.tasks.length;

    const totalEl = document.getElementById('dashTotalTasks');
    const pendingEl = document.getElementById('dashPendingTasks');
    const completedEl = document.getElementById('dashCompletedTasks');
    const overdueEl = document.getElementById('dashOverdueTasks');

    if (totalEl) totalEl.textContent = total;
    if (pendingEl) pendingEl.textContent = pending.length;
    if (completedEl) completedEl.textContent = completed.length;
    if (overdueEl) overdueEl.textContent = overdue.length;

    // Today's scheduled duration summary
    const todayItems = state.schedule?.timetable?.filter(s => s.date === todayStr) || [];
    const totalScheduledMins = todayItems.reduce((acc, item) => acc + (item.duration || 0), 0);
    if (scheduledSummary) {
        if (todayItems.length > 0) {
            const h = Math.floor(totalScheduledMins / 60);
            const m = totalScheduledMins % 60;
            const timeStr = h > 0 ? `${h}h ${m > 0 ? m + 'm' : ''}` : `${m}m`;
            scheduledSummary.innerHTML = `⚡ <strong>${todayItems.length} task${todayItems.length > 1 ? 's' : ''}</strong> scheduled today (${timeStr})`;
        } else {
            scheduledSummary.textContent = 'No tasks scheduled for today';
        }
    }

    renderDashboardTimetable();
    renderDashboardPriorityFocus();
    renderDashboardRisks();
}

function renderDashboardTimetable() {
    const list = document.getElementById('dashTimetableList');
    const countBadge = document.getElementById('dashTodaySlotsCount');
    if (!list) return;

    const todayStr = getLocalDateString(new Date());
    const todayItems = state.schedule?.timetable?.filter(s => s.date === todayStr) || [];

    if (countBadge) {
        countBadge.textContent = `${todayItems.length} Slot${todayItems.length === 1 ? '' : 's'}`;
    }

    if (todayItems.length === 0) {
        const todayObj = new Date();
        const dayName = todayObj.toLocaleDateString('en-US', { weekday: 'long' });
        const holidayEntry = (state.holidays || []).find(h => h.date === todayStr);
        const weeklyOff = state.settings?.weeklyOffDays || ['Saturday', 'Sunday'];
        const isOff = (holidayEntry && !holidayEntry.isWorkingOverride) || (weeklyOff.includes(dayName) && (!holidayEntry || !holidayEntry.isWorkingOverride));

        if (isOff) {
            list.innerHTML = `
                <div class="p-5 text-center text-muted">
                    <i class="fa-solid fa-umbrella-beach text-warning fs-1 mb-3 d-block"></i>
                    <h6 class="fw-bold text-dark mb-1">Today is an Off Day</h6>
                    <p class="small text-muted mb-3">Tasks have automatically shifted to your next working day. Enjoy your free time!</p>
                    <button class="btn btn-sm btn-outline-primary rounded-pill px-3" onclick="switchToTab('settings')">
                        <i class="fa-solid fa-gear me-1"></i> Manage Off Days in Settings
                    </button>
                </div>`;
        } else {
            list.innerHTML = `
                <div class="p-5 text-center text-muted">
                    <i class="fa-solid fa-calendar-check text-primary fs-1 mb-3 d-block"></i>
                    <h6 class="fw-bold text-dark mb-1">No tasks scheduled for today</h6>
                    <p class="small text-muted mb-3">All your pending tasks are scheduled on upcoming days or all caught up.</p>
                    <div class="d-flex justify-content-center gap-2">
                        <button class="btn btn-sm btn-primary-glow rounded-pill px-3" onclick="openAddTaskModal()">
                            <i class="fa-solid fa-plus me-1"></i> Add a Task
                        </button>
                        <button class="btn btn-sm btn-outline-primary rounded-pill px-3" onclick="triggerTimetableGeneration()">
                            <i class="fa-solid fa-wand-magic-sparkles me-1"></i> Optimize Schedule
                        </button>
                    </div>
                </div>`;
        }
        return;
    }

    list.innerHTML = todayItems.map(item => `
        <div class="list-group-item border-0 border-bottom px-4 py-3 d-flex justify-content-between align-items-center cursor-pointer hover-bg-light"
             onclick="openTaskDetailModal('${item.taskId}', ${JSON.stringify(item).replace(/"/g, '&quot;')})">
            <div class="d-flex align-items-center gap-3">
                <span class="badge bg-primary-subtle text-primary border border-primary-subtle px-3 py-2 font-monospace fw-bold">
                    ${item.startTime} – ${item.endTime}
                </span>
                <div>
                    <h6 class="fw-bold mb-0 text-dark">${item.title}</h6>
                    <div class="d-flex align-items-center gap-2 mt-1">
                        <span class="badge bg-light text-secondary border fs-8">${item.category || 'General'}</span>
                        <span class="badge bg-${item.priority === 'high' ? 'danger text-white' : item.priority === 'medium' ? 'warning text-dark' : 'success text-white'} text-capitalize fs-8">
                            ${item.priority}
                        </span>
                        <small class="text-muted"><i class="fa-regular fa-clock me-1"></i>${item.duration}m</small>
                    </div>
                </div>
            </div>
            <button class="btn btn-sm btn-outline-success rounded-pill fw-bold px-3 py-1-5 d-flex align-items-center gap-1 shadow-2xs text-nowrap"
                onclick="event.stopPropagation(); completeTaskSlot('${item.taskId}', ${JSON.stringify(item).replace(/"/g, '&quot;')});"
                title="Mark this task as complete">
                <i class="fa-regular fa-circle-check"></i>
                <span style="font-size: 0.82rem;">Mark as Complete</span>
            </button>
        </div>
    `).join('');

}

function renderDashboardPriorityFocus() {
    const list = document.getElementById('dashPriorityFocusList');
    if (!list) return;

    const pending = state.tasks.filter(t => !t.completed);
    const highPrio = pending.filter(t => t.priority === 'high');
    const otherPending = pending.filter(t => t.priority !== 'high');

    // High priority first, then soonest deadline
    const focusTasks = [...highPrio, ...otherPending].slice(0, 4);

    if (focusTasks.length === 0) {
        list.innerHTML = `
            <div class="p-4 text-center text-success">
                <i class="fa-solid fa-circle-check fs-2 mb-2 d-block"></i>
                <p class="mb-0 fw-bold small">All tasks completed! Great work.</p>
            </div>`;
        return;
    }

    const todayStr = getLocalDateString(new Date());

    list.innerHTML = focusTasks.map(t => {
        const taskId = t.id || t._id;
        const isUrgent = t.deadline && t.deadline <= todayStr;
        const prioBadge = t.priority === 'high'
            ? '<span class="badge bg-danger text-white">🔴 High</span>'
            : t.priority === 'medium'
            ? '<span class="badge bg-warning text-dark">🟡 Med</span>'
            : '<span class="badge bg-success text-white">🟢 Low</span>';

        return `
            <div class="list-group-item border-0 border-bottom px-4 py-3 cursor-pointer hover-bg-light"
                 onclick="openTaskDetailModal('${taskId}')">
                <div class="d-flex justify-content-between align-items-center mb-1">
                    <h6 class="fw-bold mb-0 text-dark text-truncate" style="max-width: 220px;">${t.title}</h6>
                    ${prioBadge}
                </div>
                <div class="d-flex justify-content-between align-items-center">
                    <small class="${isUrgent ? 'text-danger fw-bold' : 'text-muted'}">
                        <i class="fa-regular fa-calendar me-1"></i> Due: ${t.deadline ? formatDateDisplay(t.deadline) : 'No deadline'}
                    </small>
                    <small class="text-muted"><i class="fa-solid fa-hourglass-half me-1"></i>${t.remainingDuration || t.estimatedDuration || 60}m</small>
                </div>
            </div>`;
    }).join('');
}

function renderDashboardRisks() {
    const list = document.getElementById('dashRiskTasksList');
    const badge = document.getElementById('dashRiskCountBadge');
    if (!list) return;

    const risks = state.schedule?.risks || {};
    const riskEntries = Object.entries(risks);

    const urgentRisks = riskEntries.filter(([tId, risk]) => risk.level === 'critical' || risk.level === 'high');

    if (badge) {
        badge.textContent = `${urgentRisks.length} Risk${urgentRisks.length === 1 ? '' : 's'}`;
        badge.className = urgentRisks.length > 0
            ? 'badge bg-danger text-white px-2 py-1 rounded-pill'
            : 'badge bg-success-subtle text-success border border-success-subtle px-2 py-1 rounded-pill';
    }

    if (urgentRisks.length === 0) {
        list.innerHTML = `
            <div class="p-4 text-center text-success">
                <i class="fa-solid fa-shield-halved fs-2 mb-2 d-block"></i>
                <p class="mb-0 fw-semibold small">All tasks have sufficient time cushion before deadlines.</p>
            </div>`;
        return;
    }

    list.innerHTML = urgentRisks.map(([tId, risk]) => {
        const task = state.tasks.find(t => t.id === tId || t._id === tId);
        if (!task || task.completed) return '';
        return `
            <div class="list-group-item border-0 border-bottom px-4 py-3 cursor-pointer hover-bg-light" onclick="openTaskDetailModal('${tId}')">
                <div class="d-flex justify-content-between align-items-center mb-1">
                    <h6 class="fw-bold mb-0 text-dark">${task.title}</h6>
                    <span class="badge bg-${risk.color}">${risk.label}</span>
                </div>
                <small class="text-muted d-block mb-1"><i class="fa-solid fa-calendar me-1"></i> Due: ${formatDateDisplay(task.deadline)}</small>
                <small class="text-danger-emphasis fw-medium">${risk.message}</small>
            </div>`;
    }).join('');
}


// --- SETTINGS FUNCTIONS ---
async function loadSettings() {
    try {
        const res = await fetch('/api/settings');
        if (res.ok) {
            const data = await res.json();
            // Ensure weeklyOffDays always present
            data.weeklyOffDays = data.weeklyOffDays || ['Saturday', 'Sunday'];
            state.settings = data;
            localStorage.setItem('smarttask_settings', JSON.stringify(data));
        } else {
            const cached = localStorage.getItem('smarttask_settings');
            if (cached) {
                const parsed = JSON.parse(cached);
                parsed.weeklyOffDays = parsed.weeklyOffDays || ['Saturday', 'Sunday'];
                state.settings = parsed;
            }
        }
    } catch (e) {
        const cached = localStorage.getItem('smarttask_settings');
        if (cached) {
            const parsed = JSON.parse(cached);
            parsed.weeklyOffDays = parsed.weeklyOffDays || ['Saturday', 'Sunday'];
            state.settings = parsed;
        }
    }
    state.settings.weeklyOffDays = state.settings.weeklyOffDays || ['Saturday', 'Sunday'];
    populateSettingsForm();
}

function populateSettingsForm() {
    const s = state.settings;
    if (!s) return;
    const minDurInput = document.getElementById('settingMinDuration');
    const autoGenInput = document.getElementById('settingAutoGenerate');
    const showFreeInput = document.getElementById('settingShowFreeTime');

    if (minDurInput) minDurInput.value = s.minimumDuration || 15;
    if (autoGenInput) autoGenInput.checked = s.autoGenerate !== false;
    if (showFreeInput) showFreeInput.checked = s.showFreeTime !== false;

    renderWeeklyOffDaysPills(s.weeklyOffDays || ['Saturday', 'Sunday']);
}

function renderWeeklyOffDaysPills(offDays) {
    const container = document.getElementById('weeklyOffDaysPills');
    if (!container) return;
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const offSet = new Set(offDays);
    container.innerHTML = days.map(day => {
        const isOff = offSet.has(day);
        const shortDay = day.slice(0, 3);
        return `
            <button type="button"
                class="btn btn-sm fw-bold rounded-pill px-3 py-1 ${isOff ? 'btn-danger' : 'btn-outline-success'}"
                onclick="toggleWeeklyOffDay('${day}')"
                title="${isOff ? 'Click to make ' + day + ' a working day' : 'Click to make ' + day + ' an off day'}"
                data-day="${day}">
                ${isOff ? '<i class="fa-solid fa-xmark me-1"></i>' : '<i class="fa-solid fa-check me-1"></i>'}${shortDay}
            </button>`;
    }).join('');
}

function toggleWeeklyOffDay(day) {
    const currentOff = state.settings.weeklyOffDays || ['Saturday', 'Sunday'];
    const offSet = new Set(currentOff);
    if (offSet.has(day)) {
        offSet.delete(day);
        showToast(`${day} is now a working day`, 'success');
    } else {
        offSet.add(day);
        showToast(`${day} is now an off day — tasks will skip it`, 'info');
    }
    state.settings.weeklyOffDays = Array.from(offSet);
    renderWeeklyOffDaysPills(state.settings.weeklyOffDays);
    // Auto-save so the change is reflected immediately
    saveSettings(true);
}

async function saveSettings(silent = false) {
    const minDuration = parseInt(document.getElementById('settingMinDuration')?.value) || 15;
    const autoGenerate = Boolean(document.getElementById('settingAutoGenerate')?.checked);
    const showFreeTime = Boolean(document.getElementById('settingShowFreeTime')?.checked);
    const weeklyOffDays = state.settings.weeklyOffDays || ['Saturday', 'Sunday'];

    const payload = {
        minimumDuration: minDuration,
        autoGenerate,
        showFreeTime,
        weeklyOffDays
    };

    state.settings = payload;
    localStorage.setItem('smarttask_settings', JSON.stringify(payload));

    try {
        const res = await fetch('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (res.ok) {
            if (!silent) showToast("Settings saved successfully!", "success");
            // Regenerate timetable since off days changed
            await triggerTimetableGeneration();
        } else {
            if (!silent) showToast("Settings saved locally", "info");
        }
    } catch (e) {
        if (!silent) showToast("Settings saved locally", "info");
    }
}

// --- TASK POPUP MODAL ---
function openTaskDetailModal(taskId, itemData = null) {
    const task = state.tasks.find(t => t.id === taskId || t._id === taskId);
    const modalHeader = document.getElementById('taskDetailHeader');
    
    const cat = itemData?.category || task?.category || 'General';
    const title = itemData?.title || task?.title || 'Scheduled Item';
    const timeStr = itemData ? `${itemData.startTime} - ${itemData.endTime}` : (task ? `${task.estimatedDuration} mins` : '');
    const dateStr = itemData?.date || task?.deadline || state.selectedDate;
    const prio = itemData?.priority || task?.priority || 'medium';
    const desc = task?.description || 'No description provided.';
    const subtasks = task?.subtasks || [];

    const categoryColors = {
        'Project': 'linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%)',
        'Study': 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)',
        'Work': 'linear-gradient(135deg, #06b6d4 0%, #0e7490 100%)',
        'Personal': 'linear-gradient(135deg, #10b981 0%, #047857 100%)',
        'Health': 'linear-gradient(135deg, #ec4899 0%, #be185d 100%)',
        'Break': 'linear-gradient(135deg, #64748b 0%, #334155 100%)'
    };
    if (modalHeader) modalHeader.style.background = categoryColors[cat] || categoryColors['Project'];

    document.getElementById('detailCategoryBadge').textContent = cat;
    document.getElementById('detailTitle').textContent = title;
    if (task?.isRecurring || itemData?.isRecurring) {
        const rLabel = itemData?.recurrenceLabel || getTaskRecurrenceLabel(task) || 'Recurring';
        document.getElementById('detailDateBadge').innerHTML = `<i class="fa-solid fa-arrows-rotate me-1 text-info"></i> ${rLabel} &bull; ${formatDateDisplay(dateStr)}`;
    } else {
        document.getElementById('detailDateBadge').textContent = `Date / Due: ${formatDateDisplay(dateStr)}`;
    }

    const prioBadge = document.getElementById('detailPriorityBadge');
    prioBadge.className = `badge fs-7 px-3 py-2 rounded-pill bg-${prio === 'high' ? 'danger' : prio === 'medium' ? 'warning text-dark' : 'success'} text-capitalize`;
    prioBadge.textContent = `${prio} Priority`;

    // Real-Time Time Elapsed Check
    const elapsedContainer = document.getElementById('detailTimeElapsedPrompt');
    if (elapsedContainer) {
        let isTimeElapsed = false;
        const now = new Date();
        const todayStr = getLocalDateString(now);
        const currentHoursMins = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

        if (itemData && itemData.date && itemData.endTime) {
            if (itemData.date < todayStr || (itemData.date === todayStr && itemData.endTime <= currentHoursMins)) {
                isTimeElapsed = true;
            }
        }

        if (task && !task.completed && isTimeElapsed) {
            const remDur = task.remainingDuration || task.estimatedDuration || 30;
            elapsedContainer.innerHTML = `
                <div class="alert alert-warning border-warning shadow-sm rounded-3 p-3 mb-3">
                    <div class="d-flex align-items-center justify-content-between mb-2">
                        <h6 class="fw-bold mb-0 text-dark"><i class="fa-solid fa-clock text-warning me-2"></i> Scheduled Time Passed!</h6>
                        <span class="badge bg-warning text-dark fw-bold">Action Needed</span>
                    </div>
                    <p class="small text-muted mb-3">The scheduled time for <strong>${title}</strong> has passed. Have you completed this task?</p>
                    <div class="d-flex gap-2">
                        <button class="btn btn-sm btn-success rounded-pill fw-bold" onclick="markTaskDoneFromPopup('${task.id || task._id}')">
                            <i class="fa-solid fa-circle-check me-1"></i> Yes, Completed
                        </button>
                        <button class="btn btn-sm btn-outline-danger rounded-pill fw-bold" onclick="toggleRescheduleFormInPopup()">
                            <i class="fa-solid fa-rotate-left me-1"></i> No, Reschedule Remaining
                        </button>
                    </div>
                    <div id="popupRescheduleForm" class="mt-3 pt-3 border-top d-none">
                        <label class="form-label fw-bold small text-dark mb-1">Enter Remaining Minutes Needed:</label>
                        <div class="input-group input-group-sm">
                            <input type="number" id="popupRemainingMinsInput" class="form-control fw-bold" value="${remDur}" min="15" step="15">
                            <button class="btn btn-primary fw-bold" onclick="submitPopupReschedule('${task.id || task._id}')">
                                <i class="fa-solid fa-wand-magic-sparkles me-1"></i> Reschedule to Next Free Gap
                            </button>
                        </div>
                    </div>
                </div>`;
        } else {
            elapsedContainer.innerHTML = '';
        }
    }

    const riskBox = document.getElementById('detailRiskBox');
    const risk = state.schedule?.risks?.[taskId];
    if (risk && risk.level !== 'low') {
        riskBox.innerHTML = `
            <div class="alert alert-${risk.color} py-2 px-3 mb-3 rounded-3 small">
                <strong>${risk.label}</strong>: ${risk.message}
            </div>`;
    } else {
        riskBox.innerHTML = '';
    }

    const subContainer = document.getElementById('detailSubtasksList');
    if (subtasks.length > 0) {
        subContainer.innerHTML = subtasks.map(s => `
            <div class="subtask-popup-item d-flex justify-content-between align-items-center mb-1">
                <span class="${s.completed ? 'text-decoration-line-through text-muted' : 'fw-bold'}">${s.order}. ${s.title}</span>
                <span class="badge bg-white text-dark border">${s.duration}m</span>
            </div>
        `).join('');
    } else {
        subContainer.innerHTML = `<small class="text-muted">No subtasks defined for this task.</small>`;
    }

    const completeBtn = document.getElementById('detailCompleteBtn');
    const rescheduleBtn = document.getElementById('detailRescheduleBtn');
    const deleteBtn = document.getElementById('detailDeleteBtn');

    if (task) {
        const tId = task.id || task._id;
        const currentRemaining = (task.remainingDuration !== undefined && task.remainingDuration !== null) ? task.remainingDuration : (task.completed ? 0 : (task.estimatedDuration || 60));
        const partDur = itemData && itemData.duration ? parseInt(itemData.duration) : currentRemaining;

        completeBtn.style.display = 'inline-block';
        if (task.completed) {
            completeBtn.innerHTML = `<i class="fa-solid fa-rotate-left me-1"></i> Mark Pending`;
            completeBtn.className = 'btn btn-sm btn-outline-secondary rounded-pill fw-bold px-3';
            completeBtn.onclick = async () => {
                await toggleTaskComplete(tId, false);
                closeModal('taskDetailModal');
            };
        } else if (partDur < currentRemaining) {
            completeBtn.innerHTML = `<i class="fa-solid fa-circle-check me-1"></i> Mark Part Complete (${partDur}m)`;
            completeBtn.className = 'btn btn-sm btn-success rounded-pill fw-bold px-3';
            completeBtn.onclick = async () => {
                await completeTaskSlot(tId, itemData);
            };
        } else {
            completeBtn.innerHTML = `<i class="fa-solid fa-circle-check me-1"></i> Mark Complete`;
            completeBtn.className = 'btn btn-sm btn-success rounded-pill fw-bold px-3';
            completeBtn.onclick = async () => {
                await completeTaskSlot(tId, itemData);
            };
        }

        rescheduleBtn.style.display = 'inline-block';
        rescheduleBtn.onclick = () => {
            closeModal('taskDetailModal');
            openRescheduleModal(tId, task.title, task.remainingDuration || task.estimatedDuration);
        };

        deleteBtn.style.display = 'inline-block';
        deleteBtn.onclick = async () => {
            closeModal('taskDetailModal');
            await deleteTask(tId);
        };
    } else {
        completeBtn.style.display = 'none';
        rescheduleBtn.style.display = 'none';
        deleteBtn.style.display = 'none';
    }

    openModal('taskDetailModal');
}

async function completeTaskSlot(taskId, itemData) {
    const task = state.tasks.find(t => (t.id && t.id === taskId) || (t._id && t._id === taskId));
    if (!task) return;

    const estimated = task.estimatedDuration || 60;
    const currentRem = (task.remainingDuration !== undefined && task.remainingDuration !== null) ? task.remainingDuration : (task.completed ? 0 : estimated);
    const slotDuration = itemData && itemData.duration ? parseInt(itemData.duration) : currentRem;

    let newRemaining = currentRem;
    let subtasks = task.subtasks ? [...task.subtasks] : [];

    if (subtasks.length > 0) {
        if (itemData && itemData.subtaskId) {
            subtasks = subtasks.map(s => {
                if (s.id === itemData.subtaskId || s.title === itemData.subtaskTitle) {
                    return { ...s, completed: true };
                }
                return s;
            });
        } else {
            let toDeduct = slotDuration;
            for (let i = 0; i < subtasks.length && toDeduct > 0; i++) {
                if (!subtasks[i].completed) {
                    subtasks[i] = { ...subtasks[i], completed: true };
                    toDeduct -= (subtasks[i].duration || 30);
                }
            }
        }
        newRemaining = subtasks.filter(s => !s.completed).reduce((sum, s) => sum + (s.duration || 30), 0);
    } else {
        newRemaining = Math.max(0, currentRem - slotDuration);
    }

    const isAllComplete = newRemaining <= 0 || (subtasks.length > 0 && subtasks.every(s => s.completed));

    try {
        const res = await fetch(`/api/tasks/${taskId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                remainingDuration: newRemaining,
                completed: isAllComplete,
                subtasks: subtasks
            })
        });

        if (res.ok) {
            closeModal('taskDetailModal');
            if (isAllComplete) {
                showToast(`Entire task "${task.title}" completed! 🎉`, "success");
            } else {
                showToast(`Completed ${slotDuration}m part of "${task.title}". Progress bar updated! 📈`, "success");
            }
            await loadAllData();
        } else {
            showToast("Failed to update task status", "danger");
        }
    } catch (err) {
        showToast("Error updating task status", "danger");
    }
}

function markTaskDoneFromPopup(taskId) {
    toggleTaskComplete(taskId, true);
    const modalEl = document.getElementById('taskDetailModal');
    closeModal(modalEl.id);
}

function toggleRescheduleFormInPopup() {
    const form = document.getElementById('popupRescheduleForm');
    if (form) form.classList.toggle('d-none');
}

async function submitPopupReschedule(taskId) {
    const remMins = parseInt(document.getElementById('popupRemainingMinsInput').value) || 30;
    try {
        const res = await fetch(`/api/tasks/${taskId}/reschedule`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ remainingDuration: remMins })
        });
        const data = await res.json();

        if (data.success) {
            showToast(`Task queued for rescheduling! Placed into next available time gap.`, "success");
            const modalEl = document.getElementById('taskDetailModal');
            closeModal(modalEl.id);
            await loadAllData();
        }
    } catch (err) {
        showToast("Error rescheduling task", "danger");
    }
}

// --- TASK MANAGEMENT VIEW ---
function initTaskFilters() {
    const filterGroup = document.getElementById('taskFilterGroup');
    if (!filterGroup) return;

    filterGroup.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-filter]');
        if (!btn) return;
        const filterVal = btn.getAttribute('data-filter');
        setTaskFilter(filterVal);
    });
}

function setTaskFilter(filterVal) {
    state.taskFilter = filterVal || 'all';
    renderTasksView();
}

function renderTasksView() {
    const container = document.getElementById('tasksCardsContainer');
    if (!container) return;

    // Update active button state
    const filterGroup = document.getElementById('taskFilterGroup');
    if (filterGroup) {
        filterGroup.querySelectorAll('button[data-filter]').forEach(b => {
            const val = b.getAttribute('data-filter');
            if (val === state.taskFilter) {
                b.classList.add('active');
            } else {
                b.classList.remove('active');
            }
        });
    }

    let filtered = state.tasks || [];
    const filter = (state.taskFilter || 'all').toLowerCase();

    if (filter === 'high') {
        filtered = filtered.filter(t => (t.priority || '').toLowerCase() === 'high');
    } else if (filter === 'medium') {
        filtered = filtered.filter(t => (t.priority || '').toLowerCase() === 'medium');
    } else if (filter === 'low') {
        filtered = filtered.filter(t => (t.priority || '').toLowerCase() === 'low');
    } else if (filter === 'recurring') {
        filtered = filtered.filter(t => Boolean(t.isRecurring));
    } else if (filter === 'pending') {
        filtered = filtered.filter(t => !t.completed);
    } else if (filter === 'completed') {
        filtered = filtered.filter(t => Boolean(t.completed));
    }

    if (filtered.length === 0) {
        const filterLabel = filter === 'all' ? '' : ` for "${filter}" filter`;
        container.innerHTML = `
            <div class="col-12 text-center text-muted py-5">
                <i class="fa-solid fa-filter-circle-xmark fs-1 mb-3 text-secondary opacity-50"></i>
                <h5>No tasks found${filterLabel}</h5>
                <p>${filter !== 'all' ? `<button class="btn btn-sm btn-outline-primary rounded-pill mt-2" onclick="setTaskFilter('all')"><i class="fa-solid fa-rotate-left me-1"></i> Show All Tasks</button>` : 'Click "New Task" to create your first task with subtasks and deadlines.'}</p>
            </div>`;
        return;
    }


    container.innerHTML = filtered.map(t => {
        const tId = t.id || t._id;
        const subtasks = t.subtasks || [];
        const estimated = t.estimatedDuration || 60;
        const remaining = (t.remainingDuration !== undefined && t.remainingDuration !== null) ? t.remainingDuration : (t.completed ? 0 : estimated);
        const completedMins = Math.max(0, estimated - remaining);
        const progressPercent = t.completed ? 100 : Math.min(100, Math.round((completedMins / estimated) * 100));

        let autoCleanBadge = '';
        if (t.completed && t.completedAt) {
            const compTime = new Date(t.completedAt).getTime();
            const nowTime = new Date().getTime();
            const elapsedHours = (nowTime - compTime) / (1000 * 3600);
            const remainingHours = Math.max(0, Math.round(72 - elapsedHours));
            autoCleanBadge = `<span class="badge bg-danger-subtle text-danger border border-danger-subtle ms-1" style="font-size: 0.72rem;" title="100% completed tasks are automatically deleted after 72 hours"><i class="fa-solid fa-clock-rotate-left me-1"></i> Auto-cleans in ${remainingHours}h</span>`;
        }

        let recurringBadge = '';
        if (t.isRecurring) {
            const rType = t.recurringType || (t.recurrence && t.recurrence.type) || 'weekly_days';
            let rLabel = 'Recurring';
            if (rType === 'daily') {
                rLabel = 'Daily (Everyday)';
            } else if (rType === 'monthly_date') {
                const md = parseInt(t.recurringMonthDay || (t.recurrence && t.recurrence.monthDay) || 1);
                const suffix = (md >= 11 && md <= 13) ? 'th' : ({1: 'st', 2: 'nd', 3: 'rd'})[md % 10] || 'th';
                rLabel = `Monthly: ${md}${suffix}`;
            } else {
                const rDays = t.recurringDays || (t.recurrence && t.recurrence.daysOfWeek) || [];
                const shortList = (Array.isArray(rDays) ? rDays : [rDays]).map(d => String(d).substring(0, 3));
                rLabel = shortList.length > 0 ? `Every ${shortList.join(', ')}` : 'Weekly';
            }
            recurringBadge = `<span class="badge bg-info-subtle text-info border border-info-subtle rounded-pill font-monospace" title="Repeats based on recurrence pattern"><i class="fa-solid fa-arrows-rotate me-1 text-info"></i> ${rLabel}</span>`;
        }

        return `
            <div class="col-md-6 col-lg-4">
                <div class="card border-0 shadow-sm h-100 task-card priority-${t.priority}">
                    <div class="card-body p-4 d-flex flex-column justify-content-between">
                        <div>
                            <div class="d-flex justify-content-between align-items-start mb-2">
                                <span class="badge bg-secondary badge-category-${(t.category||'').toLowerCase()}">${t.category}</span>
                                <div class="d-flex align-items-center gap-1">
                                    ${autoCleanBadge}
                                    <div class="form-check mb-0">
                                        <input class="form-check-input" type="checkbox" ${t.completed ? 'checked' : ''} onchange="toggleTaskComplete('${tId}', this.checked)">
                                        <label class="form-check-label fw-bold">${t.completed ? 'Done' : 'Mark Done'}</label>
                                    </div>
                                </div>
                            </div>

                            <h5 class="fw-bold mb-2 cursor-pointer ${t.completed ? 'text-decoration-line-through text-muted' : 'text-dark'}" onclick="openTaskDetailModal('${tId}')">${t.title}</h5>
                            <p class="text-muted small mb-3">${t.description || 'No description provided.'}</p>

                            <div class="d-flex flex-wrap gap-2 mb-3">
                                <span class="badge bg-${t.priority === 'high' ? 'danger' : t.priority === 'medium' ? 'warning text-dark' : 'success'} text-capitalize">
                                    ${t.priority} Priority
                                </span>
                                <span class="badge bg-light text-dark border">
                                    <i class="fa-solid fa-clock me-1"></i> ${t.estimatedDuration} mins
                                </span>
                                ${t.isRecurring ? recurringBadge : `
                                <span class="badge bg-light text-dark border">
                                    ${t.deadline ? `<i class="fa-solid fa-calendar me-1 text-primary"></i> Due ${formatDateDisplay(t.deadline)}` : `<i class="fa-solid fa-infinity me-1 text-muted"></i> No Deadline`}
                                </span>`}
                                ${(t.specificTiming && t.specificDate && t.specificStartTime && !t.isRecurring) ? `
                                    <span class="badge bg-primary-subtle text-primary border border-primary-subtle rounded-pill font-monospace" title="Locked to exact date & time">
                                        <i class="fa-solid fa-thumbtack me-1 text-danger"></i> Pinned: ${formatDateDisplay(t.specificDate)} ${t.specificStartTime}
                                    </span>
                                ` : ''}
                                ${(t.specificTiming && t.specificStartTime && t.isRecurring) ? `
                                    <span class="badge bg-primary-subtle text-primary border border-primary-subtle rounded-pill font-monospace" title="Locked to exact time">
                                        <i class="fa-solid fa-thumbtack me-1 text-danger"></i> At: ${t.specificStartTime}
                                    </span>
                                ` : ''}
                            </div>

                            <!-- Dynamic Task Progress Bar -->
                            <div class="mt-3">
                                <div class="d-flex justify-content-between align-items-center mb-1 small fw-semibold text-muted">
                                    <span>Progress (${completedMins}m / ${estimated}m done)</span>
                                    <span class="${progressPercent === 100 ? 'text-success fw-bold' : 'text-primary'}">${progressPercent}%</span>
                                </div>
                                <div class="progress mb-2" style="height: 7px;">
                                    <div class="progress-bar ${progressPercent === 100 ? 'bg-success' : 'bg-primary'}" style="width: ${progressPercent}%"></div>
                                </div>
                                ${subtasks.length > 0 ? `
                                    <div class="vstack gap-1 mt-2">
                                        ${subtasks.map(s => `
                                            <div class="subtask-item d-flex justify-content-between align-items-center py-1">
                                                <div class="form-check d-flex align-items-center gap-2 mb-0">
                                                    <input class="form-check-input subtask-checkbox" type="checkbox" ${s.completed ? 'checked' : ''} onchange="toggleSubtaskComplete('${tId}', '${s.id || s.title}', this.checked)">
                                                    <label class="form-check-label small ${s.completed ? 'text-decoration-line-through text-muted' : 'text-dark fw-medium'}">${s.order}. ${s.title}</label>
                                                </div>
                                                <span class="badge bg-light text-secondary border font-monospace" style="font-size: 0.7rem;">${s.duration}m</span>
                                            </div>
                                        `).join('')}
                                    </div>
                                ` : ''}
                            </div>
                        </div>

                        <div class="d-flex justify-content-between align-items-center mt-4 pt-3 border-top">
                            <button class="btn btn-sm btn-outline-warning rounded-pill" onclick="openRescheduleModal('${tId}', '${t.title}', ${t.remainingDuration || t.estimatedDuration})">
                                <i class="fa-solid fa-rotate-left me-1"></i> Reschedule
                            </button>
                            <div class="d-flex gap-1">
                                <button class="btn btn-sm btn-light text-primary rounded-circle" onclick="openEditTaskModal('${tId}')">
                                    <i class="fa-solid fa-pen-to-square"></i>
                                </button>
                                <button class="btn btn-sm btn-light text-danger rounded-circle" onclick="deleteTask('${tId}')">
                                    <i class="fa-solid fa-trash"></i>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>`;
    }).join('');
}


function getTaskRecurrenceLabel(task) {
    if (!task || !task.isRecurring) return '';
    const rType = task.recurringType || (task.recurrence && task.recurrence.type) || 'weekly_days';
    if (rType === 'daily') return 'Daily (Everyday)';
    if (rType === 'monthly_date') {
        const md = parseInt(task.recurringMonthDay || (task.recurrence && task.recurrence.monthDay) || 1);
        const suffix = (md >= 11 && md <= 13) ? 'th' : ({1: 'st', 2: 'nd', 3: 'rd'})[md % 10] || 'th';
        return `Every month on ${md}${suffix}`;
    }
    const rDays = task.recurringDays || (task.recurrence && task.recurrence.daysOfWeek) || [];
    const shortList = (Array.isArray(rDays) ? rDays : [rDays]).map(d => String(d).substring(0, 3));
    return shortList.length > 0 ? `Every ${shortList.join(', ')}` : 'Weekly Recurring';
}

function toggleTaskRecurring(isRecurring) {
    const fields = document.getElementById('taskRecurringFields');
    const switchEl = document.getElementById('taskRecurringSwitch');
    const specificDateWrapper = document.getElementById('taskSpecificDateFieldWrapper');

    if (switchEl) switchEl.checked = isRecurring;
    if (fields) {
        fields.style.display = isRecurring ? 'flex' : 'none';
    }
    
    if (isRecurring) {
        const recType = document.getElementById('taskRecurrenceType')?.value || 'weekly_days';
        onRecurrenceTypeChange(recType);
        if (specificDateWrapper) {
            specificDateWrapper.style.display = 'none';
        }
    } else {
        if (specificDateWrapper) {
            specificDateWrapper.style.display = 'block';
        }
    }
}

function onRecurrenceTypeChange(type) {
    const daysSection = document.getElementById('recurringDaysOfWeekSection');
    const monthSection = document.getElementById('recurringMonthDaySection');

    if (type === 'weekly_days') {
        if (daysSection) daysSection.style.display = 'block';
        if (monthSection) monthSection.style.display = 'none';
    } else if (type === 'monthly_date') {
        if (daysSection) daysSection.style.display = 'none';
        if (monthSection) monthSection.style.display = 'block';
    } else if (type === 'daily') {
        if (daysSection) daysSection.style.display = 'none';
        if (monthSection) monthSection.style.display = 'none';
    }
}

function setRecurringDaysPreset(preset) {
    const checkboxes = document.querySelectorAll('.recurring-day-chk');
    const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    const weekends = ['Saturday', 'Sunday'];
    const satMon = ['Saturday', 'Monday'];

    checkboxes.forEach(cb => {
        const val = cb.value;
        if (preset === 'all') {
            cb.checked = true;
        } else if (preset === 'weekdays') {
            cb.checked = weekdays.includes(val);
        } else if (preset === 'weekends') {
            cb.checked = weekends.includes(val);
        } else if (preset === 'sat_mon') {
            cb.checked = satMon.includes(val);
        } else {
            cb.checked = false;
        }
    });
}

function toggleNoDeadline(isNoDeadline) {
    const input = document.getElementById('taskDeadlineInput');
    const checkbox = document.getElementById('taskNoDeadlineCheckbox');
    if (!input) return;
    if (checkbox) checkbox.checked = isNoDeadline;
    if (isNoDeadline) {
        input.value = '';
        input.disabled = true;
        input.classList.add('bg-light');
    } else {
        input.disabled = false;
        input.classList.remove('bg-light');
        if (!input.value) {
            const d = new Date();
            d.setDate(d.getDate() + 2);
            input.value = getLocalDateString(d);
        }
    }
}

function toggleSpecificTiming(isSpecific) {
    const fields = document.getElementById('taskSpecificTimingFields');
    const switchEl = document.getElementById('taskSpecificTimingSwitch');
    const dateInput = document.getElementById('taskSpecificDateInput');
    const timeInput = document.getElementById('taskSpecificStartTimeInput');
    const isRecurring = Boolean(document.getElementById('taskRecurringSwitch')?.checked);
    const specificDateWrapper = document.getElementById('taskSpecificDateFieldWrapper');

    if (switchEl) switchEl.checked = isSpecific;
    if (fields) {
        if (isSpecific) {
            fields.style.display = 'flex';
            if (specificDateWrapper) {
                specificDateWrapper.style.display = isRecurring ? 'none' : 'block';
            }
            if (dateInput && !dateInput.value) {
                dateInput.value = state.selectedDate || getLocalDateString(new Date());
            }
            if (timeInput && (!timeInput.value || timeInput.value === '09:00')) {
                timeInput.value = getNextQuarterHourTimeString();
            }
        } else {
            fields.style.display = 'none';
        }
    }
}

// Modal Operations
function openAddTaskModal() {
    document.getElementById('taskIdInput').value = '';
    document.getElementById('taskTitleInput').value = '';
    document.getElementById('taskDescInput').value = '';
    document.getElementById('taskDurationInput').value = '60';
    document.getElementById('taskModalTitle').innerHTML = `<i class="fa-solid fa-plus me-2 text-primary"></i> Create Task`;
    document.getElementById('subtasksContainer').innerHTML = '';
    
    toggleNoDeadline(false);
    const d = new Date();
    d.setDate(d.getDate() + 2);
    document.getElementById('taskDeadlineInput').value = getLocalDateString(d);

    // Reset Recurring Controls
    toggleTaskRecurring(false);
    if (document.getElementById('taskRecurrenceType')) {
        document.getElementById('taskRecurrenceType').value = 'weekly_days';
        onRecurrenceTypeChange('weekly_days');
    }
    setRecurringDaysPreset('none');
    if (document.getElementById('taskRecurringMonthDayInput')) {
        document.getElementById('taskRecurringMonthDayInput').value = '1';
    }

    // Reset Specific Timing
    toggleSpecificTiming(false);
    const specificDateInput = document.getElementById('taskSpecificDateInput');
    if (specificDateInput) specificDateInput.value = state.selectedDate || getLocalDateString(new Date());
    const specificTimeInput = document.getElementById('taskSpecificStartTimeInput');
    if (specificTimeInput) specificTimeInput.value = getNextQuarterHourTimeString();

    closeMobileNavbar();
    openModal('taskModal');
}

function openEditTaskModal(taskId) {
    const task = state.tasks.find(t => t.id === taskId || t._id === taskId);
    if (!task) return;

    document.getElementById('taskIdInput').value = task.id || task._id;
    document.getElementById('taskTitleInput').value = task.title || '';
    document.getElementById('taskDescInput').value = task.description || '';
    document.getElementById('taskCategoryInput').value = task.category || 'Project';
    document.getElementById('taskPriorityInput').value = task.priority || 'medium';
    
    if (!task.deadline) {
        toggleNoDeadline(true);
    } else {
        toggleNoDeadline(false);
        document.getElementById('taskDeadlineInput').value = task.deadline;
    }

    document.getElementById('taskDurationInput').value = task.estimatedDuration || 60;
    document.getElementById('taskAllowSplitInput').checked = task.allowSplit !== false;
    document.getElementById('taskModalTitle').innerHTML = `<i class="fa-solid fa-pen-to-square me-2 text-primary"></i> Edit Task`;

    // Populate Recurring Controls
    const isRecurring = Boolean(task.isRecurring);
    toggleTaskRecurring(isRecurring);
    if (isRecurring) {
        const recType = task.recurringType || (task.recurrence && task.recurrence.type) || 'weekly_days';
        if (document.getElementById('taskRecurrenceType')) {
            document.getElementById('taskRecurrenceType').value = recType;
            onRecurrenceTypeChange(recType);
        }

        const recDays = task.recurringDays || (task.recurrence && task.recurrence.daysOfWeek) || [];
        const recDaysLower = (Array.isArray(recDays) ? recDays : [recDays]).map(x => String(x).toLowerCase().trim());
        document.querySelectorAll('.recurring-day-chk').forEach(cb => {
            const val = cb.value.toLowerCase();
            cb.checked = recDaysLower.includes(val) || recDaysLower.includes(val.substring(0, 3));
        });

        const mDay = task.recurringMonthDay || (task.recurrence && task.recurrence.monthDay) || 1;
        if (document.getElementById('taskRecurringMonthDayInput')) {
            document.getElementById('taskRecurringMonthDayInput').value = mDay;
        }
    } else {
        setRecurringDaysPreset('none');
    }

    const hasSpecificTiming = Boolean(task.specificTiming && (task.specificDate || isRecurring) && task.specificStartTime);
    toggleSpecificTiming(hasSpecificTiming);
    if (hasSpecificTiming) {
        if (document.getElementById('taskSpecificDateInput')) {
            document.getElementById('taskSpecificDateInput').value = task.specificDate || '';
        }
        if (document.getElementById('taskSpecificStartTimeInput')) {
            document.getElementById('taskSpecificStartTimeInput').value = task.specificStartTime || getNextQuarterHourTimeString();
        }
    }

    const container = document.getElementById('subtasksContainer');
    container.innerHTML = '';
    const subtasks = task.subtasks || [];
    subtasks.forEach(s => addSubtaskRow(s.title, s.duration));

    openModal('taskModal');
}

function addSubtaskRow(title = '', duration = 30) {
    const container = document.getElementById('subtasksContainer');
    const order = container.children.length + 1;
    const row = document.createElement('div');
    row.className = 'row g-2 align-items-center subtask-row';
    row.innerHTML = `
        <div class="col-1 text-center font-monospace fw-bold">${order}.</div>
        <div class="col-6">
            <input type="text" class="form-control form-control-sm subtask-title" placeholder="Subtask Title" value="${title}" required>
        </div>
        <div class="col-3">
            <input type="number" class="form-control form-control-sm subtask-duration" placeholder="Mins" value="${duration}" min="15" step="15" required>
        </div>
        <div class="col-2 text-end">
            <button type="button" class="btn btn-sm btn-outline-danger" onclick="this.closest('.subtask-row').remove()"><i class="fa-solid fa-xmark"></i></button>
        </div>`;
    container.appendChild(row);
}

async function saveTask() {
    const taskId = document.getElementById('taskIdInput').value;
    const title = document.getElementById('taskTitleInput').value.trim();
    const noDeadline = document.getElementById('taskNoDeadlineCheckbox')?.checked;
    const deadline = noDeadline ? null : (document.getElementById('taskDeadlineInput').value || null);
    const duration = parseInt(document.getElementById('taskDurationInput').value) || 60;
    const category = document.getElementById('taskCategoryInput').value;
    const priority = document.getElementById('taskPriorityInput').value;
    const description = document.getElementById('taskDescInput').value.trim();
    const allowSplit = document.getElementById('taskAllowSplitInput').checked;

    // Recurring properties
    const isRecurring = Boolean(document.getElementById('taskRecurringSwitch')?.checked);
    const recurringType = document.getElementById('taskRecurrenceType')?.value || 'weekly_days';
    
    let recurringDays = [];
    let recurringMonthDay = null;

    if (isRecurring) {
        if (recurringType === 'weekly_days') {
            const checkedDays = Array.from(document.querySelectorAll('.recurring-day-chk:checked')).map(cb => cb.value);
            if (checkedDays.length === 0) {
                showToast("Please select at least one day of the week for recurring task", "warning");
                return;
            }
            recurringDays = checkedDays;
        } else if (recurringType === 'monthly_date') {
            const mVal = parseInt(document.getElementById('taskRecurringMonthDayInput')?.value);
            if (isNaN(mVal) || mVal < 1 || mVal > 31) {
                showToast("Please enter a valid day of the month (1 - 31)", "warning");
                return;
            }
            recurringMonthDay = mVal;
        }
    }

    const specificTiming = Boolean(document.getElementById('taskSpecificTimingSwitch')?.checked);
    const specificDate = (specificTiming && !isRecurring) ? (document.getElementById('taskSpecificDateInput')?.value || null) : null;
    const specificStartTime = specificTiming ? (document.getElementById('taskSpecificStartTimeInput')?.value || null) : null;

    if (!title) {
        showToast("Please enter Task Title", "warning");
        return;
    }
    if (!isRecurring && !noDeadline && !deadline) {
        showToast("Please enter a Deadline date or select 'No Deadline'", "warning");
        return;
    }
    if (specificTiming) {
        if (!isRecurring && !specificDate) {
            showToast("Please specify a Date for specific timing, or turn off the switch", "warning");
            return;
        }
        if (!specificStartTime) {
            showToast("Please specify Start Time for specific timing, or turn off the switch", "warning");
            return;
        }
    }

    const subtaskRows = document.querySelectorAll('.subtask-row');
    const subtasks = [];
    subtaskRows.forEach((row, idx) => {
        const sTitle = row.querySelector('.subtask-title').value.trim();
        const sDur = parseInt(row.querySelector('.subtask-duration').value) || 30;
        if (sTitle) {
            subtasks.push({
                id: `sub_${idx+1}_${Date.now()}`,
                title: sTitle,
                duration: sDur,
                order: idx + 1,
                completed: false
            });
        }
    });

    const subtaskSum = subtasks.reduce((sum, s) => sum + s.duration, 0);
    const finalDuration = subtasks.length > 0 ? subtaskSum : duration;

    const sysTime = getClientSystemDateTime();
    const payload = {
        title,
        deadline,
        estimatedDuration: finalDuration,
        remainingDuration: finalDuration,
        category,
        priority,
        description,
        allowSplit,
        specificTiming,
        specificDate,
        specificStartTime,
        isRecurring,
        recurringType,
        recurringDays,
        recurringMonthDay,
        recurrence: {
            type: recurringType,
            daysOfWeek: recurringDays,
            monthDay: recurringMonthDay
        },
        subtasks,
        clientNow: sysTime.iso
    };

    try {
        const url = taskId ? `/api/tasks/${taskId}` : '/api/tasks';
        const method = taskId ? 'PUT' : 'POST';

        const res = await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!res.ok) {
            const errData = await res.json();
            throw new Error(errData.error || "Failed to save task");
        }

        showToast(taskId ? "Task updated successfully!" : "Task created successfully!", "success");
        
        const modalEl = document.getElementById('taskModal');
        closeModal(modalEl.id);
        
        await loadAllData();
        await triggerTimetableGeneration();
    } catch (err) {
        showToast(err.message || "Server connection error", "danger");
    }
}


async function toggleTaskComplete(taskId, completed) {
    try {
        const res = await fetch(`/api/tasks/${taskId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ completed })
        });
        if (res.ok) {
            showToast(completed ? "Task marked complete! 🎉" : "Task marked pending", "info");
            await loadAllData();
        }
    } catch (err) {
        showToast("Failed to update status", "danger");
    }
}

async function toggleSubtaskComplete(taskId, subtaskId, completed) {
    try {
        const task = state.tasks.find(t => t.id === taskId || t._id === taskId);
        if (!task) return;

        const subtasks = (task.subtasks || []).map(s => {
            if ((s.id && s.id === subtaskId) || s.title === subtaskId) {
                return { ...s, completed };
            }
            return s;
        });

        const allCompleted = subtasks.length > 0 && subtasks.every(s => s.completed);

        const res = await fetch(`/api/tasks/${taskId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ subtasks, completed: allCompleted })
        });

        if (res.ok) {
            showToast(completed ? "Subtask marked complete! 🎉" : "Subtask marked pending", "info");
            await loadAllData();
        }
    } catch (err) {
        showToast("Failed to update subtask status", "danger");
    }
}


async function deleteTask(taskId) {
    if (!confirm("Are you sure you want to delete this task?")) return;
    try {
        const res = await fetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
        if (res.ok) {
            showToast("Task deleted", "info");
            await loadAllData();
        }
    } catch (err) {
        showToast("Failed to delete task", "danger");
    }
}

// --- FIXED EVENTS MANAGEMENT ---
function renderFixedEventsTable() {
    const tbody = document.getElementById('fixedEventsTableBody');
    if (!tbody) return;

    if (state.fixedEvents.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">No fixed events configured.</td></tr>`;
        return;
    }

    tbody.innerHTML = state.fixedEvents.map(e => {
        const eId = e.id || e._id;
        const applies = e.appliesTo || e.recurringDays || [];
        const appliesLower = applies.map(x => String(x).toLowerCase().replace(' ', '_'));

        let appliesBadge = '';
        if ((appliesLower.includes('working_day') || appliesLower.includes('working')) && appliesLower.includes('holiday')) {
            appliesBadge = `<span class="badge bg-primary text-white rounded-pill px-2 py-1"><i class="fa-solid fa-repeat me-1"></i> Both (Everyday)</span>`;
        } else if (appliesLower.includes('working_day') || appliesLower.includes('working')) {
            appliesBadge = `<span class="badge bg-primary-subtle text-primary border border-primary-subtle rounded-pill px-2 py-1"><i class="fa-solid fa-briefcase me-1"></i> Working Days</span>`;
        } else if (appliesLower.includes('holiday')) {
            appliesBadge = `<span class="badge bg-warning-subtle text-dark border border-warning-subtle rounded-pill px-2 py-1"><i class="fa-solid fa-umbrella-beach me-1"></i> Holidays &amp; Weekends</span>`;
        } else if (e.date) {
            appliesBadge = `<span class="badge bg-light text-dark border rounded-pill px-2 py-1"><i class="fa-solid fa-calendar-day me-1"></i> ${formatDateDisplay(e.date)}</span>`;
        } else {
            appliesBadge = `<span class="badge bg-secondary-subtle text-secondary rounded-pill px-2 py-1">${applies.join(', ') || 'Everyday'}</span>`;
        }

        return `
            <tr>
                <td class="fw-bold">${e.title}</td>
                <td><span class="badge bg-dark font-monospace">${e.startTime} - ${e.endTime}</span></td>
                <td>${appliesBadge}</td>
                <td><span class="badge bg-secondary badge-category-${(e.category||'').toLowerCase()}">${e.category || 'General'}</span></td>
                <td class="text-end">
                    <div class="d-inline-flex gap-1">
                        <button class="btn btn-sm btn-light text-primary rounded-circle" onclick="openEditEventModal('${eId}')" title="Edit fixed event">
                            <i class="fa-solid fa-pen-to-square"></i>
                        </button>
                        <button class="btn btn-sm btn-light text-danger rounded-circle" onclick="deleteFixedEvent('${eId}')" title="Delete fixed event">
                            <i class="fa-solid fa-trash"></i>
                        </button>
                    </div>
                </td>
            </tr>`;
    }).join('');
}

function setEventPresetApplies(preset) {
    const workCheck = document.getElementById('eventAppliesWorking');
    const holCheck = document.getElementById('eventAppliesHoliday');
    if (!workCheck || !holCheck) return;

    if (preset === 'working') {
        workCheck.checked = true;
        holCheck.checked = false;
    } else if (preset === 'holiday') {
        workCheck.checked = false;
        holCheck.checked = true;
    } else if (preset === 'both') {
        workCheck.checked = true;
        holCheck.checked = true;
    }
}

function openAddEventModal() {
    const idInput = document.getElementById('eventIdInput');
    if (idInput) idInput.value = '';
    document.getElementById('eventTitleInput').value = '';
    document.getElementById('eventStartTimeInput').value = '09:00';
    document.getElementById('eventEndTimeInput').value = '14:00';
    document.getElementById('eventCategoryInput').value = 'Education';
    setEventPresetApplies('working');
    const titleEl = document.getElementById('eventModalTitle');
    if (titleEl) {
        titleEl.innerHTML = `<i class="fa-solid fa-plus me-2 text-primary"></i> Add Fixed Event`;
    }
    openModal('eventModal');
}

function openEditEventModal(eventId) {
    const event = state.fixedEvents.find(e => e.id === eventId || e._id === eventId);
    if (!event) {
        showToast("Fixed event not found", "warning");
        return;
    }

    const idInput = document.getElementById('eventIdInput');
    if (idInput) idInput.value = event.id || event._id;
    document.getElementById('eventTitleInput').value = event.title || '';
    document.getElementById('eventStartTimeInput').value = event.startTime || '09:00';
    document.getElementById('eventEndTimeInput').value = event.endTime || '14:00';
    document.getElementById('eventCategoryInput').value = event.category || 'Education';

    const applies = event.appliesTo || event.recurringDays || [];
    const appliesLower = (Array.isArray(applies) ? applies : [applies]).map(x => String(x).toLowerCase().replace(' ', '_'));

    const workCheck = document.getElementById('eventAppliesWorking');
    const holCheck = document.getElementById('eventAppliesHoliday');
    if (workCheck) {
        workCheck.checked = appliesLower.includes('working_day') || appliesLower.includes('working') || appliesLower.includes('both') || appliesLower.includes('everyday');
    }
    if (holCheck) {
        holCheck.checked = appliesLower.includes('holiday') || appliesLower.includes('both') || appliesLower.includes('everyday');
    }

    if (workCheck && holCheck && !workCheck.checked && !holCheck.checked) {
        workCheck.checked = true;
    }

    const titleEl = document.getElementById('eventModalTitle');
    if (titleEl) {
        titleEl.innerHTML = `<i class="fa-solid fa-pen-to-square me-2 text-primary"></i> Edit Fixed Event`;
    }

    openModal('eventModal');
}

async function saveFixedEvent() {
    const eventId = document.getElementById('eventIdInput')?.value;
    const title = document.getElementById('eventTitleInput').value.trim();
    const startTime = document.getElementById('eventStartTimeInput').value;
    const endTime = document.getElementById('eventEndTimeInput').value;
    const category = document.getElementById('eventCategoryInput').value;

    const appliesTo = [];
    document.querySelectorAll('.event-applies-check:checked').forEach(c => appliesTo.push(c.value));

    if (!title || !startTime || !endTime) {
        showToast("Please complete event title and time window", "warning");
        return;
    }

    if (startTime >= endTime) {
        showToast("End time must be later than start time", "warning");
        return;
    }

    if (appliesTo.length === 0) {
        showToast("Please select whether this event applies to Working Days, Holidays, or Both", "warning");
        return;
    }

    const payload = {
        title,
        startTime,
        endTime,
        category,
        appliesTo,
        recurringDays: appliesTo
    };

    try {
        const url = eventId ? `/api/fixed-events/${eventId}` : '/api/fixed-events';
        const method = eventId ? 'PUT' : 'POST';

        const res = await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!res.ok) {
            const errData = await res.json();
            throw new Error(errData.error || "Failed to save event");
        }

        showToast(eventId ? "Fixed event updated successfully!" : "Fixed event added successfully!", "success");
        closeModal('eventModal');
        await loadAllData();
        renderFixedEventsTable();
        await triggerTimetableGeneration();
    } catch (err) {
        showToast(err.message || "Error saving event", "danger");
    }
}

async function deleteFixedEvent(id) {
    if (!confirm("Delete fixed event?")) return;
    try {
        const res = await fetch(`/api/fixed-events/${id}`, { method: 'DELETE' });
        if (res.ok) {
            showToast("Event removed", "info");
            await loadAllData();
            renderFixedEventsTable();
            await triggerTimetableGeneration();
        }
    } catch (e) {
        showToast("Error deleting fixed event", "danger");
    }
}

// --- AVAILABILITY MANAGEMENT (Today, Working Day, Holiday) ---
function formatSlotsDuration(slots) {
    let totalMins = 0;
    (slots || []).forEach(s => {
        if (s.start && s.end) {
            const [sh, sm] = s.start.split(':').map(Number);
            const [eh, em] = s.end.split(':').map(Number);
            const dur = (eh * 60 + em) - (sh * 60 + sm);
            if (dur > 0) totalMins += dur;
        }
    });
    const h = Math.floor(totalMins / 60);
    const m = totalMins % 60;
    if (h === 0 && m === 0) return '0 hrs (Off)';
    return m > 0 ? `${h}h ${m}m` : `${h} hrs`;
}

function updateProfileSlotSummary(safeId) {
    const container = document.getElementById(`availSlots_${safeId}`);
    const summaryEl = document.getElementById(`summary_${safeId}`);
    if (!container || !summaryEl) return;
    const slots = [];
    container.querySelectorAll('.avail-slot-row').forEach(r => {
        const st = r.querySelector('.slot-start')?.value;
        const et = r.querySelector('.slot-end')?.value;
        if (st && et) slots.push({ start: st, end: et });
    });
    const iconColor = safeId === 'Working_Day' ? 'text-primary' : 'text-warning';
    summaryEl.innerHTML = `<i class="fa-solid fa-clock ${iconColor} me-1"></i> Total: <strong class="text-dark">${formatSlotsDuration(slots)}</strong>`;
}

function extractAndValidateSlots(containerId, profileName) {
    const container = document.getElementById(containerId);
    if (!container) return { valid: false, error: `Container for ${profileName} not found`, slots: [] };

    const rows = container.querySelectorAll('.avail-slot-row');
    const slots = [];

    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const startInput = row.querySelector('.slot-start');
        const endInput = row.querySelector('.slot-end');
        if (!startInput || !endInput) continue;

        const st = startInput.value.trim();
        const et = endInput.value.trim();

        // Clear previous error styles
        startInput.classList.remove('is-invalid', 'border-danger');
        endInput.classList.remove('is-invalid', 'border-danger');

        if (!st || !et) {
            if (!st) startInput.classList.add('is-invalid', 'border-danger');
            if (!et) endInput.classList.add('is-invalid', 'border-danger');
            return {
                valid: false,
                error: `Please complete both start and end time for slot #${i + 1} in ${profileName}`,
                slots: []
            };
        }

        if (et <= st) {
            endInput.classList.add('is-invalid', 'border-danger');
            return {
                valid: false,
                error: `Invalid time in ${profileName} (Slot #${i + 1}): End time (${et}) must be later than start time (${st})`,
                slots: []
            };
        }

        slots.push({ start: st, end: et });
    }

    slots.sort((a, b) => a.start.localeCompare(b.start));
    return { valid: true, error: null, slots };
}

function renderAvailabilitySettings() {
    const container = document.getElementById('availabilityDaysContainer');
    if (!container) return;

    const availMap = {};
    (state.availability || []).forEach(a => availMap[a.day] = a.slots || []);

    const defaultWorkingSlots = [
        { start: "06:00", end: "08:00" },
        { start: "16:00", end: "18:00" },
        { start: "20:00", end: "22:00" }
    ];
    const defaultHolidaySlots = [
        { start: "09:00", end: "13:00" },
        { start: "15:00", end: "18:00" }
    ];

    const workingSlots = availMap["Working Day"] !== undefined ? availMap["Working Day"] : (availMap["Additional Working Day"] !== undefined ? availMap["Additional Working Day"] : defaultWorkingSlots);
    const holidaySlots = availMap["Holiday"] !== undefined ? availMap["Holiday"] : (availMap["Additional Holiday"] !== undefined ? availMap["Additional Holiday"] : defaultHolidaySlots);

    // ── 1. TODAY'S AVAILABILITY CARD (Today Only) ───────────────────
    const now = new Date();
    const todayStr = getLocalDateString(now);
    const dayFull = now.toLocaleDateString('en-US', { weekday: 'long' });
    const todayInfo = state.todayAvailability || { date: todayStr, dayName: dayFull, isOverridden: false, slots: [] };
    const isTodayOverridden = Boolean(todayInfo.isOverridden);

    const weeklyOff = new Set((state.settings && state.settings.weeklyOffDays) || ['Saturday', 'Sunday']);
    const isTodayWeekend = weeklyOff.has(dayFull);
    const todayHolidayEntry = (state.holidays || []).find(h => h.date === todayStr);
    const isTodayMarkedHoliday = todayHolidayEntry && (todayHolidayEntry.type === 'holiday' || todayHolidayEntry.timingMode === 'additional_holiday' || todayHolidayEntry.timingMode === 'full_off' || (!todayHolidayEntry.isWorkingOverride && todayHolidayEntry.timingMode !== 'additional_working'));
    const isTodayWorking = !isTodayMarkedHoliday && (!isTodayWeekend || (todayHolidayEntry && (todayHolidayEntry.type === 'working' || todayHolidayEntry.isWorkingOverride)));

    let todaySlots = [];
    if (isTodayOverridden && todayInfo.slots && todayInfo.slots.length > 0) {
        todaySlots = todayInfo.slots;
    } else if (todayHolidayEntry && todayHolidayEntry.timingMode === 'full_off') {
        todaySlots = [];
    } else if (isTodayWorking) {
        todaySlots = workingSlots;
    } else {
        todaySlots = holidaySlots;
    }

    const todayCardHtml = `
        <div class="col-12 mb-2">
            <div class="card border-0 shadow-sm border-start border-4 border-primary" style="background: linear-gradient(135deg, #f8faff 0%, #ffffff 100%);">
                <div class="card-header bg-white border-0 py-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <div>
                        <div class="d-flex align-items-center gap-2">
                            <span class="badge bg-primary text-white rounded-pill px-3 py-1 fw-bold fs-7">TODAY ONLY</span>
                            <h5 class="fw-extrabold mb-0 text-dark">Today (${dayFull}, ${formatDateDisplay(todayStr)})</h5>
                            <span class="badge ${isTodayWorking ? 'bg-primary-subtle text-primary border border-primary-subtle' : 'bg-warning-subtle text-dark border border-warning-subtle'} rounded-pill px-2 py-1">
                                ${isTodayWorking ? '💼 Operating as Working Day' : '🏖️ Operating as Holiday'}
                            </span>
                        </div>
                        <small class="text-muted d-block mt-1">
                            <i class="fa-solid fa-circle-info text-primary me-1"></i>
                            Timings in this card apply <strong>strictly to TODAY (${formatDateDisplay(todayStr)})</strong>. From tomorrow onwards, scheduling automatically follows your standard Working Day and Holiday hours below.
                        </small>
                    </div>
                    <div class="d-flex align-items-center gap-2">
                        ${isTodayOverridden 
                            ? `<span class="badge bg-warning text-dark border border-warning-subtle rounded-pill px-3 py-2 fw-bold"><i class="fa-solid fa-bolt me-1"></i> Today Custom Schedule Active</span>` 
                            : `<span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill px-3 py-2 fw-semibold"><i class="fa-solid fa-calendar-check me-1"></i> Standard Schedule Active</span>`}
                        <button class="btn btn-sm btn-outline-primary rounded-pill fw-bold" onclick="addTodayAvailabilitySlotRow()">
                            <i class="fa-solid fa-plus me-1"></i> Add Slot
                        </button>
                    </div>
                </div>
                <div class="card-body p-3">
                    <div id="availSlots_Today" class="row g-2">
                        ${todaySlots.length === 0 ? `
                            <div class="col-12 text-center text-muted small py-3 no-slots-placeholder">
                                <i class="fa-solid fa-bed me-1 text-secondary"></i> No slots configured for today (Full Day Off). Click <strong>+ Add Slot</strong> to open study/work hours.
                            </div>
                        ` : todaySlots.map(s => `
                            <div class="col-md-6 col-lg-4 avail-slot-row">
                                <div class="d-flex align-items-center gap-2 p-2 bg-white border rounded-3 shadow-2xs">
                                    <input type="time" class="form-control form-control-sm slot-start fw-bold" value="${s.start}">
                                    <span class="small text-muted fw-semibold">to</span>
                                    <input type="time" class="form-control form-control-sm slot-end fw-bold" value="${s.end}">
                                    <button class="btn btn-sm btn-outline-danger rounded-circle" onclick="this.closest('.avail-slot-row').remove()" title="Remove slot"><i class="fa-solid fa-xmark"></i></button>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>
                <div class="card-footer bg-white border-0 py-2 px-3 d-flex flex-wrap justify-content-between align-items-center gap-2 border-top">
                    <span class="small text-muted">
                        ${isTodayOverridden ? '<strong class="text-warning"><i class="fa-solid fa-triangle-exclamation me-1"></i> Custom timings active for today only.</strong>' : '<span class="text-success"><i class="fa-solid fa-check me-1"></i> Standard default schedule in effect for today.</span>'}
                    </span>
                    <div class="d-flex align-items-center gap-2">
                        ${isTodayOverridden ? `
                            <button class="btn btn-sm btn-outline-secondary rounded-pill fw-bold" onclick="resetTodayAvailability()">
                                <i class="fa-solid fa-rotate-left me-1"></i> Reset to Standard Profile
                            </button>
                        ` : ''}
                        <button class="btn btn-sm btn-primary rounded-pill fw-bold px-3 shadow-sm" onclick="saveTodayAvailability()">
                            <i class="fa-solid fa-floppy-disk me-1"></i> Save Today's Hours (Today Only)
                        </button>
                    </div>
                </div>
            </div>
        </div>
    `;

    // ── 2. WORKING DAY & HOLIDAY CARDS ──────────────────────────────
    const workingDurationStr = formatSlotsDuration(workingSlots);
    const workingDayCardHtml = `
        <div class="col-md-6">
            <div class="card border-0 shadow-sm h-100 border-start border-4 border-primary d-flex flex-column">
                <div class="card-header bg-white border-0 py-3 d-flex justify-content-between align-items-center">
                    <div>
                        <div class="d-flex align-items-center gap-2">
                            <span class="badge bg-primary text-white rounded-pill px-2 py-1 fw-bold fs-7">PROFILE 1</span>
                            <h5 class="fw-bold mb-0 text-dark">💼 Working Day Hours</h5>
                        </div>
                        <small class="text-muted d-block mt-1">Available study/work time slots on all regular working days.</small>
                    </div>
                    <button class="btn btn-sm btn-outline-primary rounded-pill fw-semibold" onclick="addAvailabilitySlotRow('Working Day')" title="Add time slot">
                        <i class="fa-solid fa-plus me-1"></i> Add Slot
                    </button>
                </div>
                <div class="card-body p-3 flex-grow-1" id="availSlots_Working_Day">
                    ${workingSlots.length === 0 ? `
                        <div class="text-center text-muted small py-3 no-slots-placeholder">
                            <i class="fa-solid fa-bed me-1 text-secondary"></i> No slots configured (Full Day Off). Click <strong>+ Add Slot</strong> to add hours.
                        </div>
                    ` : workingSlots.map(s => `
                        <div class="d-flex align-items-center gap-2 mb-2 avail-slot-row">
                            <input type="time" class="form-control form-control-sm slot-start fw-bold" value="${s.start}" onchange="updateProfileSlotSummary('Working_Day')">
                            <span class="small text-muted fw-semibold">to</span>
                            <input type="time" class="form-control form-control-sm slot-end fw-bold" value="${s.end}" onchange="updateProfileSlotSummary('Working_Day')">
                            <button class="btn btn-sm btn-outline-danger" onclick="this.closest('.avail-slot-row').remove(); updateProfileSlotSummary('Working_Day');" title="Remove slot"><i class="fa-solid fa-xmark"></i></button>
                        </div>
                    `).join('')}
                </div>
                <div class="card-footer bg-white border-0 py-2 px-3 d-flex flex-wrap justify-content-between align-items-center gap-2 border-top">
                    <span class="small text-muted" id="summary_Working_Day">
                        <i class="fa-solid fa-clock text-primary me-1"></i> Total: <strong class="text-dark">${workingDurationStr}</strong>
                    </span>
                    <button class="btn btn-sm btn-primary rounded-pill fw-bold px-3 shadow-sm" onclick="saveProfileAvailability('Working Day')">
                        <i class="fa-solid fa-floppy-disk me-1"></i> Save Working Day Hours
                    </button>
                </div>
            </div>
        </div>
    `;

    const holidayDurationStr = formatSlotsDuration(holidaySlots);
    const holidayCardHtml = `
        <div class="col-md-6">
            <div class="card border-0 shadow-sm h-100 border-start border-4 border-warning d-flex flex-column">
                <div class="card-header bg-white border-0 py-3 d-flex justify-content-between align-items-center">
                    <div>
                        <div class="d-flex align-items-center gap-2">
                            <span class="badge bg-warning text-dark border border-warning-subtle rounded-pill px-2 py-1 fw-bold fs-7">PROFILE 2</span>
                            <h5 class="fw-bold mb-0 text-dark">🏖️ Holiday Hours</h5>
                        </div>
                        <small class="text-muted d-block mt-1">Available study/work time slots on all holidays &amp; weekends.</small>
                    </div>
                    <button class="btn btn-sm btn-outline-warning text-dark rounded-pill fw-semibold" onclick="addAvailabilitySlotRow('Holiday')" title="Add time slot">
                        <i class="fa-solid fa-plus me-1"></i> Add Slot
                    </button>
                </div>
                <div class="card-body p-3 flex-grow-1" id="availSlots_Holiday">
                    ${holidaySlots.length === 0 ? `
                        <div class="text-center text-muted small py-3 no-slots-placeholder">
                            <i class="fa-solid fa-bed me-1 text-secondary"></i> No slots configured (Full Day Off). Click <strong>+ Add Slot</strong> to add hours.
                        </div>
                    ` : holidaySlots.map(s => `
                        <div class="d-flex align-items-center gap-2 mb-2 avail-slot-row">
                            <input type="time" class="form-control form-control-sm slot-start fw-bold" value="${s.start}" onchange="updateProfileSlotSummary('Holiday')">
                            <span class="small text-muted fw-semibold">to</span>
                            <input type="time" class="form-control form-control-sm slot-end fw-bold" value="${s.end}" onchange="updateProfileSlotSummary('Holiday')">
                            <button class="btn btn-sm btn-outline-danger" onclick="this.closest('.avail-slot-row').remove(); updateProfileSlotSummary('Holiday');" title="Remove slot"><i class="fa-solid fa-xmark"></i></button>
                        </div>
                    `).join('')}
                </div>
                <div class="card-footer bg-white border-0 py-2 px-3 d-flex flex-wrap justify-content-between align-items-center gap-2 border-top">
                    <span class="small text-muted" id="summary_Holiday">
                        <i class="fa-solid fa-clock text-warning me-1"></i> Total: <strong class="text-dark">${holidayDurationStr}</strong>
                    </span>
                    <button class="btn btn-sm btn-warning text-dark rounded-pill fw-bold px-3 shadow-sm" onclick="saveProfileAvailability('Holiday')">
                        <i class="fa-solid fa-floppy-disk me-1"></i> Save Holiday Hours
                    </button>
                </div>
            </div>
        </div>
    `;

    container.innerHTML = `
        ${todayCardHtml}
        <div class="col-12 mb-1 mt-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
            <div>
                <h5 class="fw-bold text-dark mb-1"><i class="fa-solid fa-calendar-check me-2 text-primary"></i> General Day Schedules</h5>
                <p class="text-muted small mb-0">Whenever a day is marked as <strong>Working</strong>, it follows <em>Working Day</em> hours. Whenever marked as a <strong>Holiday</strong>, it follows <em>Holiday</em> hours.</p>
            </div>
            <button class="btn btn-sm btn-success rounded-pill fw-bold px-3 shadow-sm" onclick="saveAvailabilitySettings()">
                <i class="fa-solid fa-floppy-disk me-1"></i> Save All General Schedules
            </button>
        </div>
        ${workingDayCardHtml}
        ${holidayCardHtml}
    `;
}

function addTodayAvailabilitySlotRow() {
    const container = document.getElementById('availSlots_Today');
    if (!container) return;
    const placeholder = container.querySelector('.no-slots-placeholder');
    if (placeholder) placeholder.remove();

    const div = document.createElement('div');
    div.className = 'col-md-6 col-lg-4 avail-slot-row';
    div.innerHTML = `
        <div class="d-flex align-items-center gap-2 p-2 bg-white border rounded-3 shadow-2xs">
            <input type="time" class="form-control form-control-sm slot-start fw-bold" value="18:00">
            <span class="small text-muted fw-semibold">to</span>
            <input type="time" class="form-control form-control-sm slot-end fw-bold" value="20:00">
            <button class="btn btn-sm btn-outline-danger rounded-circle" onclick="this.closest('.avail-slot-row').remove()" title="Remove slot"><i class="fa-solid fa-xmark"></i></button>
        </div>`;
    container.appendChild(div);
}

async function saveTodayAvailability() {
    const container = document.getElementById('availSlots_Today');
    if (!container) return;

    const rows = container.querySelectorAll('.avail-slot-row');
    const slots = [];

    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const startInput = row.querySelector('.slot-start');
        const endInput = row.querySelector('.slot-end');
        if (!startInput || !endInput) continue;

        const st = startInput.value.trim();
        const et = endInput.value.trim();

        startInput.classList.remove('is-invalid', 'border-danger');
        endInput.classList.remove('is-invalid', 'border-danger');

        if (!st || !et) {
            if (!st) startInput.classList.add('is-invalid', 'border-danger');
            if (!et) endInput.classList.add('is-invalid', 'border-danger');
            showToast(`Please complete both start and end time for slot #${i + 1} in Today's Hours`, "warning");
            return;
        }

        if (et <= st) {
            endInput.classList.add('is-invalid', 'border-danger');
            showToast(`Invalid time in Today's Hours (Slot #${i + 1}): End time (${et}) must be later than start time (${st})`, "warning");
            return;
        }

        slots.push({ start: st, end: et });
    }

    slots.sort((a, b) => a.start.localeCompare(b.start));
    const todayStr = getLocalDateString(new Date());

    try {
        const res = await fetch('/api/availability/today', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ date: todayStr, slots })
        });
        if (res.ok) {
            const durStr = formatSlotsDuration(slots);
            showToast(`Today's hours saved (${slots.length} slots, ${durStr})! Tomorrow and onwards will follow standard schedule. 🎉`, "success");
            await loadAllData();
            renderAvailabilitySettings();
            await triggerTimetableGeneration();
        } else {
            showToast("Failed to save today's hours", "danger");
        }
    } catch (err) {
        showToast("Error connecting to server", "danger");
    }
}

async function resetTodayAvailability() {
    const todayStr = getLocalDateString(new Date());
    try {
        const res = await fetch(`/api/availability/today?date=${todayStr}`, {
            method: 'DELETE'
        });
        if (res.ok) {
            showToast("Today's hours reset to standard default schedule! 🔄", "info");
            await loadAllData();
            renderAvailabilitySettings();
            await triggerTimetableGeneration();
        } else {
            showToast("Failed to reset today's hours", "danger");
        }
    } catch (err) {
        showToast("Error connecting to server", "danger");
    }
}

function addAvailabilitySlotRow(profile) {
    const safeId = profile.replace(/\s+/g, '_');
    const container = document.getElementById(`availSlots_${safeId}`);
    if (!container) return;

    const placeholder = container.querySelector('.no-slots-placeholder');
    if (placeholder) placeholder.remove();

    const div = document.createElement('div');
    div.className = 'd-flex align-items-center gap-2 mb-2 avail-slot-row';
    div.innerHTML = `
        <input type="time" class="form-control form-control-sm slot-start fw-bold" value="18:00" onchange="updateProfileSlotSummary('${safeId}')">
        <span class="small text-muted fw-semibold">to</span>
        <input type="time" class="form-control form-control-sm slot-end fw-bold" value="20:00" onchange="updateProfileSlotSummary('${safeId}')">
        <button class="btn btn-sm btn-outline-danger" onclick="this.closest('.avail-slot-row').remove(); updateProfileSlotSummary('${safeId}');" title="Remove slot"><i class="fa-solid fa-xmark"></i></button>`;
    container.appendChild(div);
    updateProfileSlotSummary(safeId);
}

async function saveProfileAvailability(profileName) {
    const safeId = profileName.replace(/\s+/g, '_');
    const result = extractAndValidateSlots(`availSlots_${safeId}`, profileName);
    if (!result.valid) {
        showToast(result.error, "warning");
        return;
    }

    const payload = [{ day: profileName, slots: result.slots }];
    const totalDurationStr = formatSlotsDuration(result.slots);

    try {
        const res = await fetch('/api/availability', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!res.ok) {
            const errData = await res.json();
            throw new Error(errData.error || "Failed to save availability");
        }

        showToast(`✅ ${profileName} hours saved successfully (${result.slots.length} slots, ${totalDurationStr})! Timetable updated.`, "success");
        await loadAllData();
        renderAvailabilitySettings();
        await triggerTimetableGeneration();
    } catch (err) {
        showToast(err.message || "Error saving availability profile", "danger");
    }
}

async function saveAvailabilitySettings() {
    const workingResult = extractAndValidateSlots('availSlots_Working_Day', 'Working Day Hours');
    if (!workingResult.valid) {
        showToast(workingResult.error, "warning");
        return;
    }

    const holidayResult = extractAndValidateSlots('availSlots_Holiday', 'Holiday Hours');
    if (!holidayResult.valid) {
        showToast(holidayResult.error, "warning");
        return;
    }

    const payload = [
        { day: 'Working Day', slots: workingResult.slots },
        { day: 'Holiday', slots: holidayResult.slots }
    ];

    try {
        const res = await fetch('/api/availability', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!res.ok) {
            const errData = await res.json();
            throw new Error(errData.error || "Failed to save availability");
        }

        showToast("✅ Working Day & Holiday availability profiles saved successfully! Timetable updated.", "success");
        await loadAllData();
        renderAvailabilitySettings();
        await triggerTimetableGeneration();
    } catch (err) {
        showToast(err.message || "Error saving availability", "danger");
    }
}


// Global Trigger Timetable Generation
async function triggerTimetableGeneration() {
    showToast("Analyzing tasks, gaps, deadlines & fixed events...", "info");
    const sysTime = getClientSystemDateTime();
    try {
        const res = await fetch('/api/generate-timetable', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                startDate: state.selectedDate || sysTime.date,
                days: 14,
                clientNow: sysTime.iso
            })
        });

        const data = await res.json();
        state.schedule = data;

        showToast("Timetable generated successfully!", "success");
        await loadAllData();
    } catch (err) {
        showToast("Error generating timetable", "danger");
    }
}

// ============================================================
// HOLIDAY & DATE EXCEPTION MANAGER
// ============================================================

async function loadHolidays() {
    try {
        const res = await fetch('/api/holidays');
        if (res.ok) {
            state.holidays = await res.json();
        }
    } catch (e) {
        state.holidays = [];
    }
    renderHolidayList();
}

function onHolidayTypeChange() {
    const typeSelect = document.getElementById('holidayTypeSelect');
    const timingSelect = document.getElementById('holidayTimingSelect');
    if (!typeSelect || !timingSelect) return;

    if (typeSelect.value === 'holiday') {
        timingSelect.value = 'holiday';
    } else if (typeSelect.value === 'working') {
        timingSelect.value = 'working';
    }
}

async function addHoliday() {
    const dateVal = document.getElementById('holidayDateInput').value;
    const labelVal = document.getElementById('holidayLabelInput').value.trim() || 'Date Exception';
    const typeSelect = document.getElementById('holidayTypeSelect');
    const timingSelect = document.getElementById('holidayTimingSelect');

    const typeVal = typeSelect ? typeSelect.value : 'holiday';
    const timingMode = timingSelect ? timingSelect.value : (typeVal === 'holiday' ? 'holiday' : 'working');
    const isWorkingOverride = typeVal === 'working' || timingMode === 'working';

    if (!dateVal) {
        showToast("Please select a date", "warning");
        return;
    }

    try {
        const res = await fetch('/api/holidays', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                date: dateVal,
                label: labelVal,
                type: typeVal,
                timingMode: timingMode,
                isWorkingOverride: isWorkingOverride
            })
        });
        if (res.ok) {
            const modeLabels = {
                "holiday": "Follows Holiday Hours",
                "working": "Follows Working Day Hours",
                "additional_holiday": "Follows Holiday Hours",
                "additional_working": "Follows Working Day Hours",
                "full_off": "Full Day Off (0 Available Hours)"
            };
            const desc = modeLabels[timingMode] || timingMode;
            showToast(`Exception set for ${formatDateDisplay(dateVal)} (${desc}) — recalculating timetable...`, "success");
            document.getElementById('holidayDateInput').value = '';
            document.getElementById('holidayLabelInput').value = '';
            if (typeSelect) typeSelect.value = 'holiday';
            if (timingSelect) timingSelect.value = 'holiday';
            await loadHolidays();
            await triggerTimetableGeneration();
        }
    } catch (e) {
        showToast("Error saving date exception", "danger");
    }
}

async function removeHoliday(dateStr) {
    try {
        const res = await fetch(`/api/holidays?date=${dateStr}`, { method: 'DELETE' });
        if (res.ok) {
            showToast(`Exception removed for ${formatDateDisplay(dateStr)} — regenerating timetable...`, "info");
            await loadHolidays();
            await triggerTimetableGeneration();
        }
    } catch (e) {
        showToast("Error removing date exception", "danger");
    }
}

function renderHolidayList() {
    const container = document.getElementById('holidayListContainer');
    if (!container) return;

    if (!state.holidays || state.holidays.length === 0) {
        container.innerHTML = `
            <div class="text-center py-3 text-muted">
                <i class="fa-solid fa-calendar-check fs-2 mb-2 text-success d-block"></i>
                <small>No date exceptions. All days follow standard Working Day and Holiday hours.</small>
            </div>`;
        return;
    }

    const sorted = [...state.holidays].sort((a, b) => a.date.localeCompare(b.date));
    container.innerHTML = `
        <h6 class="fw-bold text-muted small text-uppercase mb-2">Current Exceptions (${sorted.length})</h6>
        <div class="vstack gap-2">
            ${sorted.map(h => {
                const d = new Date(h.date + 'T00:00:00');
                const dayName = d.toLocaleDateString('en-US', { weekday: 'long' });
                const isWorking = h.type === 'working' || h.isWorkingOverride;
                const icon = isWorking ? '💼' : '🏖️';

                let timingBadge = '';
                const tm = h.timingMode || (isWorking ? 'working' : 'holiday');
                if (tm === 'holiday' || tm === 'additional_holiday') {
                    timingBadge = '<span class="badge bg-warning-subtle text-dark border border-warning-subtle ms-1">🏖️ Holiday Hours</span>';
                } else if (tm === 'working' || tm === 'additional_working') {
                    timingBadge = '<span class="badge bg-primary-subtle text-primary border border-primary-subtle ms-1">💼 Working Day Hours</span>';
                } else if (tm === 'full_off') {
                    timingBadge = '<span class="badge bg-danger-subtle text-danger border border-danger-subtle ms-1">⛔ Full Day Off (0h)</span>';
                }

                const badgeCls = isWorking
                    ? 'bg-success-subtle text-success border-success-subtle'
                    : 'bg-danger-subtle text-danger border-danger-subtle';
                const badgeLabel = isWorking ? 'Working Day' : 'Holiday';

                return `
                    <div class="d-flex justify-content-between align-items-start p-2 rounded-3 border bg-white shadow-sm">
                        <div class="me-2">
                            <div class="fw-bold small text-dark">${icon} ${dayName}, ${formatDateDisplay(h.date)}</div>
                            <div class="text-muted" style="font-size:0.78rem">${h.label || 'Exception'}</div>
                            <div class="d-flex flex-wrap gap-1 mt-1">
                                <span class="badge border ${badgeCls}">${badgeLabel}</span>
                                ${timingBadge}
                            </div>
                        </div>
                        <button class="btn btn-sm btn-outline-danger rounded-circle flex-shrink-0"
                            onclick="removeHoliday('${h.date}')"
                            title="Remove exception">
                            <i class="fa-solid fa-xmark"></i>
                        </button>
                    </div>`;
            }).join('')}
        </div>`;
}


// ============================================================
// FLOATING LIVE DATE & TIME CONTROLLER (BOTTOM-RIGHT & DRAGGABLE)
// ============================================================
let clockFormat12H = localStorage.getItem('smarttask_clock_format') === '12h';
let clockCollapsed = localStorage.getItem('smarttask_clock_collapsed') === 'true';
let wasClockDragged = false;

function initFloatingClock() {
    const widget = document.getElementById('floatingClockWidget');
    if (!widget) return;

    // Reset position to default bottom-right on app startup/session start
    resetClockPositionToDefault(widget);

    if (clockCollapsed) {
        widget.classList.add('collapsed');
    } else {
        widget.classList.remove('collapsed');
    }

    updateClockFormatBadge();
    updateFloatingClock();
    makeFloatingClockDraggable();
    setInterval(updateFloatingClock, 1000);
}

function resetClockPositionToDefault(widget) {
    widget = widget || document.getElementById('floatingClockWidget');
    if (!widget) return;
    widget.style.left = 'auto';
    widget.style.top = 'auto';
    widget.style.bottom = '24px';
    widget.style.right = '24px';
}

function makeFloatingClockDraggable() {
    const widget = document.getElementById('floatingClockWidget');
    if (!widget) return;

    let isDragging = false;
    let startX = 0, startY = 0;
    let initialLeft = 0, initialTop = 0;
    let hasMoved = false;

    function onPointerDown(e) {
        // Ignore clicks on buttons (collapse button, 12h/24h badge button)
        if (e.target.closest('button')) {
            return;
        }

        isDragging = true;
        hasMoved = false;

        const clientX = (e.touches && e.touches.length > 0) ? e.touches[0].clientX : e.clientX;
        const clientY = (e.touches && e.touches.length > 0) ? e.touches[0].clientY : e.clientY;

        const rect = widget.getBoundingClientRect();
        startX = clientX;
        startY = clientY;
        initialLeft = rect.left;
        initialTop = rect.top;

        widget.classList.add('is-dragging');

        // Switch to explicit left/top coordinates for fluid movement
        widget.style.left = `${initialLeft}px`;
        widget.style.top = `${initialTop}px`;
        widget.style.bottom = 'auto';
        widget.style.right = 'auto';

        if (e.type === 'mousedown') {
            document.addEventListener('mousemove', onPointerMove);
            document.addEventListener('mouseup', onPointerUp);
        } else if (e.type === 'touchstart') {
            document.addEventListener('touchmove', onPointerMove, { passive: false });
            document.addEventListener('touchend', onPointerUp);
            document.addEventListener('touchcancel', onPointerUp);
        }
    }

    function onPointerMove(e) {
        if (!isDragging) return;

        const clientX = (e.touches && e.touches.length > 0) ? e.touches[0].clientX : e.clientX;
        const clientY = (e.touches && e.touches.length > 0) ? e.touches[0].clientY : e.clientY;

        const dx = clientX - startX;
        const dy = clientY - startY;

        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
            hasMoved = true;
            wasClockDragged = true;
        }

        if (e.cancelable && e.type.startsWith('touch')) {
            e.preventDefault(); // Prevent page scroll on touch drag
        }

        const rect = widget.getBoundingClientRect();
        const widgetWidth = rect.width || 240;
        const widgetHeight = rect.height || 100;

        // Viewport boundaries with safety padding
        const minLeft = 10;
        const maxLeft = Math.max(10, window.innerWidth - widgetWidth - 10);
        const minTop = 10;
        const maxTop = Math.max(10, window.innerHeight - widgetHeight - 10);

        let newLeft = initialLeft + dx;
        let newTop = initialTop + dy;

        // Clamp inside screen bounds
        newLeft = Math.max(minLeft, Math.min(newLeft, maxLeft));
        newTop = Math.max(minTop, Math.min(newTop, maxTop));

        widget.style.left = `${newLeft}px`;
        widget.style.top = `${newTop}px`;
    }

    function onPointerUp(e) {
        if (!isDragging) return;
        isDragging = false;
        widget.classList.remove('is-dragging');

        document.removeEventListener('mousemove', onPointerMove);
        document.removeEventListener('mouseup', onPointerUp);
        document.removeEventListener('touchmove', onPointerMove);
        document.removeEventListener('touchend', onPointerUp);
        document.removeEventListener('touchcancel', onPointerUp);

        if (hasMoved) {
            setTimeout(() => { wasClockDragged = false; }, 150);
        } else {
            wasClockDragged = false;
        }
    }

    widget.addEventListener('mousedown', onPointerDown);
    widget.addEventListener('touchstart', onPointerDown, { passive: true });

    // Double-click to instantly snap back to default bottom-right
    widget.addEventListener('dblclick', (e) => {
        if (!e.target.closest('button')) {
            resetClockPositionToDefault(widget);
            showToast("Clock position snapped back to bottom-right", "info");
        }
    });

    // Keep within bounds when browser window is resized
    window.addEventListener('resize', () => {
        if (widget.style.left && widget.style.left !== 'auto') {
            const rect = widget.getBoundingClientRect();
            const maxLeft = Math.max(10, window.innerWidth - rect.width - 10);
            const maxTop = Math.max(10, window.innerHeight - rect.height - 10);
            const currentLeft = parseFloat(widget.style.left) || 0;
            const currentTop = parseFloat(widget.style.top) || 0;

            if (currentLeft > maxLeft || currentTop > maxTop) {
                widget.style.left = `${Math.max(10, Math.min(currentLeft, maxLeft))}px`;
                widget.style.top = `${Math.max(10, Math.min(currentTop, maxTop))}px`;
            }
        }
    });
}

function updateClockFormatBadge() {
    const badge = document.getElementById('floatingClockFormatBadge');
    if (badge) {
        badge.textContent = clockFormat12H ? '12H' : '24H';
    }
}

function toggleClockFormat() {
    if (wasClockDragged) return; // Ignore format toggle if releasing a drag
    clockFormat12H = !clockFormat12H;
    localStorage.setItem('smarttask_clock_format', clockFormat12H ? '12h' : '24h');
    updateClockFormatBadge();
    updateFloatingClock();
}

function toggleClockCollapse() {
    if (wasClockDragged) return; // Ignore collapse toggle if releasing a drag
    const widget = document.getElementById('floatingClockWidget');
    if (!widget) return;
    
    clockCollapsed = !clockCollapsed;
    localStorage.setItem('smarttask_clock_collapsed', clockCollapsed ? 'true' : 'false');
    
    if (clockCollapsed) {
        widget.classList.add('collapsed');
    } else {
        widget.classList.remove('collapsed');
    }
    updateFloatingClock();
}

function updateFloatingClock() {
    const now = new Date();
    
    // Day of Week
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const dayName = days[now.getDay()];
    
    // Date components
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const yyyy = now.getFullYear();
    const dateFormatted = `${dd}-${mm}-${yyyy}`;
    const dateIso = `${yyyy}-${mm}-${dd}`;
    
    // Time components
    let hours = now.getHours();
    const minutes = String(now.getMinutes()).padStart(2, '0');
    const seconds = String(now.getSeconds()).padStart(2, '0');
    let ampm = '';
    
    if (clockFormat12H) {
        ampm = hours >= 12 ? 'PM' : 'AM';
        hours = hours % 12;
        hours = hours ? hours : 12; // 0 becomes 12
    }
    const hoursStr = String(hours).padStart(2, '0');
    const timeStr = `${hoursStr}:${minutes}:${seconds}`;

    // Update Elements
    const dayEl = document.getElementById('floatingClockDay');
    if (dayEl) dayEl.textContent = dayName;

    const timeEl = document.getElementById('floatingClockTime');
    if (timeEl) timeEl.textContent = timeStr;

    const ampmEl = document.getElementById('floatingClockAmPm');
    if (ampmEl) ampmEl.textContent = ampm;

    const dateTextEl = document.getElementById('floatingClockDateText');
    if (dateTextEl) dateTextEl.textContent = dateFormatted;

    // Mini pill updates
    const miniTimeEl = document.getElementById('floatingClockMiniTime');
    if (miniTimeEl) miniTimeEl.textContent = `${timeStr} ${ampm}`.trim();

    const miniDateEl = document.getElementById('floatingClockMiniDate');
    if (miniDateEl) miniDateEl.textContent = dateFormatted;

    // Determine Day Type (Working Day, Holiday, Date Override)
    const dayTypeEl = document.getElementById('floatingClockDayType');
    if (dayTypeEl) {
        const weeklyOffDays = (state.settings && state.settings.weeklyOffDays) || ['Saturday', 'Sunday'];
        const holidayEntry = (state.holidays || []).find(h => h.date === dateIso);
        const hasTodayOverride = state.todayAvailability && state.todayAvailability.date === dateIso && state.todayAvailability.isOverridden;

        if (hasTodayOverride) {
            dayTypeEl.className = 'floating-clock-daytype badge rounded-pill badge-custom';
            dayTypeEl.innerHTML = '<i class="fa-solid fa-clock-rotate-left me-1"></i> Custom Today';
        } else if (holidayEntry) {
            if (holidayEntry.type === 'working' || holidayEntry.isWorkingOverride) {
                dayTypeEl.className = 'floating-clock-daytype badge rounded-pill badge-working';
                dayTypeEl.innerHTML = '<i class="fa-solid fa-briefcase me-1"></i> Working (Override)';
            } else {
                dayTypeEl.className = 'floating-clock-daytype badge rounded-pill badge-holiday';
                dayTypeEl.innerHTML = `<i class="fa-solid fa-umbrella-beach me-1"></i> ${holidayEntry.label || 'Holiday'}`;
            }
        } else if (weeklyOffDays.includes(dayName)) {
            dayTypeEl.className = 'floating-clock-daytype badge rounded-pill badge-holiday';
            dayTypeEl.innerHTML = '<i class="fa-solid fa-calendar-xmark me-1"></i> Weekly Off';
        } else {
            dayTypeEl.className = 'floating-clock-daytype badge rounded-pill badge-working';
            dayTypeEl.innerHTML = '<i class="fa-solid fa-briefcase me-1"></i> Working Day';
        }
    }
}


// ============================================================
// GLOBAL WINDOW BINDINGS (single clean block — no duplicates)
// All functions referenced by onclick= in HTML must be bound here
// ============================================================
window.initFloatingClock = initFloatingClock;
window.toggleClockFormat = toggleClockFormat;
window.toggleClockCollapse = toggleClockCollapse;
window.updateFloatingClock = updateFloatingClock;
window.resetClockPositionToDefault = resetClockPositionToDefault;

window.closeMobileNavbar = closeMobileNavbar;
window.initNavbarToggler = initNavbarToggler;
window.getLocalDateString = getLocalDateString;
window.openModal = openModal;
window.closeModal = closeModal;
window.switchToTab = switchToTab;
window.toggleTheme = toggleTheme;

// Task Modal & Filters
window.setTaskFilter = setTaskFilter;
window.initTaskFilters = initTaskFilters;
window.openAddTaskModal = openAddTaskModal;
window.openEditTaskModal = openEditTaskModal;
window.saveTask = saveTask;

window.addSubtaskRow = addSubtaskRow;
window.deleteTask = deleteTask;
window.toggleTaskComplete = toggleTaskComplete;
window.toggleSubtaskComplete = toggleSubtaskComplete;


// Task Detail Popup
window.openTaskDetailModal = openTaskDetailModal;
window.completeTaskSlot = completeTaskSlot;
window.markTaskDoneFromPopup = markTaskDoneFromPopup;
window.toggleRescheduleFormInPopup = toggleRescheduleFormInPopup;
window.submitPopupReschedule = submitPopupReschedule;


// Overdue Check-In Modal
window.markOverdueTaskCompleted = markOverdueTaskCompleted;
window.submitOverdueReschedule = submitOverdueReschedule;

// Fixed Events
window.openAddEventModal = openAddEventModal;
window.openEditEventModal = openEditEventModal;
window.setEventPresetApplies = setEventPresetApplies;
window.saveFixedEvent = saveFixedEvent;
window.deleteFixedEvent = deleteFixedEvent;

// Availability
window.renderAvailabilitySettings = renderAvailabilitySettings;
window.saveAvailabilitySettings = saveAvailabilitySettings;
window.saveProfileAvailability = saveProfileAvailability;
window.updateProfileSlotSummary = updateProfileSlotSummary;
window.addAvailabilitySlotRow = addAvailabilitySlotRow;
window.addTodayAvailabilitySlotRow = addTodayAvailabilitySlotRow;
window.saveTodayAvailability = saveTodayAvailability;
window.resetTodayAvailability = resetTodayAvailability;


// Settings & Weekly Off Days
window.saveSettings = saveSettings;
window.toggleWeeklyOffDay = toggleWeeklyOffDay;
window.renderWeeklyOffDaysPills = renderWeeklyOffDaysPills;

// Timetable Generation
window.triggerTimetableGeneration = triggerTimetableGeneration;

// Holidays / Date Exceptions
window.onHolidayTypeChange = onHolidayTypeChange;
window.addHoliday = addHoliday;
window.removeHoliday = removeHoliday;
window.renderHolidayList = renderHolidayList;

// Recurring Tasks & No Deadline & Specific Timing & Shortfall Handlers
window.toggleTaskRecurring = toggleTaskRecurring;
window.onRecurrenceTypeChange = onRecurrenceTypeChange;
window.setRecurringDaysPreset = setRecurringDaysPreset;
window.getTaskRecurrenceLabel = getTaskRecurrenceLabel;
window.toggleNoDeadline = toggleNoDeadline;
window.toggleSpecificTiming = toggleSpecificTiming;
window.checkAndPromptDeadlineShortfalls = checkAndPromptDeadlineShortfalls;
window.selectShortfallOption = selectShortfallOption;
window.adjustShortfallDeadline = adjustShortfallDeadline;
window.onShortfallDeadlineDateChange = onShortfallDeadlineDateChange;
window.setShortfallExtraPreset = setShortfallExtraPreset;
window.submitShortfallExtraHours = submitShortfallExtraHours;
window.submitShortfallExtendDeadline = submitShortfallExtendDeadline;
window.dismissShortfallModal = dismissShortfallModal;

// Elapsed / Overdue Task Handlers
window.toggleOverdueRescheduleBox = toggleOverdueRescheduleBox;
window.setOverdueRemainingMins = setOverdueRemainingMins;
window.checkAndPromptOverdueTasks = checkAndPromptOverdueTasks;

// Real-time automatic check every 30 seconds for ending tasks
setInterval(() => {
    checkAndPromptOverdueTasks();
}, 30000);






