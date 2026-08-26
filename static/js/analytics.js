// analytics.js - Accurate Live Completion & Productivity Analytics Controller

let statusDoughnutChartInstance = null;
let weeklyWorkloadChartInstance = null;
let currentPipelineFilter = 'all';
let cachedAnalyticsData = null;

async function renderAnalytics() {
    try {
        const res = await fetch('/api/analytics');
        if (!res.ok) throw new Error("Failed to load analytics");
        const data = await res.json();
        cachedAnalyticsData = data;

        // ── 1. TOP 4 HIGH-LEVEL STAT CARDS ─────────────────────────────
        const avgProgEl = document.getElementById('analyticsAvgProgress');
        const overallRateEl = document.getElementById('analyticsOverallRate');
        const plannedEl = document.getElementById('analyticsHoursPlanned');
        const totalTasksEl = document.getElementById('analyticsTotalTasksCount');
        const completedEl = document.getElementById('analyticsHoursCompleted');
        const compTasksEl = document.getElementById('analyticsCompletedTasksCount');
        const remEl = document.getElementById('analyticsHoursRemaining');
        const pendTasksEl = document.getElementById('analyticsPendingTasksCount');

        if (avgProgEl) avgProgEl.textContent = `${data.averageProgress || 0}%`;
        if (overallRateEl) overallRateEl.textContent = `${data.overallCompletionRate || 0}% overall hours done`;
        if (plannedEl) plannedEl.textContent = `${data.hoursPlanned || 0}h`;
        if (totalTasksEl) totalTasksEl.textContent = `${data.totalTasks || 0} tasks total`;
        if (completedEl) completedEl.textContent = `${data.hoursCompleted || 0}h`;
        if (compTasksEl) compTasksEl.textContent = `${data.completedTasks || 0} fully completed`;
        if (remEl) remEl.textContent = `${data.hoursRemaining || 0}h`;
        const activeCount = Math.max(0, (data.totalTasks || 0) - (data.completedTasks || 0));
        if (pendTasksEl) pendTasksEl.textContent = `${activeCount} active task${activeCount === 1 ? '' : 's'}`;

        // ── 2. TASK PORTION & STATUS DISTRIBUTION DOUGHNUT CHART ────────
        renderStatusDoughnutChart(data);

        // ── 3. 7-DAY SCHEDULED WORKLOAD VS FREE TIME BAR GRAPH ──────────
        renderWeeklyWorkloadChart(data);

        // ── 4. DEADLINE URGENCY & HEALTH RADAR ──────────────────────────
        renderDeadlineHorizon(data);

        // ── 5. CAPACITY & PRODUCTIVITY INSIGHTS ─────────────────────────
        const summary = data.productivitySummary || {};
        const mostProdEl = document.getElementById('prodMostProductive');
        const highWorkEl = document.getElementById('prodHighestWorkload');
        const freeTimeEl = document.getElementById('prodFreeTime');

        if (mostProdEl) mostProdEl.textContent = summary.mostProductiveDay || 'N/A';
        if (highWorkEl) highWorkEl.textContent = summary.highestWorkloadDay || 'N/A';
        if (freeTimeEl) freeTimeEl.textContent = `${summary.totalFreeTimeHours || 0}h`;

        // ── 6. TASK COMPLETION PIPELINE & PORTION TRACKER ────────────────
        renderTasksPipeline(data, currentPipelineFilter);

    } catch (err) {
        console.error("Error rendering analytics:", err);
    }
}

