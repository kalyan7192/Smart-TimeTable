// timetable.js - Visual Daily Timeline & Weekly Matrix Grid Controller

function renderTimetableOverload() {
    const alertBox = document.getElementById('timetableOverloadAlert');
    if (!alertBox) return;

    const overloadInfo = state.schedule?.overload?.[state.selectedDate];
    if (overloadInfo && overloadInfo.isOverloaded) {
        alertBox.innerHTML = `
            <div class="alert alert-warning border-warning shadow-sm rounded-3 mb-4 d-flex align-items-center justify-content-between">
                <div>
                    <h6 class="fw-bold mb-1"><i class="fa-solid fa-triangle-exclamation me-2"></i> ⚠️ OVERLOADED DAY DETECTED</h6>
                    <p class="mb-0 small">You have <strong>${overloadInfo.scheduledHours}h</strong> of scheduled tasks, but only <strong>${overloadInfo.availableHours}h</strong> of defined available time. Overload: <strong>${overloadInfo.overloadHours}h</strong>.</p>
                </div>
                <button class="btn btn-sm btn-dark rounded-pill" onclick="openWhatIfModal()">Rebalance Schedule</button>
            </div>`;
    } else {
        alertBox.innerHTML = '';
    }
}

function toggleTimetableSubView(viewType) {
    const matrixContainer = document.getElementById('matrixSubView');
    const timelineContainer = document.getElementById('timelineSubView');
    const matrixBtn = document.getElementById('viewMatrixBtn');
    const timelineBtn = document.getElementById('viewTimelineBtn');

    if (viewType === 'matrix') {
        if (matrixContainer) matrixContainer.classList.remove('d-none');
        if (timelineContainer) timelineContainer.classList.add('d-none');
        if (matrixBtn) {
            matrixBtn.className = 'btn btn-sm rounded-pill btn-primary fw-bold';
        }
        if (timelineBtn) {
            timelineBtn.className = 'btn btn-sm rounded-pill btn-light fw-semibold text-secondary';
        }
        renderMatrixTimetable();
    } else {
        if (matrixContainer) matrixContainer.classList.add('d-none');
        if (timelineContainer) timelineContainer.classList.remove('d-none');
        if (matrixBtn) {
            matrixBtn.className = 'btn btn-sm rounded-pill btn-light fw-semibold text-secondary';
        }
        if (timelineBtn) {
            timelineBtn.className = 'btn btn-sm rounded-pill btn-primary fw-bold';
        }
        renderTimetableGrid();
    }
}

function changeTimetableDate(deltaDays) {
    const parts = state.selectedDate.split('-');
    const curr = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
    curr.setDate(curr.getDate() + deltaDays);
    state.selectedDate = getLocalDateString(curr);
    
    const picker = document.getElementById('timetableDatePicker');
    if (picker) picker.value = state.selectedDate;

    if (document.getElementById('matrixSubView') && !document.getElementById('matrixSubView').classList.contains('d-none')) {
        renderMatrixTimetable();
    } else {
        renderTimetableGrid();
    }
}

function setTimetableDateToday() {
    state.selectedDate = getLocalDateString(new Date());
    const picker = document.getElementById('timetableDatePicker');
    if (picker) picker.value = state.selectedDate;

    if (document.getElementById('matrixSubView') && !document.getElementById('matrixSubView').classList.contains('d-none')) {
        renderMatrixTimetable();
    } else {
        renderTimetableGrid();
    }
}

