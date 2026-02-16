let layout = { days: [], time_slots: [], branches: [] };
let allocations = [];
const modal = new bootstrap.Modal(document.getElementById('classModal'));

// --- History & State Management ---
let historyStack = [];
let redoStack = [];
const MAX_HISTORY = 20;

const historyManager = {
    saveState() {
        const state = JSON.stringify({ layout, allocations });
        if (historyStack.length === 0 || historyStack[historyStack.length - 1] !== state) {
            historyStack.push(state);
            if (historyStack.length > MAX_HISTORY) historyStack.shift();
            redoStack = []; 
            this.updateButtons();
        }
    },
    undo() {
        if (historyStack.length <= 1) return;
        redoStack.push(historyStack.pop());
        const prev = JSON.parse(historyStack[historyStack.length - 1]);
        layout = prev.layout; allocations = prev.allocations;
        this.applyAndSync();
    },
    redo() {
        if (redoStack.length === 0) return;
        const next = redoStack.pop();
        historyStack.push(next);
        const parsed = JSON.parse(next);
        layout = parsed.layout; allocations = parsed.allocations;
        this.applyAndSync();
    },
    async applyAndSync() {
        await fetch('/api/layout', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(layout) });
        renderTable();
        this.updateButtons();
    },
    updateButtons() {
        const uBtn = document.getElementById('btn-undo');
        const rBtn = document.getElementById('btn-redo');
        if(uBtn) uBtn.disabled = historyStack.length <= 1;
        if(rBtn) rBtn.disabled = redoStack.length === 0;
    }
};

// --- Core Actions ---
const actions = {
    async syncLayout() {
        historyManager.saveState();
        await fetch('/api/layout', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(layout) });
        renderTable();
    },

    // Add Methods
    addBranch() { const n = prompt("Branch Name:"); if(n){ layout.branches.push({ name: n, sems: ['Sem 1'] }); this.syncLayout(); }},
    addSemPrompt(i) { layout.branches[i].sems.push("New Sem"); this.syncLayout(); },
    addDay() { const n = prompt("Day Name:"); if(n){ layout.days.push(n); this.syncLayout(); }},
    addTimeSlot() { const n = prompt("Time Slot:"); if(n){ layout.time_slots.push({ name: n, type: 'slot' }); this.syncLayout(); }},
    addBreak() { layout.time_slots.push({ name: 'Break', type: 'break' }); this.syncLayout(); },
    
    // Delete Methods
    deleteBranch(i) { if(confirm("Delete Branch?")){ layout.branches.splice(i, 1); this.syncLayout(); }},
    deleteDay(i) { if(confirm("Delete Day?")){ layout.days.splice(i, 1); this.syncLayout(); }},
    deleteSlot(i) { if(confirm("Delete Slot?")){ layout.time_slots.splice(i, 1); this.syncLayout(); }},
    deleteSem(bI, sI) { if(confirm("Delete Sem?")){ layout.branches[bI].sems.splice(sI, 1); this.syncLayout(); }},

    // Inline Update Methods
    updateBranch(i, v) { layout.branches[i].name = v; this.syncLayout(); },
    updateSem(bI, sI, v) { layout.branches[bI].sems[sI] = v; this.syncLayout(); },
    updateDay(i, v) { layout.days[i] = v; this.syncLayout(); },
    updateSlot(i, v) { layout.time_slots[i].name = v; this.syncLayout(); },

    // Modal Actions
    openModal(branch, sem, day, time) {
        document.getElementById('classForm').reset();
        document.getElementById('p-id').value = "";
        document.getElementById('p-branch').value = branch;
        document.getElementById('p-sem').value = sem;
        document.getElementById('p-day').value = day;
        document.getElementById('p-time').value = time;
        modal.show();
    },

    editClass(id, e) {
        e.stopPropagation();
        const a = allocations.find(x => x.id === id);
        if(!a) return;
        document.getElementById('p-id').value = a.id;
        document.getElementById('p-subject').value = a.subject;
        document.getElementById('p-faculty').value = a.faculty;
        document.getElementById('p-room').value = a.room;
        document.getElementById('p-batch').value = a.batch || "";
        document.getElementById('p-duration').value = a.duration;
        modal.show();
    },

    async saveClass() {
        historyManager.saveState();
        const id = document.getElementById('p-id').value;
        const payload = {
            branch_name: document.getElementById('p-branch').value,
            sem_name: document.getElementById('p-sem').value,
            day_name: document.getElementById('p-day').value,
            time_slot_name: document.getElementById('p-time').value,
            subject: document.getElementById('p-subject').value,
            faculty: document.getElementById('p-faculty').value,
            room: document.getElementById('p-room').value,
            batch: document.getElementById('p-batch').value,
            duration: document.getElementById('p-duration').value
        };
        const url = id ? `/api/allocations/${id}` : '/api/allocations';
        const res = await fetch(url, { method: id ? 'PUT' : 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload) });
        if(res.ok) { 
            modal.hide(); 
            const refresh = await fetch('/api/allocations');
            allocations = await refresh.json();
            renderTable(); 
        }
    },

    async deleteSingleClass(id, e) {
        e.stopPropagation(); if(!confirm("Remove?")) return;
        historyManager.saveState();
        await fetch(`/api/allocations/${id}`, { method: 'DELETE' });
        const res = await fetch('/api/allocations');
        allocations = await res.json();
        renderTable();
    },

    async resetAll() {
        if(confirm("Reset everything?")){
            historyManager.saveState();
            await fetch('/api/allocations', { method: 'DELETE' });
            layout = { days: [], time_slots: [], branches: [] };
            this.syncLayout();
        }
    },

    export(t) {
        let v = prompt("Enter Name:");
        if(v) window.location.href = `/api/export/excel/${t}/${v}`;
    }
};

