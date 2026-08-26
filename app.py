import os
import copy
from datetime import datetime, date, timedelta
from bson import ObjectId
from flask import Flask, render_template, request, jsonify, make_response
from flask_cors import CORS
from database import db
from scheduler import IntelligentScheduler

app = Flask(__name__, static_folder="static", template_folder="templates")
app.secret_key = os.environ.get("SECRET_KEY", "smarttimetable_secret_190507_key")
CORS(app)
scheduler = IntelligentScheduler()

APP_PASSWORD = os.environ.get("APP_PASSWORD", "190507")

@app.after_request
def add_cors_headers(response):
    response.headers['Access-Control-Allow-Origin'] = '*'
    response.headers['Access-Control-Allow-Headers'] = 'Content-Type,Authorization'
    response.headers['Access-Control-Allow-Methods'] = 'GET,PUT,POST,DELETE,OPTIONS'
    return response

@app.route("/api/auth/login", methods=["POST"])
def auth_login():
    data = request.json or {}
    pwd = str(data.get("password", "")).strip()
    if pwd == APP_PASSWORD:
        return jsonify({"success": True, "message": "Authenticated successfully"})
    return jsonify({"success": False, "error": "Incorrect password. Please try again."}), 401

@app.route("/api/auth/status", methods=["GET"])
def auth_status():
    return jsonify({"success": True, "authRequired": True})

def fmt_doc(doc):
    if not doc:
        return None
    d = dict(doc)
    d["id"] = str(d.get("_id", d.get("id", "")))
    if "_id" in d:
        d["_id"] = str(d["_id"])
    return d

def get_current_system_datetime(req_data=None, req_args=None):
    """
    Extracts client system datetime if provided, else falls back to server local datetime.now().
    Ensures scheduling respects the user's current device clock (e.g. 14:00) rather than placing tasks in morning past hours.
    """
    now_str = None
    if req_data and isinstance(req_data, dict):
        now_str = req_data.get("clientNow") or req_data.get("currentDateTime") or req_data.get("clientTime")
    if not now_str and req_args:
        now_str = req_args.get("clientNow") or req_args.get("currentDateTime") or req_args.get("clientTime")
    
    if now_str:
        try:
            cleaned = str(now_str).replace("Z", "").split(".")[0]
            if "T" in cleaned:
                return datetime.fromisoformat(cleaned)
            elif " " in cleaned:
                return datetime.strptime(cleaned, "%Y-%m-%d %H:%M:%S")
            elif len(cleaned) == 10 and "-" in cleaned:
                return datetime.combine(datetime.strptime(cleaned, "%Y-%m-%d").date(), datetime.now().time())
        except Exception as e:
            print(f"[get_current_system_datetime] Error parsing client time '{now_str}': {e}")
    
    return datetime.now()

def find_task_by_id(task_id):
    """
    Helper function (Part 2.1):
    1. Tries finding by string ID
    2. If fails, tries with ObjectId if valid 24-char hex
    3. Returns (task_doc, filter_query) or (None, None)
    """
    if not task_id:
        return None, None

    # Try string match
    doc = db.tasks.find_one({"_id": task_id})
    if doc:
        return doc, {"_id": task_id}

    # Try ObjectId if valid 24-char hex
    if ObjectId.is_valid(task_id):
        try:
            oid = ObjectId(task_id)
            doc = db.tasks.find_one({"_id": oid})
            if doc:
                return doc, {"_id": oid}
        except Exception:
            pass

    # Try 'id' field fallback
    doc = db.tasks.find_one({"id": task_id})
    if doc:
        return doc, {"id": task_id}

    return None, None

def find_event_by_id(event_id):
    if not event_id:
        return None, None
    doc = db.fixed_events.find_one({"_id": event_id})
    if doc:
        return doc, {"_id": event_id}
    if ObjectId.is_valid(event_id):
        try:
            oid = ObjectId(event_id)
            doc = db.fixed_events.find_one({"_id": oid})
            if doc:
                return doc, {"_id": oid}
        except Exception:
            pass
    doc = db.fixed_events.find_one({"id": event_id})
    if doc:
        return doc, {"id": event_id}
    return None, None

@app.route("/")
def index():
    return render_template("index.html")

def _invalidate_schedule_cache():
    try:
        db.schedules.delete_many({})
    except Exception as e:
        print("Error invalidating schedule cache:", e)

def cleanup_expired_completed_tasks(expiry_hours=72):
    """
    Automatically deletes tasks that are 100% completed after 72 hours.
    Preserves subtasks and tasks that are not yet 100% complete.
    """
    now = datetime.now()
    cutoff_time = now - timedelta(hours=expiry_hours)
    
    all_tasks = list(db.tasks.find())
    deleted_count = 0

    for t in all_tasks:
        if t.get("completed") and not t.get("isRecurring"):
            completed_at_str = t.get("completedAt")
            t_id = t.get("_id") or t.get("id")
            filter_q = {"_id": t.get("_id")} if t.get("_id") else {"id": t.get("id")}
            
            if not completed_at_str:
                # Backfill for legacy tasks
                completed_at_str = t.get("createdAt") or now.isoformat()
                try:
                    db.tasks.update_one(filter_q, {"$set": {"completedAt": completed_at_str}})
                except Exception:
                    pass

            try:
                comp_dt = datetime.fromisoformat(completed_at_str)
                if comp_dt <= cutoff_time:
                    db.tasks.delete_one(filter_q)
                    deleted_count += 1
            except Exception as e:
                print(f"Error checking task expiry for {t_id}:", e)

    if deleted_count > 0:
        _invalidate_schedule_cache()
        print(f"[Auto-Cleanup] Deleted {deleted_count} completed task(s) older than {expiry_hours} hours.")

