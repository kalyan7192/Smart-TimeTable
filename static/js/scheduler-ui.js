// scheduler-ui.js - What-If Simulator & Rescheduling Handlers

function openWhatIfModal() {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    const deadlineInput = document.getElementById('simDeadlineInput');
    if (deadlineInput) {
        deadlineInput.value = getLocalDateString(d);
    }
    
    const container = document.getElementById('whatIfResultContainer');
    if (container) {
        container.classList.add('d-none');
        container.innerHTML = '';
    }
    
    const modalEl = document.getElementById('whatIfModal');
    if (modalEl) {
        openModal(modalEl.id);
    }
}

async function runWhatIfSimulation() {
    const titleInput = document.getElementById('simTitleInput');
    const durationInput = document.getElementById('simDurationInput');
    const priorityInput = document.getElementById('simPriorityInput');
    const deadlineInput = document.getElementById('simDeadlineInput');

    const title = titleInput ? titleInput.value.trim() : '';
    const duration = parseInt(durationInput ? durationInput.value : 60) || 60;
    const priority = priorityInput ? priorityInput.value : 'medium';
    const deadline = deadlineInput ? deadlineInput.value : '';

    if (!title || !deadline) {
        showToast("Please specify task title and deadline", "warning");
        return;
    }

    const simTask = {
        _id: 'sim_task_new',
        title: title,
        estimatedDuration: duration,
        remainingDuration: duration,
        priority: priority,
        deadline: deadline,
        category: 'Project',
        allowSplit: true
    };

    const container = document.getElementById('whatIfResultContainer');
    if (container) {
        container.classList.remove('d-none');
        container.innerHTML = `<div class="text-center py-4"><i class="fa-solid fa-circle-notch fa-spin text-warning fs-3 mb-2"></i><p class="mb-0">Simulating schedule placement...</p></div>`;
    }

    try {
        const sysTime = (typeof getClientSystemDateTime === 'function') ? getClientSystemDateTime() : { iso: new Date().toISOString(), date: state.selectedDate };
        const res = await fetch('/api/what-if', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ task: simTask, startDate: state.selectedDate || sysTime.date, clientNow: sysTime.iso })
        });
        const data = await res.json();

        if (container) {
            if (data.fits) {
                container.innerHTML = `
                    <div class="alert alert-success border-success shadow-sm rounded-3 p-4 mb-3">
                        <h5 class="fw-bold mb-2"><i class="fa-solid fa-circle-check me-2"></i> ${data.message}</h5>
                        <p class="mb-2">The task can be scheduled into existing available time gaps (${data.scheduledMinutes}/${data.requiredMinutes} mins scheduled).</p>
                        <div class="d-flex gap-2 mt-3">
                            <button class="btn btn-success btn-sm rounded-pill fw-bold" onclick="applyWhatIfTask('${title.replace(/'/g, "\\'")}', ${duration}, '${priority}', '${deadline}')">
                                <i class="fa-solid fa-check me-1"></i> Apply & Add Task
                            </button>
                        </div>
                    </div>`;
            } else {
                container.innerHTML = `
                    <div class="alert alert-warning border-warning shadow-sm rounded-3 p-4 mb-3">
                        <h5 class="fw-bold mb-2"><i class="fa-solid fa-triangle-exclamation me-2"></i> ${data.message}</h5>
                        <p class="mb-3">Insufficient free gaps to fit <strong>${title}</strong> (${duration} mins) before deadline ${formatDateDisplay(deadline)}.</p>
                        
                        <h6 class="fw-bold text-dark mb-2">Recommended Suggestions:</h6>
                        <div class="vstack gap-2">
                            ${(data.suggestions || []).map(s => `
                                <div class="p-3 bg-white rounded-3 border">
                                    <div class="d-flex justify-content-between align-items-center mb-1">
                                        <strong class="text-primary">Option ${s.option}: ${s.title}</strong>
                                        <span class="badge bg-light text-dark border">Recommendation</span>
                                    </div>
                                    <small class="text-muted">${s.description}</small>
                                </div>
                            `).join('')}
                        </div>
                    </div>`;
            }
        }
    } catch (err) {
        showToast("Error running simulation", "danger");
    }
}

async function applyWhatIfTask(title, duration, priority, deadline) {
    try {
        const res = await fetch('/api/tasks', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                title,
                estimatedDuration: duration,
                priority,
                deadline,
                category: 'Project',
                allowSplit: true
            })
        });
        if (res.ok) {
            showToast(`Task '${title}' added and timetable updated!`, "success");
            const modalEl = document.getElementById('whatIfModal');
            closeModal(modalEl.id);
            await triggerTimetableGeneration();
        }
    } catch (err) {
        showToast("Error adding simulated task", "danger");
    }
}

// --- "DIDN'T COMPLETE" RESCHEDULING ---
function openRescheduleModal(taskId, taskTitle, remainingDuration) {
    const idInput = document.getElementById('rescheduleTaskId');
    const titleEl = document.getElementById('rescheduleTaskTitle');
    const remInput = document.getElementById('rescheduleRemainingInput');

    if (idInput) idInput.value = taskId;
    if (titleEl) titleEl.textContent = taskTitle;
    if (remInput) remInput.value = remainingDuration || 30;

    const modalEl = document.getElementById('rescheduleModal');
    if (modalEl) {
        openModal(modalEl.id);
    }
}

async function submitReschedule() {
    const taskId = document.getElementById('rescheduleTaskId').value;
    const remainingDuration = parseInt(document.getElementById('rescheduleRemainingInput').value) || 30;

    try {
        const res = await fetch(`/api/tasks/${taskId}/reschedule`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ remainingDuration })
        });
        const data = await res.json();

        if (data.success) {
            showToast(data.message, "success");
            const modalEl = document.getElementById('rescheduleModal');
            closeModal(modalEl.id);
            await loadAllData();
        }
    } catch (err) {
        showToast("Error submitting reschedule", "danger");
    }
}

// Bind globally to window
window.openWhatIfModal = openWhatIfModal;
window.runWhatIfSimulation = runWhatIfSimulation;
window.applyWhatIfTask = applyWhatIfTask;
window.openRescheduleModal = openRescheduleModal;
window.submitReschedule = submitReschedule;