// --- Grid Rendering Logic ---
function renderTable() {
    const table = document.getElementById('master-grid');
    table.innerHTML = '';
    if (!layout.branches.length || !layout.days.length) return;

    const r1 = table.insertRow(), r2 = table.insertRow();
    r1.innerHTML = `<th rowspan="2" colspan="2" style="background:#011627; color:white; vertical-align:middle;">Time / Day</th>`;

    layout.branches.forEach((b, bIdx) => {
        const th = document.createElement('th'); th.className = 'branch-header'; th.colSpan = b.sems.length;
        th.innerHTML = `
            <div class="d-flex justify-content-between mb-1">
                <i class="fa fa-trash text-danger" onclick="actions.deleteBranch(${bIdx})" style="cursor:pointer; font-size:10px"></i>
                <small onclick="actions.addSemPrompt(${bIdx})" style="cursor:pointer; color:var(--primary); font-weight:bold;">+ SEM</small>
            </div>
            <div contenteditable="true" onblur="actions.updateBranch(${bIdx}, this.innerText)">${b.name}</div>
        `;
        r1.appendChild(th);
        b.sems.forEach((s, sIdx) => {
            const sth = document.createElement('th'); sth.className = 'sem-header';
            sth.innerHTML = `<span contenteditable="true" onblur="actions.updateSem(${bIdx}, ${sIdx}, this.innerText)">${s}</span> <i class="fa fa-times text-muted" style="cursor:pointer; font-size:0.7em" onclick="actions.deleteSem(${bIdx}, ${sIdx})"></i>`;
            r2.appendChild(sth);
        });
    });

    layout.days.forEach((day, dIdx) => {
        layout.time_slots.forEach((slot, tIdx) => {
            const tr = table.insertRow();
            if (tIdx === 0) {
                const dth = document.createElement('th'); dth.rowSpan = layout.time_slots.length;
                dth.className = 'day-header';
                dth.innerHTML = `
                    <div contenteditable="true" onblur="actions.updateDay(${dIdx}, this.innerText)">${day}</div>
                    <i class="fa fa-trash text-white-50 mt-2" style="cursor:pointer; font-size:0.7rem" onclick="actions.deleteDay(${dIdx})"></i>
                `;
                tr.appendChild(dth);
            }
            const tth = document.createElement('th');
            tth.className = slot.type === 'break' ? 'break-row' : 'time-header';
            tth.innerHTML = slot.type === 'break' ? 'BREAK' : `
                <div contenteditable="true" onblur="actions.updateSlot(${tIdx}, this.innerText)">${slot.name}</div>
                <i class="fa fa-trash text-danger" style="font-size:0.7em; cursor:pointer;" onclick="actions.deleteSlot(${tIdx})"></i>
            `;
            tr.appendChild(tth);

            if (slot.type === 'break') {
                const td = tr.insertCell(); td.colSpan = layout.branches.reduce((sum, b) => sum + b.sems.length, 0);
                td.className = 'break-row'; td.innerText = "--- BREAK ---";
            } else {
                layout.branches.forEach(b => {
                    b.sems.forEach(s => {
                        const cell = tr.insertCell(); cell.className = 'slot-cell';
                        const container = document.createElement('div'); container.className = 'batch-container';
                        allocations.filter(a => a.day_name === day && a.time_slot_name === slot.name && a.branch_name === b.name && a.sem_name === s)
                        .forEach(a => {
                            const card = document.createElement('div'); card.className = 'class-card';
                            card.innerHTML = `
                                <div class="card-controls">
                                    <button class="btn-card btn-edit" onclick="actions.editClass(${a.id}, event)"><i class="fa fa-pencil"></i></button>
                                    <button class="btn-card btn-del" onclick="actions.deleteSingleClass(${a.id}, event)"><i class="fa fa-trash"></i></button>
                                </div>
                                <strong>${a.subject}</strong>
                                <small><i class="fa-regular fa-user"></i> ${a.faculty}</small>
                                <small><i class="fa-regular fa-building"></i> ${a.room} ${a.batch ? `<span class="badge bg-secondary ms-1">${a.batch}</span>` : ''}</small>
                            `;
                            container.appendChild(card);
                        });
                        cell.appendChild(container);
                        const add = document.createElement('div'); add.className = 'add-overlay';
                        add.innerHTML = '<i class="fa fa-plus"></i> Add';
                        add.onclick = () => actions.openModal(b.name, s, day, slot.name);
                        cell.appendChild(add);
                    });
                });
            }
        });
    });
}

async function loadData() {
    try {
        const [l, a] = await Promise.all([fetch('/api/layout'), fetch('/api/allocations')]);
        layout = await l.json(); allocations = await a.json();
        historyStack = [JSON.stringify({ layout, allocations })];
        renderTable(); historyManager.updateButtons();
    } catch(err) { console.error(err); }
}

document.addEventListener('DOMContentLoaded', loadData);
document.addEventListener('keydown', e => {
    if(e.ctrlKey && e.key === 'z') { e.preventDefault(); historyManager.undo(); }
    if(e.ctrlKey && e.key === 'y') { e.preventDefault(); historyManager.redo(); }
});