# --- TASKS REST API ---
@app.route("/api/tasks", methods=["GET", "POST"])
def tasks_api():
    cleanup_expired_completed_tasks(72)

    if request.method == "POST":
        data = request.json or {}
        if not data.get("title"):
            return jsonify({"error": "Title is required"}), 400

        current_time = get_current_system_datetime(data)

        subtasks = []
        raw_subtasks = data.get("subtasks", [])
        for idx, st in enumerate(raw_subtasks):
            subtasks.append({
                "id": st.get("id") or f"sub_{idx+1}_{int(current_time.timestamp())}",
                "title": st.get("title", f"Subtask {idx+1}"),
                "duration": int(st.get("duration", 30)),
                "order": int(st.get("order", idx+1)),
                "completed": bool(st.get("completed", False))
            })

        if subtasks:
            est_dur = sum(s["duration"] for s in subtasks)
            rem_dur = sum(s["duration"] for s in subtasks if not s.get("completed", False))
            is_completed = len(subtasks) > 0 and all(s.get("completed", False) for s in subtasks)
        else:
            est_dur = int(data.get("estimatedDuration", 60))
            rem_dur = int(data.get("remainingDuration", est_dur))
            is_completed = bool(data.get("completed", False)) or rem_dur == 0

        raw_deadline = data.get("deadline")
        deadline_val = raw_deadline.strip() if (isinstance(raw_deadline, str) and raw_deadline.strip()) else None

        # Recurring task properties
        is_recurring = bool(data.get("isRecurring", False))
        recurring_type = data.get("recurringType") or (data.get("recurrence") or {}).get("type") or "weekly_days"
        recurring_days = data.get("recurringDays") or (data.get("recurrence") or {}).get("daysOfWeek") or []
        if isinstance(recurring_days, str):
            recurring_days = [x.strip() for x in recurring_days.replace(";", ",").split(",") if x.strip()]
        recurring_month_day = data.get("recurringMonthDay") or (data.get("recurrence") or {}).get("monthDay")
        if recurring_month_day is not None and str(recurring_month_day).strip():
            try:
                recurring_month_day = int(recurring_month_day)
            except Exception:
                recurring_month_day = 1
        else:
            recurring_month_day = None

        recurrence = data.get("recurrence") or {
            "type": recurring_type,
            "daysOfWeek": recurring_days,
            "monthDay": recurring_month_day,
            "startDate": data.get("recurrenceStartDate"),
            "endDate": data.get("recurrenceEndDate")
        }

        task = {
            "title": data["title"].strip(),
            "description": data.get("description", "").strip(),
            "category": data.get("category", "General"),
            "priority": data.get("priority", "medium").lower(),
            "deadline": deadline_val,
            "estimatedDuration": est_dur,
            "remainingDuration": rem_dur,
            "allowSplit": bool(data.get("allowSplit", True)),
            "specificTiming": bool(data.get("specificTiming", False)),
            "specificDate": data.get("specificDate") if (bool(data.get("specificTiming")) and not is_recurring) else (data.get("specificDate") if bool(data.get("specificTiming")) else None),
            "specificStartTime": data.get("specificStartTime") if bool(data.get("specificTiming")) else None,
            "isRecurring": is_recurring,
            "recurringType": recurring_type,
            "recurringDays": recurring_days,
            "recurringMonthDay": recurring_month_day,
            "recurrence": recurrence,
            "completed": is_completed,
            "completedAt": current_time.isoformat() if is_completed else None,
            "subtasks": subtasks,
            "createdAt": current_time.isoformat()
        }

        res = db.tasks.insert_one(task)
        inserted_id = str(getattr(res, "inserted_id", res))
        _invalidate_schedule_cache()
        return jsonify({"success": True, "id": inserted_id, "message": "Task created successfully"}), 201

    tasks_list = [fmt_doc(t) for t in db.tasks.find()]
    return jsonify(tasks_list)