// ── RENDER DOUGHNUT CHART (PORTION & STATUS) ───────────────────────────
function renderStatusDoughnutChart(data) {
    const canvas = document.getElementById('analyticsStatusDoughnutChart');
    if (!canvas || typeof Chart === 'undefined') return;

    const counts = data.statusCounts || {
        completed: data.completedTasks || 0,
        in_progress: data.inProgressTasks || 0,
        not_started: data.notStartedTasks || 0,
        overdue: data.overdueTasks || 0
    };

    const labels = ['100% Completed', 'In Progress (Partially Done)', 'Going to Start (0%)', 'Overdue'];
    const values = [counts.completed, counts.in_progress, counts.not_started, counts.overdue];
    const colors = ['#10b981', '#3b82f6', '#94a3b8', '#ef4444'];

    if (statusDoughnutChartInstance) {
        statusDoughnutChartInstance.destroy();
    }

    const ctx = canvas.getContext('2d');
    statusDoughnutChartInstance = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: labels,
            datasets: [{
                data: values,
                backgroundColor: colors,
                borderWidth: 2,
                borderColor: '#ffffff',
                hoverOffset: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '68%',
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: function(context) {
                            const total = values.reduce((a, b) => a + b, 0);
                            const val = context.raw || 0;
                            const pct = total > 0 ? Math.round((val / total) * 100) : 0;
                            return ` ${context.label}: ${val} tasks (${pct}%)`;
                        }
                    }
                }
            }
        }
    });

    // Render Custom Legends
    const legendContainer = document.getElementById('analyticsStatusLegends');
    if (legendContainer) {
        legendContainer.innerHTML = `
            <div class="col-6">
                <div class="p-2 border rounded-3 bg-light d-flex align-items-center justify-content-between">
                    <div class="d-flex align-items-center gap-2">
                        <span class="rounded-circle" style="width:10px; height:10px; background:#10b981;"></span>
                        <small class="fw-semibold text-dark">Completed</small>
                    </div>
                    <span class="badge bg-success-subtle text-success fw-bold">${counts.completed}</span>
                </div>
            </div>
            <div class="col-6">
                <div class="p-2 border rounded-3 bg-light d-flex align-items-center justify-content-between">
                    <div class="d-flex align-items-center gap-2">
                        <span class="rounded-circle" style="width:10px; height:10px; background:#3b82f6;"></span>
                        <small class="fw-semibold text-dark">In Progress</small>
                    </div>
                    <span class="badge bg-primary-subtle text-primary fw-bold">${counts.in_progress}</span>
                </div>
            </div>
            <div class="col-6">
                <div class="p-2 border rounded-3 bg-light d-flex align-items-center justify-content-between">
                    <div class="d-flex align-items-center gap-2">
                        <span class="rounded-circle" style="width:10px; height:10px; background:#94a3b8;"></span>
                        <small class="fw-semibold text-dark">Going to Start</small>
                    </div>
                    <span class="badge bg-secondary-subtle text-secondary fw-bold">${counts.not_started}</span>
                </div>
            </div>
            <div class="col-6">
                <div class="p-2 border rounded-3 bg-light d-flex align-items-center justify-content-between">
                    <div class="d-flex align-items-center gap-2">
                        <span class="rounded-circle" style="width:10px; height:10px; background:#ef4444;"></span>
                        <small class="fw-semibold text-dark">Overdue</small>
                    </div>
                    <span class="badge bg-danger-subtle text-danger fw-bold">${counts.overdue}</span>
                </div>
            </div>
        `;
    }
}

// ── RENDER 7-DAY WORKLOAD VS FREE TIME BAR GRAPH ───────────────────────
function renderWeeklyWorkloadChart(data) {
    const canvas = document.getElementById('analyticsWeeklyWorkloadChart');
    if (!canvas || typeof Chart === 'undefined') return;

    const daily = data.dailyAnalytics || [];
    const labels = daily.map(d => `${d.dayName.slice(0, 3)} (${formatDateDisplay(d.date)})`);
    const scheduledHours = daily.map(d => d.scheduledHours);
    const freeHours = daily.map(d => d.freeHours);

    if (weeklyWorkloadChartInstance) {
        weeklyWorkloadChartInstance.destroy();
    }

    const ctx = canvas.getContext('2d');
    weeklyWorkloadChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [
                {
                    label: 'Scheduled Tasks (Hours)',
                    data: scheduledHours,
                    backgroundColor: '#6366f1',
                    borderRadius: 6,
                    maxBarThickness: 32
                },
                {
                    label: 'Available Free Capacity (Hours)',
                    data: freeHours,
                    backgroundColor: '#10b981',
                    borderRadius: 6,
                    maxBarThickness: 32
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                x: {
                    grid: { display: false }
                },
                y: {
                    beginAtZero: true,
                    title: { display: true, text: 'Hours' },
                    grid: { color: '#f1f5f9' }
                }
            },
            plugins: {
                legend: {
                    position: 'top',
                    labels: { usePointStyle: true, boxWidth: 8, font: { weight: '600', size: 11 } }
                },
                tooltip: {
                    callbacks: {
                        afterBody: function(context) {
                            const index = context[0].dataIndex;
                            const d = daily[index];
                            if (d) {
                                return `Scheduled: ${d.scheduledHours}h\nFree Capacity: ${d.freeHours}h\nTotal Capacity: ${d.availableHours}h\nUtilization: ${d.utilizationPercent}%\nTasks Scheduled: ${d.taskCount}`;
                            }
                            return '';
                        }
                    }
                }
            }
        }
    });
}

