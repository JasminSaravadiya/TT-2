let layout = { days: [], time_slots: [], branches: [] };
let allocations = [];
const modal = new bootstrap.Modal(document.getElementById('classModal'));

document.addEventListener('DOMContentLoaded', async () => {
    await loadData();
    renderTable();
});

async function loadData() {
    try {
        const [lRes, aRes] = await Promise.all([
            fetch('/api/layout'),
            fetch('/api/allocations')
        ]);
        layout = await lRes.json();
        allocations = await aRes.json();
    } catch (err) { console.error(err); }
}

function renderTable() {
    const table = document.getElementById('master-grid');
    table.innerHTML = '';
    if (!layout.branches || !layout.days) return;

    // Headers
    const r1 = table.insertRow();
    const r2 = table.insertRow();
    r1.innerHTML = '<th rowspan="2" colspan="2" style="background:#333; color:white;">Time / Day</th>';

    layout.branches.forEach((branch, bIdx) => {
        const th = document.createElement('th');
        th.className = 'branch-header';
        th.colSpan = branch.sems.length;
        th.innerHTML = `
            <div class="d-flex justify-content-between mb-1">
                <small onclick="actions.deleteBranch(${bIdx})" style="cursor:pointer; color:red;"><i class="fa fa-trash"></i></small>
                <small onclick="actions.addSemPrompt(${bIdx})" style="cursor:pointer; color:blue;"><i class="fa fa-plus"></i> Sem</small>
            </div>
            <div contenteditable="true" onblur="actions.updateBranch(${bIdx}, this.innerText)">${branch.name}</div>
        `;
        r1.appendChild(th);
        branch.sems.forEach((sem, sIdx) => {
            const subTh = document.createElement('th');
            subTh.className = 'sem-header';
            subTh.innerHTML = `<span contenteditable="true" onblur="actions.updateSem(${bIdx}, ${sIdx}, this.innerText)">${sem}</span> <i class="fa fa-times text-muted" style="cursor:pointer; font-size:0.7em" onclick="actions.deleteSem(${bIdx}, ${sIdx})"></i>`;
            r2.appendChild(subTh);
        });
    });

    // Body
    layout.days.forEach((day, dIdx) => {
        let firstSlot = true;
        layout.time_slots.forEach((slot, tIdx) => {
            const tr = table.insertRow();
            if (firstSlot) {
                const th = document.createElement('th');
                th.rowSpan = layout.time_slots.length;
                th.className = 'day-header';
                th.innerHTML = `${day} <br> <i class="fa fa-trash text-white-50" style="cursor:pointer" onclick="actions.deleteDay(${dIdx})"></i>`;
                tr.appendChild(th);
                firstSlot = false;
            }
            
            const timeTh = document.createElement('th');
            timeTh.className = slot.type === 'break' ? 'break-row' : 'time-header';
            timeTh.innerHTML = slot.type === 'break' ? 'BREAK' : `
                <div contenteditable="true" onblur="actions.updateSlot(${tIdx}, this.innerText)">${slot.name}</div>
                <i class="fa fa-trash text-danger" style="font-size:0.7em; cursor:pointer;" onclick="actions.deleteSlot(${tIdx})"></i>
            `;
            tr.appendChild(timeTh);

            if (slot.type === 'break') {
                const td = tr.insertCell();
                td.colSpan = getTotalSems();
                td.className = 'break-row';
                td.innerText = "--- BREAK ---";
            } else {
                layout.branches.forEach(branch => {
                    branch.sems.forEach(sem => {
                        const cellAllocations = allocations.filter(a => 
                            a.day_name === day && 
                            a.time_slot_name === slot.name && 
                            a.branch_name === branch.name && 
                            a.sem_name === sem
                        );

                        const td = tr.insertCell();
                        td.className = 'slot-cell';
                        const container = document.createElement('div');
                        container.className = 'batch-container';

                        cellAllocations.forEach(alloc => {
                            const card = document.createElement('div');
                            card.className = 'class-card';
                            if(alloc.batch) card.style.borderLeftColor = '#fd7e14';

                            card.innerHTML = `
                                <strong>${alloc.subject}</strong>
                                <small>${alloc.faculty}</small>
                                <small>${alloc.room} ${alloc.batch ? `(${alloc.batch})` : ''}</small>
                                <div class="card-controls">
                                    <button class="btn-card btn-edit" onclick="actions.editClass(${alloc.id}, event)"><i class="fa fa-pencil"></i></button>
                                    <button class="btn-card btn-del" onclick="actions.deleteSingleClass(${alloc.id}, event)"><i class="fa fa-trash"></i></button>
                                </div>
                            `;
                            if(alloc.duration > 1) {
                                td.rowSpan = calculateRowSpan(tIdx, alloc.duration);
                                card.style.minHeight = '100%';
                            }
                            container.appendChild(card);
                        });

                        td.appendChild(container);
                        const addOverlay = document.createElement('div');
                        addOverlay.className = 'add-overlay';
                        addOverlay.innerHTML = '<i class="fa fa-plus"></i>';
                        addOverlay.onclick = (e) => {
                            actions.openModal(branch.name, sem, day, slot.name);
                        };
                        td.appendChild(addOverlay);
                    });
                });
            }
        });
    });
}