// --- 1. WEEKLY MATRIX GRID RENDERER (Dynamic Columns from Real Tasks) ---
function renderMatrixTimetable() {
    renderTimetableOverload();
    const headerRow = document.getElementById('matrixHeaderRow');
    const tbody = document.getElementById('matrixTableBody');
    const weekLabel = document.getElementById('matrixWeekLabel');
    if (!tbody || !headerRow) return;

    const todayObj = new Date();
    const todayStr = getLocalDateString(todayObj);
    const tomorrowObj = new Date(todayObj.getFullYear(), todayObj.getMonth(), todayObj.getDate() + 1);
    const tomorrowStr = getLocalDateString(tomorrowObj);

    const allSchedItems = state.schedule?.timetable || [];

    // Find all distinct dates where tasks are assigned
    const assignedDates = Array.from(new Set(allSchedItems.map(item => item.date).filter(Boolean))).sort();

    const parts = state.selectedDate.split('-');
    const startDateObj = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    const startDateStr = getLocalDateString(startDateObj);

    let minDateStr = startDateStr;
    let maxDateStr = startDateStr;

    if (assignedDates.length > 0) {
        if (assignedDates[0] < minDateStr) minDateStr = assignedDates[0];
        if (assignedDates[assignedDates.length - 1] > maxDateStr) maxDateStr = assignedDates[assignedDates.length - 1];
    }

    const minParts = minDateStr.split('-');
    const minDateObj = new Date(parseInt(minParts[0], 10), parseInt(minParts[1], 10) - 1, parseInt(minParts[2], 10));

    const maxParts = maxDateStr.split('-');
    const maxDateObj = new Date(parseInt(maxParts[0], 10), parseInt(maxParts[1], 10) - 1, parseInt(maxParts[2], 10));

    const diffTime = maxDateObj.getTime() - minDateObj.getTime();
    const diffDays = Math.round(diffTime / (1000 * 3600 * 24));
    const totalDays = Math.max(1, diffDays + 1);

    const daysList = [];
    for (let i = 0; i < totalDays; i++) {
        const d = new Date(minDateObj.getFullYear(), minDateObj.getMonth(), minDateObj.getDate() + i);
        const dateStr = getLocalDateString(d);
        const dayShort = d.toLocaleDateString('en-US', { weekday: 'short' });
        const dayFull = d.toLocaleDateString('en-US', { weekday: 'long' });
        const dateFormatted = formatDateDisplay(d);
        const isToday = dateStr === todayStr;
        const isTomorrow = dateStr === tomorrowStr;
        daysList.push({ dateStr, dayShort, dayFull, dateFormatted, isToday, isTomorrow });
    }

    if (weekLabel) {
        weekLabel.innerHTML = `<i class="fa-regular fa-calendar-check me-1"></i> Full Schedule: ${formatDateDisplay(minDateObj)} – ${formatDateDisplay(maxDateObj)} <span class="ms-1 opacity-75">(${assignedDates.length} days with tasks, ${allSchedItems.length} total tasks)</span>`;
    }


    // -------------------------------------------------------
    // BUILD 1-HOUR FIXED TIME SLOTS (e.g. 06:00 - 07:00, 07:00 - 08:00, ...)

    // Determine active hour range from schedule, fixed events & availability
    // -------------------------------------------------------
    let minHour = 6;
    let maxHour = 22;

    allSchedItems.forEach(t => {
        if (t.startTime) {
            const h = parseInt(t.startTime.split(':')[0], 10);
            if (!isNaN(h) && h < minHour) minHour = Math.max(0, h);
        }
        if (t.endTime) {
            const parts = t.endTime.split(':');
            const h = parseInt(parts[0], 10);
            const m = parseInt(parts[1], 10);
            const endH = m > 0 ? h + 1 : h;
            if (!isNaN(endH) && endH > maxHour) maxHour = Math.min(24, endH);
        }
    });

    (state.fixedEvents || []).forEach(ev => {
        if (ev.startTime) {
            const h = parseInt(ev.startTime.split(':')[0], 10);
            if (!isNaN(h) && h < minHour) minHour = Math.max(0, h);
        }
        if (ev.endTime) {
            const parts = ev.endTime.split(':');
            const h = parseInt(parts[0], 10);
            const m = parseInt(parts[1], 10);
            const endH = m > 0 ? h + 1 : h;
            if (!isNaN(endH) && endH > maxHour) maxHour = Math.min(24, endH);
        }
    });

    const hourlyColumns = [];
    for (let h = minHour; h < maxHour; h++) {
        const hStr = h < 10 ? '0' + h : '' + h;
        const hNextStr = (h + 1) < 10 ? '0' + (h + 1) : '' + (h + 1);
        hourlyColumns.push({
            start: `${hStr}:00`,
            mid: `${hStr}:30`,
            end: `${hNextStr}:00`,
            label: `${hStr}:00 – ${hNextStr}:00`,
            title: `${h}:00 – ${h + 1}:00`,
            hourNum: h
        });
    }

    // Helper to determine off-day / holiday status
    function getDayOffStatus(dateStr, dayFull) {
        const holidayEntry = (state.holidays || []).find(h => h.date === dateStr);
        if (holidayEntry) {
            if (holidayEntry.isWorkingOverride) {
                return { isOff: false, isOverride: true, label: 'Working Override', tag: 'WORKING' };
            }
            return { isOff: true, isHoliday: true, label: holidayEntry.label || 'Holiday', tag: 'HOLIDAY' };
        }
        const weeklyOff = state.settings?.weeklyOffDays || ['Saturday', 'Sunday'];
        if (weeklyOff.includes(dayFull)) {
            return { isOff: true, isWeeklyOff: true, label: 'Weekly Off', tag: 'OFF' };
        }
        return { isOff: false, label: 'Working Day', tag: '' };
    }

    const SEG_MINS = 15;
    const UNITS_PER_HOUR = 60 / SEG_MINS;

    // Helper functions for minute conversions
    function timeToMins(tStr) {
        if (!tStr) return 0;
        const p = tStr.split(':');
        return (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0);
    }

    function minsToTimeStr(m) {
        const h = Math.floor(m / 60);
        const min = m % 60;
        return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    }

    // Build header with 1-hour columns spanning the 15-minute resolution units
    headerRow.innerHTML = `
        <th class="matrix-header-col matrix-day-header" rowspan="1">DAY / DATE</th>
        ${hourlyColumns.map((hc, idx) => `
            <th colspan="${UNITS_PER_HOUR}" class="matrix-header-col text-center" style="min-width: 140px;">
                <span class="slot-col-num">${idx + 1}</span><br>
                <span style="font-size: 0.68rem; font-weight: 600; text-transform: none; opacity: 0.95;">${hc.label}</span>
            </th>`).join('')}
    `;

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

    // Helper to evaluate whether a day is working day or holiday
    function getDayProfile(dateStr, dayFull) {
        const weeklyOff = new Set((state.settings && state.settings.weeklyOffDays) || ['Saturday', 'Sunday']);
        const holidayEntry = (state.holidays || []).find(h => h.date === dateStr);
        const isWeeklyOff = weeklyOff.has(dayFull);
        let isWorkingDay = true;
        let isFullOff = false;

        if (holidayEntry) {
            const tm = holidayEntry.timingMode;
            if (tm === 'full_off') {
                isFullOff = true;
            } else if (tm === 'working' || tm === 'additional_working' || holidayEntry.isWorkingOverride || holidayEntry.type === 'working') {
                isWorkingDay = true;
            } else {
                isWorkingDay = false;
            }
        } else if (isWeeklyOff) {
            isWorkingDay = false;
        } else {
            isWorkingDay = true;
        }
        return { isWorkingDay, isFullOff };
    }

    function checkEventApplies(ev, dateStr, dayFull, isWorkingDay) {
        if (ev.date && ev.date === dateStr) return true;
        const applies = ev.appliesTo || ev.recurringDays || [];
        const appliesLower = (Array.isArray(applies) ? applies : [applies]).map(x => String(x).toLowerCase().replace(' ', '_'));

        if (isWorkingDay) {
            return (
                appliesLower.includes('working_day') ||
                appliesLower.includes('working') ||
                appliesLower.includes('both') ||
                appliesLower.includes('everyday') ||
                appliesLower.includes(dayFull.toLowerCase())
            );
        } else {
            return (
                appliesLower.includes('holiday') ||
                appliesLower.includes('both') ||
                appliesLower.includes('everyday')
            );
        }
    }

    // Build rows — contiguous blocks for tasks, fixed events, and availability merge seamlessly
    tbody.innerHTML = daysList.map(day => {
        const dayTasks = allSchedItems.filter(s => s.date === day.dateStr);
        const offInfo = getDayOffStatus(day.dateStr, day.dayFull);
        const { isWorkingDay, isFullOff } = getDayProfile(day.dateStr, day.dayFull);

        // Determine this day's active available hours
        const dateOverride = (state.dateOverrides || []).find(d => d.date === day.dateStr) || (state.todayAvailability && state.todayAvailability.date === day.dateStr && state.todayAvailability.isOverridden ? state.todayAvailability : null);

        let dayAvailSlots = [];
        if (dateOverride && dateOverride.slots) {
            dayAvailSlots = dateOverride.slots;
        } else if (isFullOff) {
            dayAvailSlots = [];
        } else if (isWorkingDay) {
            dayAvailSlots = workingSlots;
        } else {
            dayAvailSlots = holidaySlots;
        }

        const now = new Date();
        const todayStr = getLocalDateString(now);
        const currentHoursMins = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

        const startMins = minHour * 60;
        const endMins = maxHour * 60;
        const segments = [];

        for (let m = startMins; m < endMins; m += SEG_MINS) {
            const sTime = minsToTimeStr(m);
            const eTime = minsToTimeStr(m + SEG_MINS);

            // 1. Task overlapping this 15-minute slice
            const task = dayTasks.find(t => t.startTime < eTime && t.endTime > sTime);
            if (task) {
                const tId = task.taskId || task.id || task._id;
                segments.push({
                    type: 'task',
                    key: `task_${tId}_${task.startTime}_${task.endTime}`,
                    task,
                    sTime,
                    eTime,
                    m
                });
                continue;
            }

            // 2. Fixed Event overlapping this 15-minute slice
            const fixedEvent = (state.fixedEvents || []).find(ev => {
                if (!checkEventApplies(ev, day.dateStr, day.dayFull, isWorkingDay)) return false;
                return ev.startTime < eTime && ev.endTime > sTime;
            });
            if (fixedEvent) {
                segments.push({
                    type: 'fixed_event',
                    key: `fe_${fixedEvent.title}_${fixedEvent.startTime}_${fixedEvent.endTime}`,
                    event: fixedEvent,
                    sTime,
                    eTime,
                    m
                });
                continue;
            }

            // 3. Past Time
            const isPastTime = (day.dateStr < todayStr) || (day.dateStr === todayStr && eTime <= currentHoursMins);
            if (isPastTime) {
                segments.push({
                    type: 'past',
                    key: 'past',
                    sTime,
                    eTime,
                    m
                });
                continue;
            }

            // 4. Availability
            const isAvail = dayAvailSlots.some(s => s.start < eTime && s.end > sTime);
            if (!isAvail) {
                segments.push({
                    type: 'unavailable',
                    key: 'unavailable',
                    sTime,
                    eTime,
                    m
                });
                continue;
            }

            // 5. Free
            segments.push({
                type: 'free',
                key: 'free',
                sTime,
                eTime,
                m
            });
        }

        // Merge adjacent segments with identical keys
        const mergedBlocks = [];
        let currentBlock = null;

        for (const seg of segments) {
            if (!currentBlock) {
                currentBlock = { ...seg, colspan: 1, startMins: seg.m, endMins: seg.m + SEG_MINS };
            } else if (currentBlock.key === seg.key) {
                currentBlock.colspan += 1;
                currentBlock.endMins = seg.m + SEG_MINS;
            } else {
                mergedBlocks.push(currentBlock);
                currentBlock = { ...seg, colspan: 1, startMins: seg.m, endMins: seg.m + SEG_MINS };
            }
        }
        if (currentBlock) {
            mergedBlocks.push(currentBlock);
        }

        const cellsHtml = mergedBlocks.map(block => {
            const colspanAttr = block.colspan > 1 ? `colspan="${block.colspan}"` : '';
            const blockStart = minsToTimeStr(block.startMins);
            const blockEnd = minsToTimeStr(block.endMins);

            if (block.type === 'task') {
                const t = block.task;
                const catLower = (t.category || 'project').toLowerCase();
                const themeClass = catLower === 'project' ? 'cell-style-project'
                    : catLower === 'study' ? 'cell-style-study'
                    : catLower === 'health' ? 'cell-style-health'
                    : catLower === 'personal' ? 'cell-style-personal'
                    : catLower === 'work' ? 'cell-style-study'
                    : 'cell-style-project';

                return `
                    <td ${colspanAttr} style="padding: 0.35rem;">
                        <div class="matrix-cell-card ${themeClass} w-100 h-100"
                             onclick="openTaskDetailModal('${t.taskId || t.id || t._id}', ${JSON.stringify(t).replace(/"/g, '&quot;')})"
                             title="${t.title} (${t.startTime} – ${t.endTime})">
                            <span class="cell-time-label">${t.startTime} – ${t.endTime}</span>
                            <span class="cell-title-text">${t.isRecurring ? '<i class="fa-solid fa-arrows-rotate text-info me-1" title="Recurring Task"></i>' : ''}${t.isPinned || t.specificTiming ? '<i class="fa-solid fa-thumbtack text-warning me-1" title="Pinned to exact time"></i>' : ''}${t.title}</span>
                            <span class="cell-prio-badge bg-${t.priority === 'high' ? 'danger text-white' : t.priority === 'medium' ? 'warning text-dark' : 'success text-white'}">${t.priority}</span>
                        </div>
                    </td>`;
            }

            if (block.type === 'fixed_event') {
                const ev = block.event;
                const evId = ev ? (ev.id || ev._id || '') : '';
                return `
                    <td ${colspanAttr} style="padding: 0.35rem;">
                        <div class="matrix-cell-card cell-style-unavailable w-100 h-100"
                             onclick="showFixedEventInfo('${ev.title}', '${ev.startTime} – ${ev.endTime}', '${ev.category || 'Fixed Event'}', '${evId}')"
                             title="🔒 Fixed Event: ${ev.title} (${ev.startTime} – ${ev.endTime}) — Click to edit"
                             style="cursor: pointer;">
                            <span class="cell-time-label" style="opacity: 0.7;">${ev.startTime} – ${ev.endTime}</span>
                            <span class="text-muted fw-bold" style="font-size: 0.68rem;"><i class="fa-solid fa-lock me-1"></i>Unavailable (${ev.title})</span>
                        </div>
                    </td>`;
            }

            if (block.type === 'past') {
                return `
                    <td ${colspanAttr} style="padding: 0.35rem;">
                        <div class="matrix-cell-card cell-style-unavailable w-100 h-100" title="Past Time (${blockStart} – ${blockEnd})">
                            <span class="text-muted small fw-semibold opacity-50" style="font-size: 0.68rem;"><i class="fa-solid fa-clock-rotate-left me-1"></i>Past</span>
                        </div>
                    </td>`;
            }

            if (block.type === 'unavailable') {
                return `
                    <td ${colspanAttr} style="padding: 0.35rem;">
                        <div class="matrix-cell-card cell-style-unavailable w-100 h-100" title="Unavailable (${blockStart} – ${blockEnd})">
                            <span class="text-muted small fw-bold" style="font-size: 0.68rem;"><i class="fa-solid fa-ban me-1 opacity-50"></i>Unavailable</span>
                        </div>
                    </td>`;
            }

            // Free
            return `
                <td ${colspanAttr} style="padding: 0.35rem;">
                    <div class="matrix-cell-card cell-style-free w-100 h-100" title="Free Slot (${blockStart} – ${blockEnd})">
                        <span class="text-success small fw-semibold opacity-75" style="font-size: 0.68rem;"><i class="fa-regular fa-clock me-1"></i>Free</span>
                    </div>
                </td>`;
        }).join('');

        let statusTag = '';
        if (day.isToday) statusTag = `<span class="badge bg-primary day-status-badge shadow-sm">TODAY</span>`;
        else if (day.isTomorrow) statusTag = `<span class="badge bg-warning text-dark day-status-badge shadow-sm">TOMORROW</span>`;

        let offTag = '';
        if (offInfo.isHoliday) {
            offTag = `<span class="badge bg-danger text-white day-status-badge shadow-sm mt-1" title="${offInfo.label}"><i class="fa-solid fa-umbrella-beach me-1"></i>${offInfo.label.length > 10 ? offInfo.label.slice(0, 10) + '…' : offInfo.label}</span>`;
        } else if (offInfo.isWeeklyOff) {
            offTag = `<span class="badge bg-secondary text-white day-status-badge shadow-sm mt-1">OFF</span>`;
        } else if (offInfo.isOverride) {
            offTag = `<span class="badge bg-success text-white day-status-badge shadow-sm mt-1">WORKING</span>`;
        }

        const taskCountBadge = dayTasks.length > 0
            ? `<span class="badge bg-primary-subtle text-primary border border-primary-subtle day-status-badge mt-1">${dayTasks.length} task${dayTasks.length > 1 ? 's' : ''}</span>`
            : '';

        return `
            <tr class="${dayTasks.length > 0 ? 'table-row-active-tasks' : ''}">
                <td class="matrix-day-cell">
                    <div class="day-cell-content">
                        <span class="day-cell-name">${day.dayShort}</span>
                        <span class="day-cell-date">${day.dateFormatted}</span>
                        ${statusTag}
                        ${offTag}
                        ${taskCountBadge}
                    </div>
                </td>
                ${cellsHtml}
            </tr>`;
    }).join('');
}