@app.route("/api/tasks/<task_id>", methods=["GET", "PUT", "DELETE"])
def task_detail_api(task_id):
    existing, filter_q = find_task_by_id(task_id)
    if not existing:
        return jsonify({"error": "Task not found"}), 404

    if request.method == "DELETE":
        db.tasks.delete_one(filter_q)
        _invalidate_schedule_cache()
        return jsonify({"success": True, "message": "Task deleted successfully"})

    if request.method == "PUT":
        data = request.json or {}
        update_fields = {}
        
        for k in ["title", "description", "category", "priority", "allowSplit", "specificTiming", "specificDate", "specificStartTime", "isRecurring", "recurringType", "recurringDays", "recurringMonthDay", "recurrence"]:
            if k in data:
                update_fields[k] = data[k]


        if "deadline" in data:
            raw_d = data["deadline"]
            update_fields["deadline"] = raw_d.strip() if (isinstance(raw_d, str) and raw_d.strip()) else None

        if "estimatedDuration" in data:
            new_est = int(data["estimatedDuration"])
            update_fields["estimatedDuration"] = new_est
            if "remainingDuration" in data:
                update_fields["remainingDuration"] = int(data["remainingDuration"])
            else:
                update_fields["remainingDuration"] = new_est
        elif "remainingDuration" in data:
            update_fields["remainingDuration"] = int(data["remainingDuration"])

        subtasks = None
        if "subtasks" in data:
            raw_subtasks = data["subtasks"]
            subtasks = []
            for idx, st in enumerate(raw_subtasks):
                subtasks.append({
                    "id": st.get("id") or f"sub_{idx+1}_{int(datetime.now().timestamp())}",
                    "title": st.get("title", f"Subtask {idx+1}"),
                    "duration": int(st.get("duration", 30)),
                    "order": int(st.get("order", idx+1)),
                    "completed": bool(st.get("completed", False))
                })
            update_fields["subtasks"] = subtasks
            update_fields["estimatedDuration"] = sum(s["duration"] for s in subtasks)
            update_fields["remainingDuration"] = sum(s["duration"] for s in subtasks if not s.get("completed", False))

        # Check 100% completion status
        current_rem = update_fields.get("remainingDuration", existing.get("remainingDuration", 0))
        if subtasks is not None:
            all_sub_done = len(subtasks) > 0 and all(s.get("completed", False) for s in subtasks)
            is_full_done = all_sub_done or current_rem == 0
        elif "completed" in data:
            is_full_done = bool(data["completed"])
        else:
            is_full_done = current_rem == 0

        update_fields["completed"] = is_full_done
        if is_full_done:
            update_fields["remainingDuration"] = 0
            if not existing.get("completedAt"):
                update_fields["completedAt"] = datetime.now().isoformat()
        else:
            update_fields["completedAt"] = None

        db.tasks.update_one(filter_q, {"$set": update_fields})
        _invalidate_schedule_cache()
        updated, _ = find_task_by_id(task_id)
        return jsonify({"success": True, "task": fmt_doc(updated)})

    return jsonify(fmt_doc(existing))




@app.route("/api/tasks/<task_id>/reschedule", methods=["POST"])
def reschedule_task_api(task_id):
    data = request.json or {}
    remaining_dur = int(data.get("remainingDuration", 30))

    existing, filter_q = find_task_by_id(task_id)
    if not existing:
        return jsonify({"error": "Task not found"}), 404

    db.tasks.update_one(filter_q, {
        "$set": {
            "completed": False,
            "remainingDuration": remaining_dur
        }
    })
    _invalidate_schedule_cache()

    tasks = db.tasks.find({"completed": False})
    events = db.fixed_events.find()
    availability = db.availability.find()
    holidays = db.holidays.find()
    weekly_off_days = _get_weekly_off_days()
    date_overrides = db.date_availability.find()
    start_date = date.today().strftime("%Y-%m-%d")

    sched_res = scheduler.generate(tasks, events, availability, start_date, 14,
                                   holidays=holidays, weekly_off_days=weekly_off_days,
                                   date_overrides=date_overrides)


    db.schedules.delete_many({"startDate": start_date})
    db.schedules.insert_one({
        "startDate": start_date,
        "days": 14,
        "timetable": sched_res["timetable"],
        "overload": sched_res["overload"],
        "risks": sched_res["risks"],
        "generatedAt": datetime.now().isoformat()
    })

    return jsonify({
        "success": True,
        "message": f"Task '{existing.get('title')}' remaining {remaining_dur} mins queued for rescheduling.",
        "schedule": sched_res
    })


# --- FIXED EVENTS API ---
@app.route("/api/fixed-events", methods=["GET", "POST"])
def fixed_events_api():
    if request.method == "POST":
        data = request.json or {}
        if not data.get("title") or not data.get("startTime") or not data.get("endTime"):
            return jsonify({"error": "Title, Start Time, and End Time are required"}), 400

        applies_to = data.get("appliesTo")
        if not applies_to:
            applies_to = data.get("recurringDays", ["working_day"])
        if isinstance(applies_to, str):
            applies_to = [applies_to]

        event = {
            "title": data["title"].strip(),
            "startTime": data["startTime"],
            "endTime": data["endTime"],
            "category": data.get("category", "General"),
            "date": data.get("date"),
            "appliesTo": applies_to,
            "recurringDays": applies_to,
            "createdAt": datetime.now().isoformat()
        }

        res = db.fixed_events.insert_one(event)
        inserted_id = str(getattr(res, "inserted_id", res))
        _invalidate_schedule_cache()
        return jsonify({"success": True, "id": inserted_id, "message": "Fixed event created"}), 201

    events_list = [fmt_doc(e) for e in db.fixed_events.find()]
    return jsonify(events_list)