// ── RENDER DEADLINE HORIZON & HEALTH RADAR ─────────────────────────────
function renderDeadlineHorizon(data) {
    const container = document.getElementById('analyticsDeadlineHorizonContainer');
    if (!container) return;

    const b = data.deadlineBuckets || {
        overdue: 0,
        due_today: 0,
        due_1_3_days: 0,
        due_this_week: 0,
        due_later: 0,
        no_deadline: 0
    };

    const total = (data.totalTasks || 0);

    const items = [
        { label: '🚨 Overdue (Immediate Action Required)', count: b.overdue, color: 'bg-danger', textCls: 'text-danger' },
        { label: '⏰ Due Today', count: b.due_today, color: 'bg-warning', textCls: 'text-warning text-dark' },
        { label: '⚡ Due in 1–3 Days (Urgent Horizon)', count: b.due_1_3_days, color: 'bg-primary', textCls: 'text-primary' },
        { label: '📅 Due This Week', count: b.due_this_week, color: 'bg-info', textCls: 'text-info' },
        { label: '🗓️ Due Later (Upcoming Weeks)', count: b.due_later, color: 'bg-success', textCls: 'text-success' },
        { label: '♾️ Flexible (No Deadline Set)', count: b.no_deadline, color: 'bg-secondary', textCls: 'text-muted' }
    ];

    container.innerHTML = `
        <div class="vstack gap-3">
            ${items.map(it => {
                const pct = total > 0 ? Math.round((it.count / total) * 100) : 0;
                return `
                    <div>
                        <div class="d-flex justify-content-between align-items-center mb-1">
                            <span class="small fw-bold text-dark">${it.label}</span>
                            <span class="badge ${it.count > 0 ? (it.color.replace('bg-', 'bg-') + '-subtle ' + it.textCls) : 'bg-light text-muted'} fw-bold border">
                                ${it.count} task${it.count === 1 ? '' : 's'} (${pct}%)
                            </span>
                        </div>
                        <div class="progress rounded-pill" style="height: 6px;">
                            <div class="progress-bar ${it.color}" style="width: ${pct}%"></div>
                        </div>
                    </div>
                `;
            }).join('')}
        </div>
    `;
}

// ── MULTI-CRITERIA SMART SORTING FOR TASKS PIPELINE ──────────────────
let currentPipelineSort = 'smart'; // 'smart' | 'progress' | 'priority' | 'deadline' | 'title'
let currentSortDirection = 'asc';

function sortPipelineTasks(tasks, sortBy = 'smart') {
    const todayStr = getLocalDateString(new Date());
    const prioWeight = { 'high': 3, 'medium': 2, 'low': 1 };

    return [...tasks].sort((a, b) => {
        // RULE 1: Completed tasks (100% or completed status) ALWAYS sink to the bottom
        const aDone = (a.status === 'completed' || a.progressPercent === 100);
        const bDone = (b.status === 'completed' || b.progressPercent === 100);
        if (aDone !== bDone) {
            return aDone ? 1 : -1;
        }

        // If both are completed, sort by most recent completion or largest duration
        if (aDone && bDone) {
            if (a.completedAt && b.completedAt) {
                return b.completedAt.localeCompare(a.completedAt);
            }
            return (b.completedDuration || 0) - (a.completedDuration || 0);
        }

        // Specific Column Sort overrides:
        if (sortBy === 'progress') {
            const diff = (b.progressPercent || 0) - (a.progressPercent || 0);
            if (diff !== 0) return diff;
        } else if (sortBy === 'priority') {
            const aP = prioWeight[(a.priority || 'medium').toLowerCase()] || 2;
            const bP = prioWeight[(b.priority || 'medium').toLowerCase()] || 2;
            if (aP !== bP) return bP - aP;
        } else if (sortBy === 'deadline') {
            if (a.deadline && b.deadline) {
                if (a.deadline !== b.deadline) return a.deadline.localeCompare(b.deadline);
            } else if (a.deadline && !b.deadline) return -1;
            else if (!a.deadline && b.deadline) return 1;
        } else if (sortBy === 'title') {
            const diff = (a.title || '').localeCompare(b.title || '');
            if (diff !== 0) return diff;
        }

        // DEFAULT 'smart' MULTI-CRITERIA COMBINED SORT:
        // 1. Overdue tasks first (Immediate action required)
        const aOverdue = a.deadline && a.deadline < todayStr;
        const bOverdue = b.deadline && b.deadline < todayStr;
        if (aOverdue !== bOverdue) {
            return aOverdue ? -1 : 1;
        }

        // 2. Priority: High > Medium > Low
        const aP = prioWeight[(a.priority || 'medium').toLowerCase()] || 2;
        const bP = prioWeight[(b.priority || 'medium').toLowerCase()] || 2;
        if (aP !== bP) {
            return bP - aP;
        }

        // 3. Due Date: Earliest deadline first (tasks with deadline before no deadline)
        if (a.deadline && b.deadline) {
            if (a.deadline !== b.deadline) return a.deadline.localeCompare(b.deadline);
        } else if (a.deadline && !b.deadline) {
            return -1;
        } else if (!a.deadline && b.deadline) {
            return 1;
        }

        // 4. Completion Progress: Higher in-progress % first (tasks close to completion prioritized)
        const aPct = a.progressPercent || 0;
        const bPct = b.progressPercent || 0;
        if (aPct !== bPct) {
            return bPct - aPct;
        }

        return (a.title || '').localeCompare(b.title || '');
    });
}