function showFixedEventInfo(title, timeWindow, category, eventId) {
    if (eventId && typeof openEditEventModal === 'function') {
        openEditEventModal(eventId);
    } else if (state.fixedEvents && state.fixedEvents.length > 0) {
        const found = state.fixedEvents.find(e => e.title === title || (e.title && e.title.toLowerCase() === title.toLowerCase()));
        if (found) {
            const foundId = found.id || found._id;
            if (foundId && typeof openEditEventModal === 'function') {
                openEditEventModal(foundId);
                return;
            }
        }
        showToast(`🔒 Fixed Event: ${title} (${timeWindow}) [${category}]`, 'info');
    } else {
        showToast(`🔒 Fixed Event: ${title} (${timeWindow}) [${category}]`, 'info');
    }
}

// --- 2. DAILY TIMELINE GRID RENDERER ---
function renderTimetableGrid() {
    renderTimetableOverload();
    const grid = document.getElementById('dailyTimetableGrid');
    const dayLabel = document.getElementById('currentTimetableDayLabel');
    if (!grid) return;

    const parts = state.selectedDate.split('-');
    const dateObj = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
    const dayName = dateObj.toLocaleDateString('en-US', { weekday: 'long' });
    if (dayLabel) dayLabel.textContent = `(${dayName}, ${formatDateDisplay(state.selectedDate)})`;

    const timeSlots = [];
    for (let h = 6; h <= 22; h++) {
        const hh = h < 10 ? `0${h}` : `${h}`;
        timeSlots.push(`${hh}:00`);
        timeSlots.push(`${hh}:30`);
    }

    const daySchedItems = state.schedule?.timetable?.filter(s => s.date === state.selectedDate) || [];

    const weeklyOff = new Set((state.settings && state.settings.weeklyOffDays) || ['Saturday', 'Sunday']);
    const holidayEntry = (state.holidays || []).find(h => h.date === state.selectedDate);
    const dateOverride = (state.dateOverrides || []).find(d => d.date === state.selectedDate) || (state.todayAvailability && state.todayAvailability.date === state.selectedDate && state.todayAvailability.isOverridden ? state.todayAvailability : null);

    let isWorkingDay = true;
    let isFullOff = false;
    if (holidayEntry) {
        const tm = holidayEntry.timingMode;
        if (tm === 'full_off') isFullOff = true;
        else if (tm === 'working' || tm === 'additional_working' || holidayEntry.isWorkingOverride || holidayEntry.type === 'working') isWorkingDay = true;
        else isWorkingDay = false;
    } else if (weeklyOff.has(dayName)) {
        isWorkingDay = false;
    } else {
        isWorkingDay = true;
    }

    function checkDailyEventApplies(ev) {
        if (ev.date && ev.date === state.selectedDate) return true;
        const applies = ev.appliesTo || ev.recurringDays || [];
        const appliesLower = (Array.isArray(applies) ? applies : [applies]).map(x => String(x).toLowerCase().replace(' ', '_'));

        if (isWorkingDay) {
            return (
                appliesLower.includes('working_day') ||
                appliesLower.includes('working') ||
                appliesLower.includes('both') ||
                appliesLower.includes('everyday') ||
                appliesLower.includes(dayName.toLowerCase())
            );
        } else {
            return (
                appliesLower.includes('holiday') ||
                appliesLower.includes('both') ||
                appliesLower.includes('everyday')
            );
        }
    }

    const dayFixedEvents = state.fixedEvents.filter(checkDailyEventApplies);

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

    let availSlots = [];
    if (dateOverride && dateOverride.slots) {
        availSlots = dateOverride.slots;
    } else if (isFullOff) {
        availSlots = [];
    } else if (isWorkingDay) {
        availSlots = workingSlots;
    } else {
        availSlots = holidaySlots;
    }


    const now = new Date();
    const todayStr = getLocalDateString(now);
    const currentHoursMins = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    grid.innerHTML = timeSlots.map(timeStr => {
        const matchingTask = daySchedItems.find(task => timeStr >= task.startTime && timeStr < task.endTime);
        const isAvailable = availSlots.some(slot => timeStr >= slot.start && timeStr < slot.end);
        const isSlotInPast = (state.selectedDate < todayStr) || (state.selectedDate === todayStr && timeStr < currentHoursMins);

        let slotBody = '';
        if (matchingTask) {
            const isFirstSlot = timeStr === matchingTask.startTime;
            if (isFirstSlot) {
                slotBody = `
                    <div class="scheduled-item task-block w-100 draggable-task"
                         draggable="true"
                         data-item-id="${matchingTask.id}"
                         data-task-id="${matchingTask.taskId}"
                         data-subtask-id="${matchingTask.subtaskId || ''}"
                         data-time="${matchingTask.startTime}"
                         onclick="openTaskDetailModal('${matchingTask.taskId}', ${JSON.stringify(matchingTask).replace(/"/g, '&quot;')})">
                        <div>
                            <i class="fa-solid fa-grip-vertical me-2 text-muted"></i>
                            <strong>${matchingTask.isRecurring ? '<i class="fa-solid fa-arrows-rotate text-info me-1" title="Recurring Task"></i>' : ''}${matchingTask.isPinned || matchingTask.specificTiming ? '<i class="fa-solid fa-thumbtack text-warning me-1" title="Pinned to exact time"></i>' : ''}${matchingTask.title}</strong>
                            <span class="badge bg-${matchingTask.priority === 'high' ? 'danger' : matchingTask.priority === 'medium' ? 'warning text-dark' : 'success'} ms-2">
                                ${matchingTask.priority}
                            </span>
                        </div>
                        <div class="d-flex align-items-center gap-2">
                            <small class="fw-bold">${matchingTask.startTime} - ${matchingTask.endTime}</small>
                            <span class="badge bg-primary bg-opacity-10 text-primary">${matchingTask.duration}m</span>
                        </div>
                    </div>`;
            } else {
                slotBody = `
                    <div class="text-primary small ps-3 fw-semibold cursor-pointer opacity-75 hover-opacity-100"
                         onclick="openTaskDetailModal('${matchingTask.taskId}', ${JSON.stringify(matchingTask).replace(/"/g, '&quot;')})">
                        <i class="fa-solid fa-arrow-down-long me-2 text-primary opacity-50"></i> Continuing: <strong>${matchingTask.title}</strong> (${matchingTask.startTime} – ${matchingTask.endTime})
                    </div>`;
            }
        } else if (isSlotInPast) {
            slotBody = `<div class="text-muted small opacity-50"><i class="fa-solid fa-clock-rotate-left me-1"></i> Past Time</div>`;
        } else if (isAvailable) {
            slotBody = `<div class="text-muted small italic opacity-75 text-success"><i class="fa-regular fa-clock me-1"></i> Available Slot</div>`;
        } else {
            slotBody = `<div class="text-muted small opacity-25"><i class="fa-solid fa-ban me-1"></i> Unavailable</div>`;
        }


        return `
            <div class="timetable-slot ${!isAvailable ? 'bg-light' : ''}"
                 data-time="${timeStr}"
                 data-date="${state.selectedDate}">
                <div class="time-label">${timeStr}</div>
                <div class="slot-content">${slotBody}</div>
            </div>`;
    }).join('');

    attachDragAndDropListeners();
}