@app.route("/api/fixed-events/<event_id>", methods=["GET", "PUT", "DELETE"])
def fixed_event_detail_api(event_id):
    existing, filter_q = find_event_by_id(event_id)
    if not existing:
        return jsonify({"error": "Event not found"}), 404

    if request.method == "DELETE":
        db.fixed_events.delete_one(filter_q)
        _invalidate_schedule_cache()
        return jsonify({"success": True, "message": "Fixed event deleted"})

    if request.method == "PUT":
        data = request.json or {}
        update_fields = {}
        for k in ["title", "startTime", "endTime", "category", "date", "recurringDays", "appliesTo"]:
            if k in data:
                update_fields[k] = data[k]
        if "appliesTo" in data and "recurringDays" not in data:
            update_fields["recurringDays"] = data["appliesTo"]
        elif "recurringDays" in data and "appliesTo" not in data:
            update_fields["appliesTo"] = data["recurringDays"]

        db.fixed_events.update_one(filter_q, {"$set": update_fields})
        _invalidate_schedule_cache()
        updated, _ = find_event_by_id(event_id)
        return jsonify({"success": True, "event": fmt_doc(updated)})

    return jsonify(fmt_doc(existing))

# --- AVAILABILITY API ---
@app.route("/api/availability", methods=["GET", "POST"])
def availability_api():
    if request.method == "POST":
        data = request.json or []
        if isinstance(data, dict):
            data = [data]
        for item in data:
            day_name = item.get("day")
            if day_name:
                raw_slots = item.get("slots", [])
                clean_slots = []
                for s in raw_slots:
                    st = s.get("start")
                    et = s.get("end")
                    if st and et and et > st:
                        clean_slots.append({"start": st, "end": et})
                clean_slots.sort(key=lambda s: s["start"])
                db.availability.update_one(
                    {"day": day_name},
                    {"$set": {"day": day_name, "slots": clean_slots}},
                    upsert=True
                )
        _invalidate_schedule_cache()
        return jsonify({"success": True, "message": "Availability updated successfully"})

    avail_list = [fmt_doc(a) for a in db.availability.find()]
    if not avail_list:
        default_avail = [
            {
                "day": "Working Day",
                "slots": [
                    {"start": "06:00", "end": "08:00"},
                    {"start": "16:00", "end": "18:00"},
                    {"start": "20:00", "end": "22:00"}
                ]
            },
            {
                "day": "Holiday",
                "slots": [
                    {"start": "09:00", "end": "13:00"},
                    {"start": "15:00", "end": "18:00"}
                ]
            }
        ]
        for d in default_avail:
            db.availability.update_one({"day": d["day"]}, {"$set": d}, upsert=True)
        avail_list = [fmt_doc(a) for a in db.availability.find()]

    return jsonify(avail_list)

@app.route("/api/availability/add-extra-hours", methods=["POST"])
def add_extra_hours_api():
    data = request.json or {}
    day_name = data.get("day")        # e.g. "Wednesday"
    start_time = data.get("startTime", "20:00")
    end_time = data.get("endTime", "22:00")

    if not day_name or not start_time or not end_time:
        return jsonify({"error": "Day, Start Time, and End Time are required"}), 400

    avail_entry = db.availability.find_one({"day": day_name})
    if avail_entry:
        slots = avail_entry.get("slots", [])
        slots.append({"start": start_time, "end": end_time})
        slots.sort(key=lambda s: s["start"])
        db.availability.update_one({"day": day_name}, {"$set": {"slots": slots}})
    else:
        db.availability.insert_one({"day": day_name, "slots": [{"start": start_time, "end": end_time}]})

    _invalidate_schedule_cache()
    return jsonify({"success": True, "message": f"Added extra hours {start_time} - {end_time} on {day_name}"})

# --- TODAY & DATE-SPECIFIC AVAILABILITY API ---
@app.route("/api/availability/today", methods=["GET", "POST", "DELETE"])
def today_availability_api():
    current_time = get_current_system_datetime(request.json if request.method == 'POST' else None, request.args)
    today_str = request.args.get("date", current_time.strftime('%Y-%m-%d'))
    try:
        dt = datetime.strptime(today_str, "%Y-%m-%d")
        day_name = dt.strftime("%A")
    except Exception:
        today_str = current_time.strftime('%Y-%m-%d')
        dt = datetime.strptime(today_str, "%Y-%m-%d")
        day_name = dt.strftime("%A")

    if request.method == "DELETE":
        db.date_availability.delete_one({"date": today_str})
        _invalidate_schedule_cache()
        return jsonify({"success": True, "message": f"Reset to standard weekly schedule for {today_str}"})

    if request.method == "POST":
        data = request.json or {}
        raw_slots = data.get("slots", [])
        slots = []
        for s in raw_slots:
            st = s.get("start")
            et = s.get("end")
            if st and et and et > st:
                slots.append({"start": st, "end": et})
        slots.sort(key=lambda x: x["start"])

        db.date_availability.delete_many({"date": today_str})
        db.date_availability.insert_one({
            "date": today_str,
            "dayName": day_name,
            "slots": slots,
            "updatedAt": datetime.now().isoformat()
        })
        _invalidate_schedule_cache()
        return jsonify({
            "success": True,
            "message": f"Saved {len(slots)} availability slot(s) for Today ({today_str}) only!",
            "date": today_str,
            "isOverridden": True,
            "slots": slots
        })

    # GET
    override = db.date_availability.find_one({"date": today_str})
    if override:
        return jsonify({
            "date": today_str,
            "dayName": day_name,
            "isOverridden": True,
            "slots": override.get("slots", [])
        })

    # If no override, determine if today is Working Day or Holiday
    holiday_entry = db.holidays.find_one({"date": today_str})
    weekly_off = _get_weekly_off_days()

    is_working = True
    is_full_off = False

    if holiday_entry:
        tm = holiday_entry.get("timingMode")
        if tm == "full_off":
            is_full_off = True
        elif tm in ("working", "additional_working") or holiday_entry.get("isWorkingOverride") or holiday_entry.get("type") == "working":
            is_working = True
        else:
            is_working = False
    elif day_name in weekly_off:
        is_working = False
    else:
        is_working = True

    if is_full_off:
        slots = []
    elif is_working:
        avail_entry = db.availability.find_one({"day": "Working Day"})
        default_slots = [
            {"start": "06:00", "end": "08:00"},
            {"start": "16:00", "end": "18:00"},
            {"start": "20:00", "end": "22:00"}
        ]
        slots = avail_entry.get("slots", default_slots) if avail_entry else default_slots
    else:
        avail_entry = db.availability.find_one({"day": "Holiday"})
        default_slots = [
            {"start": "09:00", "end": "13:00"},
            {"start": "15:00", "end": "18:00"}
        ]
        slots = avail_entry.get("slots", default_slots) if avail_entry else default_slots

    return jsonify({
        "date": today_str,
        "dayName": day_name,
        "isOverridden": False,
        "isWorkingDay": is_working,
        "slots": slots
    })