function setPipelineSort(sortCriterion) {
    if (currentPipelineSort === sortCriterion) {
        currentPipelineSort = 'smart'; // toggle back to smart
    } else {
        currentPipelineSort = sortCriterion;
    }

    // Update table header icons
    const icons = ['title', 'priority', 'progress', 'deadline'];
    icons.forEach(k => {
        const el = document.getElementById(`sortIcon_${k}`);
        if (el) {
            if (currentPipelineSort === k) {
                el.className = 'fa-solid fa-arrow-down-short-wide ms-1 text-primary';
            } else {
                el.className = 'fa-solid fa-sort ms-1 opacity-50';
            }
        }
    });

    const badge = document.getElementById('analyticsSortBadge');
    if (badge) {
        const labels = {
            'smart': 'Sorted: Progress + Priority + Due Date (Completed at bottom)',
            'progress': 'Sorted by: Portion Completed (High to Low, Completed at bottom)',
            'priority': 'Sorted by: Priority (High to Low, Completed at bottom)',
            'deadline': 'Sorted by: Due Date (Earliest first, Completed at bottom)',
            'title': 'Sorted by: Task Name (A-Z, Completed at bottom)'
        };
        badge.innerHTML = `<i class="fa-solid fa-arrow-down-short-wide me-1"></i> ${labels[currentPipelineSort] || labels['smart']}`;
    }

    if (cachedAnalyticsData) {
        renderTasksPipeline(cachedAnalyticsData, currentPipelineFilter);
    }
}