function attachDragAndDropListeners() {
    const draggables = document.querySelectorAll('.draggable-task');
    const slots = document.querySelectorAll('.timetable-slot');

    draggables.forEach(elem => {
        elem.addEventListener('dragstart', (e) => {
            elem.classList.add('dragging');
            e.dataTransfer.setData('text/plain', JSON.stringify({
                itemId: elem.dataset.itemId,
                taskId: elem.dataset.taskId,
                subtaskId: elem.dataset.subtaskId,
                originalTime: elem.dataset.time,
                originalDate: state.selectedDate
            }));
        });

        elem.addEventListener('dragend', () => {
            elem.classList.remove('dragging');
        });
    });

    slots.forEach(slot => {
        slot.addEventListener('dragover', (e) => {
            e.preventDefault();
            slot.classList.add('drag-over');
        });

        slot.addEventListener('dragleave', () => {
            slot.classList.remove('drag-over');
        });

        slot.addEventListener('drop', async (e) => {
            e.preventDefault();
            slot.classList.remove('drag-over');

            const rawData = e.dataTransfer.getData('text/plain');
            if (!rawData) return;

            const dragData = JSON.parse(rawData);
            const targetTime = slot.dataset.time;
            const targetDate = slot.dataset.date;

            try {
                const res = await fetch('/api/validate-move', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        ...dragData,
                        targetTime,
                        targetDate,
                        startDate: state.selectedDate
                    })
                });

                const result = await res.json();
                if (result.valid) {
                    state.schedule.timetable = result.timetable;
                    renderTimetableGrid();
                    showToast("Task moved successfully!", "success");
                } else {
                    showToast(`⚠️ Conflict: ${result.reason}`, "danger");
                }
            } catch (err) {
                showToast("Error processing drag and drop move", "danger");
            }
        });
    });
}