@app.route("/api/availability/date-overrides", methods=["GET"])
def date_overrides_api():
    overrides = [fmt_doc(d) for d in db.date_availability.find()]
    return jsonify(overrides)

# --- SETTINGS API ---


@app.route("/api/settings", methods=["GET", "POST"])
def settings_api():
    if request.method == "POST":
        data = request.json or {}
        settings_doc = {
            "minimumDuration": int(data.get("minimumDuration", 15)),
            "autoGenerate": bool(data.get("autoGenerate", True)),
            "showFreeTime": bool(data.get("showFreeTime", True)),
            "weeklyOffDays": data.get("weeklyOffDays", ["Saturday", "Sunday"]),
            "updatedAt": datetime.now().isoformat()
        }
        db.settings.delete_many({})
        db.settings.insert_one(settings_doc)
        _invalidate_schedule_cache()
        return jsonify({"success": True, "settings": fmt_doc(settings_doc), "message": "Settings saved successfully"})

    settings = db.settings.find_one()
    if not settings:
        default_settings = {
            "minimumDuration": 15,
            "autoGenerate": True,
            "showFreeTime": True,
            "weeklyOffDays": ["Saturday", "Sunday"]
        }
        return jsonify(default_settings)

    # Ensure weeklyOffDays exists in older saved settings
    result = fmt_doc(settings)
    if "weeklyOffDays" not in result:
        result["weeklyOffDays"] = ["Saturday", "Sunday"]
    return jsonify(result)


# --- HOLIDAYS API ---
@app.route("/api/holidays", methods=["GET", "POST", "DELETE"])
def holidays_api():
    if request.method == "POST":
        data = request.json or {}
        date_str = data.get("date", "")
        label = data.get("label", "Date Exception")
        type_val = data.get("type", "holiday")
        timing_mode = data.get("timingMode")
        if not timing_mode:
            timing_mode = "holiday" if type_val == "holiday" else "working"
        is_working_override = bool(data.get("isWorkingOverride", (type_val == "working" or timing_mode in ("working", "additional_working"))))

        if not date_str:
            return jsonify({"error": "Date is required"}), 400

        # Remove existing entry for same date, then re-insert
        existing = db.holidays.find_one({"date": date_str})
        if existing:
            db.holidays.delete_one({"date": date_str})

        db.holidays.insert_one({
            "date": date_str,
            "label": label,
            "type": type_val,
            "timingMode": timing_mode,
            "isWorkingOverride": is_working_override,
            "createdAt": datetime.now().isoformat()
        })
        _invalidate_schedule_cache()
        return jsonify({"success": True, "message": f"Exception '{label}' set for {date_str}"})


    if request.method == "DELETE":
        date_str = request.args.get("date", "")
        if not date_str:
            return jsonify({"error": "Date query param required"}), 400
        db.holidays.delete_one({"date": date_str})
        _invalidate_schedule_cache()
        return jsonify({"success": True, "message": f"Holiday removed for {date_str}"})


    holidays_list = [fmt_doc(h) for h in db.holidays.find()]
    return jsonify(holidays_list)

# --- TIMETABLE GENERATION & MANAGEMENT API ---
def _get_weekly_off_days():
    """Helper: read weeklyOffDays from settings, default to Sat+Sun."""
    s = db.settings.find_one()
    if s:
        return s.get("weeklyOffDays", ["Saturday", "Sunday"])
    return ["Saturday", "Sunday"]

@app.route("/api/generate-timetable", methods=["POST"])
def generate_timetable():
    params = request.json or {}
    current_time = get_current_system_datetime(params)
    start_date = params.get("startDate", current_time.strftime('%Y-%m-%d'))
    days = int(params.get("days", 14))

    tasks = db.tasks.find({"completed": False})
    events = db.fixed_events.find()
    availability = db.availability.find()
    holidays = db.holidays.find()
    weekly_off_days = _get_weekly_off_days()
    date_overrides = db.date_availability.find()

    result = scheduler.generate(tasks, events, availability, start_date, days,
                                holidays=holidays, weekly_off_days=weekly_off_days,
                                date_overrides=date_overrides, current_time=current_time)

    db.schedules.delete_many({"startDate": start_date})
    db.schedules.insert_one({
        "startDate": start_date,
        "days": days,
        "timetable": result["timetable"],
        "overload": result["overload"],
        "risks": result["risks"],
        "shortfalls": result.get("shortfalls", []),
        "generatedAt": current_time.isoformat()
    })

    return jsonify(result)

