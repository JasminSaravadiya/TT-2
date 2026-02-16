import os
import json
import re
from io import BytesIO
from flask import Flask, request, jsonify, render_template, send_file
from flask_sqlalchemy import SQLAlchemy
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, Border, Side, PatternFill
from openpyxl.utils import get_column_letter

app = Flask(__name__)
basedir = os.path.abspath(os.path.dirname(__file__))
app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///' + os.path.join(basedir, 'master_timetable.db')
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False

db = SQLAlchemy(app)

# --- Models ---
class TimetableConfig(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    key = db.Column(db.String(20), unique=True, default='master_layout')
    value = db.Column(db.Text, nullable=False)

class Allocation(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    branch_name = db.Column(db.String(100))
    sem_name = db.Column(db.String(100))
    day_name = db.Column(db.String(100))
    time_slot_name = db.Column(db.String(100))
    subject = db.Column(db.String(100))
    faculty = db.Column(db.String(100))
    room = db.Column(db.String(50))
    batch = db.Column(db.String(50), nullable=True)
    duration = db.Column(db.Integer, default=1)

    def to_dict(self):
        return {
            'id': self.id,
            'branch_name': self.branch_name, 'sem_name': self.sem_name,
            'day_name': self.day_name, 'time_slot_name': self.time_slot_name,
            'subject': self.subject, 'faculty': self.faculty,
            'room': self.room, 'batch': self.batch, 'duration': self.duration
        }

# --- Routes ---
@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/layout', methods=['GET', 'POST'])
def handle_layout():
    if request.method == 'POST':
        new_layout = request.json
        config = TimetableConfig.query.filter_by(key='master_layout').first()
        if not config:
            config = TimetableConfig(value=json.dumps(new_layout))
            db.session.add(config)
        else:
            config.value = json.dumps(new_layout)
        db.session.commit()
        return jsonify({"message": "Layout saved"}), 200
    
    config = TimetableConfig.query.filter_by(key='master_layout').first()
    if not config:
        default_layout = {
            "days": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
            "time_slots": [{"name": "10:30-11:30", "type": "slot"}],
            "branches": [{"name": "ME (CE)", "sems": ["SEM 1"]}]
        }
        config = TimetableConfig(value=json.dumps(default_layout))
        db.session.add(config)
        db.session.commit()
    return jsonify(json.loads(config.value))

@app.route('/api/allocations', methods=['GET', 'POST', 'DELETE'])
def handle_allocations():
    if request.method == 'GET':
        return jsonify([a.to_dict() for a in Allocation.query.all()])

    if request.method == 'DELETE':
        db.session.query(Allocation).delete()
        db.session.commit()
        return jsonify({"message": "Cleared"}), 200

    if request.method == 'POST':
        return save_allocation(request.json)

@app.route('/api/allocations/<int:id>', methods=['PUT', 'DELETE'])
def handle_single_allocation(id):
    alloc = Allocation.query.get(id)
    if not alloc:
        return jsonify({"error": "Not found"}), 404
        
    if request.method == 'DELETE':
        db.session.delete(alloc)
        db.session.commit()
        return jsonify({"message": "Deleted"}), 200
        
    if request.method == 'PUT':
        return save_allocation(request.json, existing_id=id)

def save_allocation(data, existing_id=None):
    duration = int(data.get('duration', 1))
    
    # 1. Faculty Check
    fac_query = Allocation.query.filter_by(
        day_name=data['day_name'], 
        time_slot_name=data['time_slot_name'], 
        faculty=data['faculty']
    )
    if existing_id: fac_query = fac_query.filter(Allocation.id != existing_id)
    if fac_query.first(): return jsonify({"error": f"Faculty {data['faculty']} is busy!"}), 409

    # 2. Room Check
    room_query = Allocation.query.filter_by(
        day_name=data['day_name'], 
        time_slot_name=data['time_slot_name'], 
        room=data['room']
    )
    if existing_id: room_query = room_query.filter(Allocation.id != existing_id)
    if room_query.first(): return jsonify({"error": f"Room {data['room']} is occupied!"}), 409

    # 3. Save
    if existing_id:
        alloc = Allocation.query.get(existing_id)
        alloc.branch_name = data['branch_name']
        alloc.sem_name = data['sem_name']
        alloc.day_name = data['day_name']
        alloc.time_slot_name = data['time_slot_name']
        alloc.subject = data['subject']
        alloc.faculty = data['faculty']
        alloc.room = data['room']
        alloc.batch = data.get('batch', '')
        alloc.duration = duration
        db.session.commit()
        return jsonify(alloc.to_dict()), 200
    else:
        new_alloc = Allocation(
            branch_name=data['branch_name'], sem_name=data['sem_name'],
            day_name=data['day_name'], time_slot_name=data['time_slot_name'],
            subject=data['subject'], faculty=data['faculty'],
            room=data['room'], batch=data.get('batch', ''), duration=duration
        )
        db.session.add(new_alloc)
        db.session.commit()
        return jsonify(new_alloc.to_dict()), 201

# --- EXCEL EXPORT (FIXED FOR SPLIT ROWS) ---

@app.route('/api/export/excel/<type>/<value>')
def export_excel(type, value):
    config = TimetableConfig.query.filter_by(key='master_layout').first()
    layout = json.loads(config.value)
    days = layout.get('days', [])
    time_slots = layout.get('time_slots', [])
    
    wb = Workbook()
    ws = wb.active
    ws.title = "Timetable"

    # Styles
    font_title = Font(size=14, bold=True, name='Calibri')
    font_sub = Font(size=12, bold=True, name='Calibri')
    font_bold = Font(bold=True)
    center = Alignment(horizontal='center', vertical='center', wrap_text=True)
    left_align = Alignment(horizontal='left', vertical='center', wrap_text=True)
    border = Border(left=Side(style='thin'), right=Side(style='thin'), top=Side(style='thin'), bottom=Side(style='thin'))
    
    query = Allocation.query
    allocations = []
    
    header_title = ""
    specific_info_row = "" 

    if type == 'faculty':
        query = query.filter(Allocation.faculty.ilike(value)) 
        header_title = "Faculty - Time table"
        specific_info_row = f"Name of Faculty : {value}"
    elif type == 'room':
        query = query.filter(Allocation.room.ilike(value)) 
        header_title = f"{value} - Lab-Timetable"
        specific_info_row = "Lab Assistant Name: ________________"
    else: 
        b, s = None, None
        if '_' in value:
            b, s = value.split('_', 1)
        else:
            match = re.search(r'^(.*)\s+(Sem.*|SEM.*)$', value, re.IGNORECASE)
            if match:
                b = match.group(1).strip()
                s = match.group(2).strip()
            else:
                 return jsonify({"error": "Could not parse Branch/Sem."}), 400

        query = query.filter(Allocation.branch_name.ilike(b), Allocation.sem_name.ilike(s))
        header_title = f"Class Timetable: {b} - {s}"
        specific_info_row = f"Class Coordinator: ________________"

    allocations = query.all()

    # Headers (Rows 1-4)
    ws.merge_cells('A1:H1')
    ws['A1'] = "Gujarat Technological University"
    ws['A1'].font = font_title
    ws['A1'].alignment = center

    ws.merge_cells('A2:H2')
    ws['A2'] = "SCHOOL OF ENGINEERING AND TECHNOLOGY"
    ws['A2'].font = font_sub
    ws['A2'].alignment = center

    ws.merge_cells('A3:H3')
    ws['A3'] = header_title
    ws['A3'].font = font_bold
    ws['A3'].alignment = center
    
    ws.merge_cells('A4:H4')
    ws['A4'] = specific_info_row
    ws['A4'].font = font_bold
    ws['A4'].alignment = left_align
    
    # Table Header (Row 5)
    headers = ["Lecture No.", "Time"] + days
    ws.append(headers)
    for cell in ws[5]:
        cell.font = font_bold
        cell.alignment = center
        cell.border = border
        cell.fill = PatternFill(start_color="FFFFFF", end_color="FFFFFF", fill_type="solid")

    # --- GRID LOGIC ---
    lecture_count = 1
    current_row = 6 # Start after headers

    for slot in time_slots:
        # 1. Gather all allocations for this slot organized by Day
        # We need to know the MAX depth (e.g., if Monday has 3 batches, depth is 3)
        slot_data = {} # { 'Monday': [alloc1, alloc2], 'Tuesday': [] }
        max_depth = 1

        for day in days:
            if slot['type'] == 'break':
                slot_data[day] = ["RECESS"]
            else:
                day_allocs = [a for a in allocations if a.day_name == day and a.time_slot_name == slot['name']]
                slot_data[day] = day_allocs
                if len(day_allocs) > max_depth:
                    max_depth = len(day_allocs)

        # 2. Write the Rows (Split rows based on max_depth)
        start_row_idx = current_row

        for i in range(max_depth):
            row_cells = []

            # Col 1: Lecture No
            if i == 0:
                if slot['type'] == 'break': row_cells.append("")
                else: row_cells.append(lecture_count)
            else:
                row_cells.append("") # Placeholder for merge

            # Col 2: Time
            if i == 0:
                row_cells.append(slot['name'])
            else:
                row_cells.append("") # Placeholder for merge

            # Col 3+: Days
            for day in days:
                items = slot_data[day]
                
                # Check if we have an item for this "sub-row" index (i)
                if slot['type'] == 'break':
                    if i == 0: row_cells.append("RECESS")
                    else: row_cells.append("") # Will be merged
                elif i < len(items):
                    alloc = items[i]
                    # Format text
                    cell_text = ""
                    if type == 'faculty':
                        cell_text = f"{alloc.subject} ({alloc.room})\n{alloc.sem_name} {alloc.branch_name}"
                    elif type == 'room':
                        cell_text = f"{alloc.subject} ({alloc.sem_name} {alloc.branch_name})\n{alloc.faculty}"
                    else:
                        cell_text = f"{alloc.subject} ({alloc.faculty})\n{alloc.room}"
                    
                    if alloc.batch: cell_text = f"[{alloc.batch}] {cell_text}"
                    
                    row_cells.append(cell_text)
                else:
                    row_cells.append("") # Empty cell

            ws.append(row_cells)
            current_row += 1

        # 3. Apply Merging Logic (The "Combine Row" feature)
        
        # Merge Lec & Time Vertically
        if max_depth > 1:
            ws.merge_cells(start_row=start_row_idx, start_column=1, end_row=start_row_idx + max_depth - 1, end_column=1)
            ws.merge_cells(start_row=start_row_idx, start_column=2, end_row=start_row_idx + max_depth - 1, end_column=2)

        # Merge Day Columns
        for d_idx, day in enumerate(days):
            col_idx = 3 + d_idx
            items = slot_data[day]

            if slot['type'] == 'break':
                # Always merge RECESS vertically
                if max_depth > 1:
                    ws.merge_cells(start_row=start_row_idx, start_column=col_idx, end_row=start_row_idx + max_depth - 1, end_column=col_idx)
            
            elif len(items) <= 1:
                 # If 0 items (Empty) OR 1 item (Lecture/Single Batch) -> Merge full height
                 # This aligns single items to the center of the expanded row
                 if max_depth > 1:
                     ws.merge_cells(start_row=start_row_idx, start_column=col_idx, end_row=start_row_idx + max_depth - 1, end_column=col_idx)
            
            # If len(items) > 1 (Multiple Batches), we DO NOT merge. They stay as separate split rows.

        if slot['type'] != 'break':
            lecture_count += 1

    # 4. Final Styles (Borders and Alignment)
    for row in ws.iter_rows(min_row=6, max_row=ws.max_row):
        for cell in row:
            cell.alignment = center
            cell.border = border
            if cell.value == "RECESS": cell.font = Font(bold=True)

    ws.column_dimensions['A'].width = 10
    ws.column_dimensions['B'].width = 15
    for i in range(3, 3+len(days)): ws.column_dimensions[get_column_letter(i)].width = 25

    output = BytesIO()
    wb.save(output)
    output.seek(0)
    filename = f"{value}_Timetable.xlsx"
    return send_file(output, download_name=filename, as_attachment=True, mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")

if __name__ == '__main__':
    with app.app_context():
        db.create_all()
    app.run(debug=True, port=5000)