// --- 3. WEEKLY WORKLOAD VIEW RENDERER ---
function renderWeeklyWorkload() {
    const container = document.getElementById('weeklyWorkloadContainer');
    if (!container) return;

    const allSchedItems = state.schedule?.timetable || [];
    const assignedDates = Array.from(new Set(allSchedItems.map(item => item.date).filter(Boolean))).sort();

    const parts = state.selectedDate.split('-');
    const startDateObj = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    const startDateStr = getLocalDateString(startDateObj);

    let minDateStr = startDateStr;
    let maxDateStr = startDateStr;

    if (assignedDates.length > 0) {
        if (assignedDates[0] < minDateStr) minDateStr = assignedDates[0];
        if (assignedDates[assignedDates.length - 1] > maxDateStr) maxDateStr = assignedDates[assignedDates.length - 1];
    }

    const minParts = minDateStr.split('-');
    const minDateObj = new Date(parseInt(minParts[0], 10), parseInt(minParts[1], 10) - 1, parseInt(minParts[2], 10));
    const maxParts = maxDateStr.split('-');
    const maxDateObj = new Date(parseInt(maxParts[0], 10), parseInt(maxParts[1], 10) - 1, parseInt(maxParts[2], 10));

    const diffTime = maxDateObj.getTime() - minDateObj.getTime();
    const diffDays = Math.round(diffTime / (1000 * 3600 * 24));
    const totalDays = Math.max(7, diffDays + 1);

    const daysList = [];
    for (let i = 0; i < totalDays; i++) {
        const d = new Date(minDateObj.getFullYear(), minDateObj.getMonth(), minDateObj.getDate() + i);
        const dateStr = getLocalDateString(d);
        const dayShort = d.toLocaleDateString('en-US', { weekday: 'short' });
        const dayFull = d.toLocaleDateString('en-US', { weekday: 'long' });
        daysList.push({ dateStr, dayShort, dayFull });
    }

    const overloadData = state.schedule?.overload || {};

    const defaultAvailHours = {
        "Monday": 6, "Tuesday": 7, "Wednesday": 6, "Thursday": 6, "Friday": 6, "Saturday": 8, "Sunday": 6
    };

    container.innerHTML = daysList.map(day => {
        const dayTasks = allSchedItems.filter(s => s.date === day.dateStr);
        const plannedMins = dayTasks.reduce((sum, t) => sum + (t.duration || 0), 0);
        const plannedHours = roundTo1(plannedMins / 60.0);

        const overloadInfo = overloadData[day.dateStr];
        const availHours = overloadInfo ? overloadInfo.availableHours : (defaultAvailHours[day.dayFull] || 6);
        const freeHours = Math.max(0, roundTo1(availHours - plannedHours));
        const isOverloaded = overloadInfo ? overloadInfo.isOverloaded : (plannedHours > availHours);
        const overloadHours = isOverloaded ? (overloadInfo ? overloadInfo.overloadHours : roundTo1(plannedHours - availHours)) : 0;

        const percentFill = availHours > 0
            ? Math.min(100, Math.round((plannedHours / availHours) * 100))
            : (plannedHours > 0 ? 100 : 0);

        return `
            <div class="col-md-6 col-lg-4">
                <div class="card border-0 shadow-sm h-100 ${isOverloaded ? 'border-danger' : ''} cursor-pointer hover-lift" onclick="selectDayFromWorkload('${day.dateStr}')">
                    <div class="card-body p-4">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            <h5 class="fw-bold mb-0 text-dark">${day.dayFull}</h5>
                            <span class="badge ${isOverloaded ? 'bg-danger' : 'bg-primary'}">${formatDateDisplay(day.dateStr)}</span>
                        </div>
                        <p class="small text-muted mb-3">${dayTasks.length} task${dayTasks.length === 1 ? '' : 's'} scheduled</p>

                        <div class="mb-3">
                            <div class="d-flex justify-content-between small fw-bold mb-1">
                                <span>Workload</span>
                                <span class="${isOverloaded ? 'text-danger' : 'text-primary'}">${plannedHours}h / ${availHours}h</span>
                            </div>
                            <div class="progress rounded-pill" style="height: 10px;">
                                <div class="progress-bar ${isOverloaded ? 'bg-danger' : 'bg-primary'}" style="width: ${percentFill}%"></div>
                            </div>
                        </div>

                        <div class="row g-2 text-center pt-2 border-top">
                            <div class="col-4">
                                <small class="text-muted d-block" style="font-size: 0.7rem;">Planned</small>
                                <strong class="text-dark" style="font-size: 0.85rem;">${plannedHours}h</strong>
                            </div>
                            <div class="col-4">
                                <small class="text-muted d-block" style="font-size: 0.7rem;">Free</small>
                                <strong class="text-success" style="font-size: 0.85rem;">${freeHours}h</strong>
                            </div>
                            <div class="col-4">
                                <small class="text-muted d-block" style="font-size: 0.7rem;">${isOverloaded ? 'Overload' : 'Available'}</small>
                                <strong class="${isOverloaded ? 'text-danger' : 'text-secondary'}" style="font-size: 0.85rem;">${isOverloaded ? overloadHours + 'h' : availHours + 'h'}</strong>
                            </div>
                        </div>
                    </div>
                </div>
            </div>`;
    }).join('');
}

function selectDayFromWorkload(dateStr) {
    state.selectedDate = dateStr;
    const picker = document.getElementById('timetableDatePicker');
    if (picker) picker.value = dateStr;
    switchToTab('timetable');
}

function roundTo1(num) {
    return Math.round(num * 10) / 10;
}

window.renderMatrixTimetable = renderMatrixTimetable;
window.renderTimetableGrid = renderTimetableGrid;
window.renderWeeklyWorkload = renderWeeklyWorkload;
window.toggleTimetableSubView = toggleTimetableSubView;
window.changeTimetableDate = changeTimetableDate;
window.setTimetableDateToday = setTimetableDateToday;
window.showFixedEventInfo = showFixedEventInfo;
window.selectDayFromWorkload = selectDayFromWorkload;