@app.route("/api/timetable", methods=["GET"])
def get_timetable():
    current_time = get_current_system_datetime(None, request.args)
    start_date = request.args.get("startDate", current_time.strftime('%Y-%m-%d'))
    days = int(request.args.get("days", 14))

    sched = db.schedules.find_one({"startDate": start_date})
    if sched and sched.get("days", 0) >= days and sched.get("timetable"):
        gen_at = sched.get("generatedAt")
        if gen_at:
            try:
                gen_dt = datetime.fromisoformat(gen_at)
                # Keep cache only if generated within last 5 minutes and on same day
                if abs((current_time - gen_dt).total_seconds()) < 300:
                    return jsonify(fmt_doc(sched))
            except Exception:
                pass

    tasks = db.tasks.find({"completed": False})
    events = db.fixed_events.find()
    availability = db.availability.find()
    holidays = db.holidays.find()
    weekly_off_days = _get_weekly_off_days()
    date_overrides = db.date_availability.find()

    result = scheduler.generate(tasks, events, availability, start_date, days,
                                holidays=holidays, weekly_off_days=weekly_off_days,
                                date_overrides=date_overrides, current_time=current_time)


    db.schedules.delete_many({"startDate": start_date})
    db.schedules.insert_one({
        "startDate": start_date,
        "days": days,
        "timetable": result["timetable"],
        "overload": result["overload"],
        "risks": result["risks"],
        "shortfalls": result.get("shortfalls", []),
        "generatedAt": current_time.isoformat()
    })
    return jsonify(result)

@app.route("/api/what-if", methods=["POST"])
def what_if_simulation():
    data = request.json or {}
    new_task = data.get("task", {})
    current_time = get_current_system_datetime(data)
    start_date = data.get("startDate", current_time.strftime('%Y-%m-%d'))

    tasks = db.tasks.find({"completed": False})
    events = db.fixed_events.find()
    availability = db.availability.find()

    result = scheduler.simulate_addition(tasks, events, availability, new_task, start_date, current_time=current_time)
    return jsonify(result)

@app.route("/api/validate-move", methods=["POST"])
def validate_move():
    """
    Validate Move Endpoint (Part 2.3 Fix):
    Correct ObjectId vs string handling for schedule update
    """
    move_data = request.json or {}
    start_date = move_data.get("startDate", date.today().strftime('%Y-%m-%d'))

    sched_doc = db.schedules.find_one({"startDate": start_date})
    current_schedule = sched_doc.get("timetable", []) if sched_doc else []

    events = db.fixed_events.find()
    availability = db.availability.find()
    tasks = db.tasks.find()

    validation = scheduler.validate_move(move_data, current_schedule, events, availability, tasks)

    if validation["valid"]:
        updated_item = validation["updatedItem"]
        new_timetable = []
        for item in current_schedule:
            if item["id"] == updated_item["id"]:
                new_timetable.append(updated_item)
            else:
                new_timetable.append(item)
        
        if sched_doc:
            raw_id = sched_doc.get("_id") or sched_doc.get("id")
            filter_query = {"_id": raw_id}
            if isinstance(raw_id, str) and ObjectId.is_valid(raw_id):
                filter_query = {"$or": [{"_id": raw_id}, {"_id": ObjectId(raw_id)}]}
            db.schedules.update_one(filter_query, {"$set": {"timetable": new_timetable}})
        validation["timetable"] = new_timetable

    return jsonify(validation)