function getTotalSems() { return layout.branches.reduce((sum, b) => sum + b.sems.length, 0); }
function calculateRowSpan(startIdx, duration) {
    let count = 0, found = 0;
    for(let i=startIdx; i<layout.time_slots.length; i++){
        count++;
        if(layout.time_slots[i].type === 'slot') found++;
        if(found >= duration) break;
    }
    return count;
}

const actions = {
    async syncLayout() {
        await fetch('/api/layout', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(layout) });
        renderTable();
    },
    addBranch() { const name = prompt("Name:"); if(name){ layout.branches.push({ name, sems: ['Sem 1'] }); this.syncLayout(); }},
    addSemPrompt(bIdx) { layout.branches[bIdx].sems.push("New Sem"); this.syncLayout(); },
    addDay() { const name = prompt("Day:"); if(name){ layout.days.push(name); this.syncLayout(); }},
    addTimeSlot() { const name = prompt("Time:"); if(name){ layout.time_slots.push({ name, type: 'slot' }); this.syncLayout(); }},
    addBreak() { layout.time_slots.push({ name: 'Break', type: 'break' }); this.syncLayout(); },
    deleteBranch(idx) { if(confirm("Del?")) { layout.branches.splice(idx, 1); this.syncLayout(); }},
    deleteSem(bIdx, sIdx) { if(confirm("Del?")) { layout.branches[bIdx].sems.splice(sIdx, 1); this.syncLayout(); }},
    deleteDay(idx) { if(confirm("Del?")) { layout.days.splice(idx, 1); this.syncLayout(); }},
    deleteSlot(idx) { if(confirm("Del?")) { layout.time_slots.splice(idx, 1); this.syncLayout(); }},
    async resetAll() { if(confirm("Reset All?")) { await fetch('/api/allocations', { method: 'DELETE' }); layout.days=[]; layout.time_slots=[]; layout.branches=[]; this.syncLayout(); }},
    updateBranch(idx, val) { layout.branches[idx].name = val; this.syncLayout(); },
    updateSem(bIdx, sIdx, val) { layout.branches[bIdx].sems[sIdx] = val; this.syncLayout(); },
    updateSlot(idx, val) { layout.time_slots[idx].name = val; this.syncLayout(); },

    openModal(branch, sem, day, time) {
        document.getElementById('modalTitle').innerText = "Schedule Session";
        document.getElementById('p-id').value = ""; 
        document.getElementById('p-branch').value = branch;
        document.getElementById('p-sem').value = sem;
        document.getElementById('p-day').value = day;
        document.getElementById('p-time').value = time;
        document.getElementById('classForm').reset();
        document.getElementById('p-branch').value = branch; 
        document.getElementById('p-sem').value = sem;
        document.getElementById('p-day').value = day;
        document.getElementById('p-time').value = time;
        document.getElementById('modal-alert').classList.add('d-none');
        modal.show();
    },

    editClass(id, event) {
        event.stopPropagation();
        const alloc = allocations.find(a => a.id === id);
        if(!alloc) return;
        document.getElementById('modalTitle').innerText = "Edit Session";
        document.getElementById('p-id').value = alloc.id;
        document.getElementById('p-branch').value = alloc.branch_name;
        document.getElementById('p-sem').value = alloc.sem_name;
        document.getElementById('p-day').value = alloc.day_name;
        document.getElementById('p-time').value = alloc.time_slot_name;
        document.getElementById('p-subject').value = alloc.subject;
        document.getElementById('p-faculty').value = alloc.faculty;
        document.getElementById('p-room').value = alloc.room;
        document.getElementById('p-batch').value = alloc.batch || "";
        document.getElementById('p-duration').value = alloc.duration;
        document.getElementById('modal-alert').classList.add('d-none');
        modal.show();
    },

    async saveClass() {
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
        let url = id ? `/api/allocations/${id}` : '/api/allocations';
        let method = id ? 'PUT' : 'POST';
        try {
            const res = await fetch(url, { method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload) });
            const data = await res.json();
            if(res.ok) { 
                modal.hide(); 
                const refreshRes = await fetch('/api/allocations');
                allocations = await refreshRes.json();
                renderTable(); 
            } else { 
                const al = document.getElementById('modal-alert'); 
                al.innerText = data.error; 
                al.classList.remove('d-none'); 
            }
        } catch(e) { console.error(e); }
    },

    async deleteSingleClass(id, event) {
        event.stopPropagation();
        if(!confirm("Remove?")) return;
        await fetch(`/api/allocations/${id}`, { method: 'DELETE' });
        const res = await fetch('/api/allocations');
        allocations = await res.json();
        renderTable();
    },

    export(type) {
        let value = prompt(type === 'faculty' ? "Faculty Name:" : (type === 'room' ? "Room No:" : "Format: 'Branch Sem'"));
        if(value) window.location.href = `/api/export/excel/${type}/${value}`;
    }
};