// ── RENDER TASK PIPELINE & PORTION TRACKER ─────────────────────────────
function renderTasksPipeline(data, filter = 'all') {
    const tbody = document.getElementById('analyticsTasksPipelineTableBody');
    if (!tbody) return;

    const allTasks = data.allTasksAnalysis || [];
    const pipeline = data.tasksPipeline || { goingToStart: [], goingToComplete: [], completed: [] };

    // Update Pill counts
    const pillAll = document.getElementById('analyticsPillAllCount');
    const pillStart = document.getElementById('analyticsPillStartCount');
    const pillProgress = document.getElementById('analyticsPillProgressCount');
    const pillDone = document.getElementById('analyticsPillDoneCount');

    if (pillAll) pillAll.textContent = allTasks.length;
    if (pillStart) pillStart.textContent = pipeline.goingToStart.length;
    if (pillProgress) pillProgress.textContent = pipeline.goingToComplete.length;
    if (pillDone) pillDone.textContent = pipeline.completed.length;

    let displayList = allTasks;
    if (filter === 'goingToStart') displayList = pipeline.goingToStart;
    else if (filter === 'goingToComplete') displayList = pipeline.goingToComplete;
    else if (filter === 'completed') displayList = pipeline.completed;

    // Apply multi-criteria smart sorting
    displayList = sortPipelineTasks(displayList, currentPipelineSort);

    if (displayList.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" class="text-center text-muted py-4">
                    <i class="fa-solid fa-inbox fs-3 mb-2 d-block opacity-50"></i>
                    No tasks found in this pipeline view.
                </td>
            </tr>`;
        return;
    }

    const todayStr = getLocalDateString(new Date());

    tbody.innerHTML = displayList.map(t => {
        const pct = t.progressPercent || 0;
        const est = t.estimatedDuration || 60;
        const done = t.completedDuration || 0;
        const rem = t.remainingDuration || 0;

        let statusBadge = '';
        if (t.status === 'completed' || pct === 100) {
            statusBadge = '<span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill px-2 py-1"><i class="fa-solid fa-check me-1"></i> Completed (100%)</span>';
        } else if (t.status === 'in_progress' || pct > 0) {
            statusBadge = '<span class="badge bg-primary-subtle text-primary border border-primary-subtle rounded-pill px-2 py-1"><i class="fa-solid fa-spinner fa-spin-pulse me-1"></i> In Progress</span>';
        } else if (t.status === 'overdue') {
            statusBadge = '<span class="badge bg-danger text-white rounded-pill px-2 py-1"><i class="fa-solid fa-triangle-exclamation me-1"></i> Overdue</span>';
        } else {
            statusBadge = '<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle rounded-pill px-2 py-1"><i class="fa-solid fa-play me-1"></i> Going to Start</span>';
        }

        // Scheduled Start Slot
        let slotHtml = '<span class="text-muted small"><i class="fa-solid fa-calendar-xmark me-1"></i> Unscheduled</span>';
        if (t.status === 'completed' || pct === 100) {
            slotHtml = '<span class="text-success small fw-semibold"><i class="fa-solid fa-circle-check me-1"></i> Finished</span>';
        } else if (t.nextSlot) {
            const isToday = t.nextSlot.date === todayStr;
            slotHtml = `
                <div>
                    <span class="badge ${isToday ? 'bg-primary' : 'bg-light text-dark border'} fw-bold font-monospace">
                        ${isToday ? 'Today ' : formatDateDisplay(t.nextSlot.date) + ' '}${t.nextSlot.startTime}–${t.nextSlot.endTime}
                    </span>
                </div>
            `;
        }

        // Deadline
        let deadlineHtml = '<span class="text-muted small">No deadline</span>';
        if (t.deadline) {
            const isPast = t.deadline < todayStr && t.status !== 'completed';
            const isToday = t.deadline === todayStr;
            deadlineHtml = `
                <span class="badge ${isPast ? 'bg-danger text-white' : isToday ? 'bg-warning text-dark' : 'bg-light text-dark border'}">
                    <i class="fa-regular fa-calendar me-1"></i> ${formatDateDisplay(t.deadline)}
                </span>
            `;
        }

        return `
            <tr class="${(t.status === 'completed' || pct === 100) ? 'opacity-75 bg-light-subtle' : ''}">
                <td class="ps-4">
                    <div class="fw-bold ${pct === 100 ? 'text-muted text-decoration-line-through' : 'text-dark'} cursor-pointer hover-text-primary" onclick="openTaskDetailModal('${t.id}')">${t.title}</div>
                    <div class="d-flex align-items-center gap-2 mt-1">
                        <span class="badge bg-secondary badge-category-${(t.category||'').toLowerCase()} fs-8">${t.category}</span>
                        ${statusBadge}
                    </div>
                </td>
                <td>
                    <span class="badge bg-${t.priority === 'high' ? 'danger' : t.priority === 'medium' ? 'warning text-dark' : 'success'} text-capitalize">
                        ${t.priority}
                    </span>
                </td>
                <td style="min-width: 180px;">
                    <div class="d-flex justify-content-between align-items-center small fw-bold mb-1">
                        <span>${done}m / ${est}m done</span>
                        <span class="${pct === 100 ? 'text-success' : 'text-primary'}">${pct}%</span>
                    </div>
                    <div class="progress rounded-pill" style="height: 6px;">
                        <div class="progress-bar ${pct === 100 ? 'bg-success' : 'bg-primary'}" style="width: ${pct}%"></div>
                    </div>
                </td>
                <td>${slotHtml}</td>
                <td>${deadlineHtml}</td>
                <td class="pe-4 text-end">
                    <button class="btn btn-sm btn-outline-primary rounded-pill px-3 fw-semibold" onclick="openTaskDetailModal('${t.id}')">
                        View / Edit
                    </button>
                </td>
            </tr>
        `;
    }).join('');
}

function filterAnalyticsPipeline(filterKey) {
    currentPipelineFilter = filterKey;

    const group = document.getElementById('analyticsPipelineFilterGroup');
    if (group) {
        group.querySelectorAll('button').forEach(btn => {
            btn.classList.remove('btn-primary', 'active', 'fw-bold');
            btn.classList.add('btn-light', 'text-secondary', 'fw-semibold');
        });
    }

    const activeBtnMap = {
        'all': 'btnPipeAll',
        'goingToStart': 'btnPipeStart',
        'goingToComplete': 'btnPipeProgress',
        'completed': 'btnPipeDone'
    };

    const targetBtn = document.getElementById(activeBtnMap[filterKey]);
    if (targetBtn) {
        targetBtn.classList.remove('btn-light', 'text-secondary', 'fw-semibold');
        targetBtn.classList.add('btn-primary', 'active', 'fw-bold');
    }

    if (cachedAnalyticsData) {
        renderTasksPipeline(cachedAnalyticsData, filterKey);
    }
}

// Global window bindings
window.renderAnalytics = renderAnalytics;
window.filterAnalyticsPipeline = filterAnalyticsPipeline;
window.setPipelineSort = setPipelineSort;