# --- ANALYTICS & DASHBOARD API (Accurate & Real-Time) ---
@app.route("/api/analytics", methods=["GET"])
def analytics_api():
    all_tasks = [fmt_doc(t) for t in db.tasks.find()]
    today_dt = date.today()
    today_str = today_dt.strftime('%Y-%m-%d')
    start_date = today_str

    # 1. Per-task progress & portion calculations
    task_analyses = []
    total_planned_mins = 0
    total_completed_mins = 0
    total_remaining_mins = 0
    progress_sum = 0.0

    not_started_count = 0
    in_progress_count = 0
    completed_count = 0
    overdue_count = 0

    # Categorize deadlines
    deadline_buckets = {
        "overdue": 0,
        "due_today": 0,
        "due_1_3_days": 0,
        "due_this_week": 0,
        "due_later": 0,
        "no_deadline": 0
    }

    # Category and Priority breakdowns
    category_breakdown = {}
    priority_breakdown = {"high": 0, "medium": 0, "low": 0}

    # Fetch current schedule
    sched_doc = db.schedules.find_one({"startDate": start_date})
    timetable = sched_doc.get("timetable", []) if sched_doc else []
    
    # Map next scheduled start for each task
    task_next_slot = {}
    for item in timetable:
        t_id = str(item.get("taskId", ""))
        if t_id and t_id not in task_next_slot:
            task_next_slot[t_id] = {
                "date": item.get("date"),
                "startTime": item.get("startTime"),
                "endTime": item.get("endTime")
            }

    for t in all_tasks:
        t_id = str(t.get("_id") or t.get("id"))
        est = int(t.get("estimatedDuration", 60))
        rem = t.get("remainingDuration")
        is_comp = bool(t.get("completed"))
        
        if is_comp:
            done = est
            rem_val = 0
            pct = 100.0
            status = "completed"
            completed_count += 1
        else:
            rem_val = int(rem) if rem is not None else est
            done = max(0, est - rem_val)
            pct = round((done / est) * 100.0, 1) if est > 0 else 0.0
            
            # Check deadline status
            dl = t.get("deadline")
            if dl and dl < today_str:
                status = "overdue"
                overdue_count += 1
            elif done > 0:
                status = "in_progress"
                in_progress_count += 1
            else:
                status = "not_started"
                not_started_count += 1

        total_planned_mins += est
        total_completed_mins += done
        total_remaining_mins += rem_val
        progress_sum += pct

        # Deadline classification
        dl = t.get("deadline")
        if not dl:
            deadline_buckets["no_deadline"] += 1
        elif dl < today_str:
            if not is_comp:
                deadline_buckets["overdue"] += 1
        elif dl == today_str:
            deadline_buckets["due_today"] += 1
        else:
            try:
                dl_dt = datetime.strptime(dl, "%Y-%m-%d").date()
                diff_days = (dl_dt - today_dt).days
                if 1 <= diff_days <= 3:
                    deadline_buckets["due_1_3_days"] += 1
                elif 4 <= diff_days <= 7:
                    deadline_buckets["due_this_week"] += 1
                else:
                    deadline_buckets["due_later"] += 1
            except Exception:
                deadline_buckets["due_later"] += 1

        # Category
        cat = t.get("category", "General") or "General"
        category_breakdown[cat] = category_breakdown.get(cat, 0) + est

        # Priority
        prio = (t.get("priority", "medium") or "medium").lower()
        if prio in priority_breakdown:
            priority_breakdown[prio] += 1
        else:
            priority_breakdown[prio] = 1

        # Next scheduled slot
        next_slot = task_next_slot.get(t_id)

        task_analyses.append({
            "id": t_id,
            "title": t.get("title"),
            "category": cat,
            "priority": prio,
            "deadline": dl,
            "estimatedDuration": est,
            "remainingDuration": rem_val,
            "completedDuration": done,
            "progressPercent": pct,
            "status": status,
            "nextSlot": next_slot,
            "completedAt": t.get("completedAt")
        })

    # Multi-criteria smart sort:
    # 1. Completed tasks sink to the bottom (100% done)
    # 2. Overdue tasks first
    # 3. Priority: High > Medium > Low
    # 4. Due date: Earliest deadline first (tasks with deadline before no deadline)
    # 5. Progress: Higher progress in-progress tasks first
    prio_rank_map = {"high": 0, "medium": 1, "low": 2}
    def _analytics_sort_key(item):
        is_done = 1 if (item.get("status") == "completed" or item.get("progressPercent") == 100) else 0
        dl = item.get("deadline")
        is_overdue = 0 if (dl and dl < today_str and is_done == 0) else (1 if dl else 2)
        prio_r = prio_rank_map.get(str(item.get("priority", "medium")).lower(), 1)
        dl_val = dl if dl else "9999-99-99"
        prog_r = -float(item.get("progressPercent", 0.0))
        comp_time = str(item.get("completedAt") or "")
        return (is_done, is_overdue, prio_r, dl_val, prog_r, comp_time, item.get("title", ""))

    task_analyses.sort(key=_analytics_sort_key)

    total_tasks = len(all_tasks)
    average_progress = round(progress_sum / total_tasks, 1) if total_tasks > 0 else 0.0
    overall_completion_rate = round((total_completed_mins / total_planned_mins * 100.0), 1) if total_planned_mins > 0 else 0.0

    # 2. Pipeline tasks (Going to Start vs In Progress vs Completed)
    going_to_start = [t for t in task_analyses if t["status"] == "not_started"]
    going_to_complete = [t for t in task_analyses if t["status"] == "in_progress"]
    completed_pipeline = [t for t in task_analyses if t["status"] == "completed"]


    # 3. Real 7-day Workload vs Free Time from Timetable & Availability
    # We use scheduler.build_free_gaps to get the exact unallocated intervals per day.
    # Note: build_free_gaps already:
    #   - Trims past time for Today (so past elapsed hours are NEVER counted as free time)
    #   - Excludes non-working hours and unavailable days (weekly off / full-off holidays)
    #   - Carves out fixed events
    holidays = list(db.holidays.find())
    holiday_map = {}
    for h in holidays:
        d = h.get("date")
        if d:
            holiday_map[d] = {
                "label": h.get("label", "Holiday"),
                "type": h.get("type", "working" if h.get("isWorkingOverride") else "holiday"),
                "timingMode": h.get("timingMode", "additional_working" if h.get("isWorkingOverride") else "additional_holiday"),
                "isWorkingOverride": bool(h.get("isWorkingOverride", False))
            }

    weekly_off = _get_weekly_off_days()
    avail_records = list(db.availability.find())
    fixed_events_list = list(db.fixed_events.find())
    date_overrides = list(db.date_availability.find())

    initial_daily_gaps = scheduler.build_free_gaps(
        start_date_str=today_str,
        num_days=7,
        availability_list=avail_records,
        fixed_events=fixed_events_list,
        holiday_map=holiday_map,
        weekly_off_days=weekly_off,
        date_overrides=date_overrides
    )

    daily_analytics = []
    most_productive_day = "N/A"
    highest_workload_day = "N/A"
    max_workload_mins = -1
    total_free_mins_sum = 0
    total_avail_mins_sum = 0

    for day_idx in range(7):
        cur_date = today_dt + timedelta(days=day_idx)
        cur_date_str = cur_date.strftime('%Y-%m-%d')
        cur_day_name = cur_date.strftime('%A')

        # Gaps available before task scheduling on this date
        raw_gaps = copy.deepcopy(initial_daily_gaps.get(cur_date_str, []))

        # Scheduled task entries on this date from timetable
        day_items = [item for item in timetable if item.get("date") == cur_date_str]
        sched_mins = sum(int(item.get("duration", 0)) for item in day_items)

        # Carve out scheduled tasks from the gaps to calculate the true remaining free time
        remaining_gaps = []
        for gap in raw_gaps:
            g_st = gap["start"]
            g_et = gap["end"]
            current_segments = [{"start": g_st, "end": g_et}]

            for item in day_items:
                st_str = item.get("startTime")
                et_str = item.get("endTime")
                if not st_str or not et_str:
                    continue
                try:
                    task_st = datetime.combine(cur_date, scheduler._parse_time(st_str))
                    task_et = datetime.combine(cur_date, scheduler._parse_time(et_str))
                except Exception:
                    continue

                next_segments = []
                for seg in current_segments:
                    # No overlap
                    if task_et <= seg["start"] or task_st >= seg["end"]:
                        next_segments.append(seg)
                    else:
                        # Overlap: keep portion before task_st
                        if task_st > seg["start"]:
                            dur1 = int((task_st - seg["start"]).total_seconds() / 60)
                            if dur1 > 0:
                                next_segments.append({"start": seg["start"], "end": task_st, "duration": dur1})
                        # Keep portion after task_et
                        if task_et < seg["end"]:
                            dur2 = int((seg["end"] - task_et).total_seconds() / 60)
                            if dur2 > 0:
                                next_segments.append({"start": task_et, "end": seg["end"], "duration": dur2})
                current_segments = next_segments

            for seg in current_segments:
                seg_dur = int((seg["end"] - seg["start"]).total_seconds() / 60)
                if seg_dur > 0:
                    remaining_gaps.append({"start": seg["start"], "end": seg["end"], "duration": seg_dur})

        free_mins = sum(g["duration"] for g in remaining_gaps)
        total_free_mins_sum += free_mins

        total_working_mins = sched_mins + free_mins
        total_avail_mins_sum += total_working_mins

        if sched_mins > max_workload_mins:
            max_workload_mins = sched_mins
            highest_workload_day = f"{cur_day_name} ({round(sched_mins / 60.0, 1)}h)"

        utilization_pct = round((sched_mins / total_working_mins * 100.0), 1) if total_working_mins > 0 else 0.0

        daily_analytics.append({
            "date": cur_date_str,
            "dayName": cur_day_name,
            "isToday": cur_date_str == today_str,
            "availableHours": round(total_working_mins / 60.0, 1),
            "scheduledHours": round(sched_mins / 60.0, 1),
            "freeHours": round(free_mins / 60.0, 1),
            "taskCount": len(day_items),
            "utilizationPercent": utilization_pct
        })

    best_util_day = max(daily_analytics, key=lambda x: x["scheduledHours"]) if daily_analytics else None
    if best_util_day and best_util_day["scheduledHours"] > 0:
        most_productive_day = f"{best_util_day['dayName']} ({best_util_day['scheduledHours']}h scheduled)"
    else:
        most_productive_day = "Today"

    return jsonify({
        "totalTasks": total_tasks,
        "completedTasks": completed_count,
        "inProgressTasks": in_progress_count,
        "notStartedTasks": not_started_count,
        "overdueTasks": overdue_count,
        "averageProgress": average_progress,
        "overallCompletionRate": overall_completion_rate,
        "hoursPlanned": round(total_planned_mins / 60.0, 1),
        "hoursCompleted": round(total_completed_mins / 60.0, 1),
        "hoursRemaining": round(total_remaining_mins / 60.0, 1),
        "statusCounts": {
            "completed": completed_count,
            "in_progress": in_progress_count,
            "not_started": not_started_count,
            "overdue": overdue_count
        },
        "deadlineBuckets": deadline_buckets,
        "categoryBreakdown": {k: round(v / 60.0, 1) for k, v in category_breakdown.items()},
        "priorityBreakdown": priority_breakdown,
        "dailyAnalytics": daily_analytics,
        "tasksPipeline": {
            "goingToStart": going_to_start,
            "goingToComplete": going_to_complete,
            "completed": completed_pipeline
        },
        "allTasksAnalysis": task_analyses,
        "productivitySummary": {
            "mostProductiveDay": most_productive_day,
            "highestWorkloadDay": highest_workload_day,
            "totalFreeTimeHours": round(total_free_mins_sum / 60.0, 1),
            "totalAvailableHours": round(total_avail_mins_sum / 60.0, 1)
        }
    })


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=True)
