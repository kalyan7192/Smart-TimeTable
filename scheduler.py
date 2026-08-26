import math
import copy
import uuid
import calendar
from datetime import datetime, timedelta, date, time

class IntelligentScheduler:
    def __init__(self):
        self.priority_weights = {
            "high": 100,
            "medium": 50,
            "low": 10
        }

    def _parse_time(self, time_str):
        """Converts 'HH:MM' string to datetime.time object."""
        if isinstance(time_str, time):
            return time_str
        parts = time_str.split(':')
        return time(int(parts[0]), int(parts[1]))

    def _parse_datetime(self, dt_val):
        """Parse ISO datetime string or date string to datetime object."""
        if not dt_val:
            return None
        if isinstance(dt_val, datetime):
            return dt_val
        if isinstance(dt_val, date):
            return datetime.combine(dt_val, time(23, 59))
        try:
            return datetime.fromisoformat(str(dt_val).replace("Z", ""))
        except Exception:
            try:
                d = datetime.strptime(str(dt_val), "%Y-%m-%d")
                return datetime.combine(d.date(), time(23, 59))
            except Exception:
                return None


    def get_day_name(self, date_obj):
        """Returns day name string e.g. 'Monday'."""
        return date_obj.strftime("%A")

    def is_date_matching_recurrence(self, current_date, task):
        """
        Determines if a given date (datetime.date or datetime.datetime) matches
        the task's recurrence rule (e.g. days of week like Saturday/Monday, or day of month like 15th, or daily).
        """
        if not task.get("isRecurring"):
            return False

        if isinstance(current_date, datetime):
            current_date = current_date.date()

        date_str = current_date.strftime("%Y-%m-%d")
        day_name = current_date.strftime("%A")  # e.g. "Monday", "Saturday"
        day_of_month = current_date.day          # 1 to 31

        # Check recurrence start date boundary
        rec_start = (task.get("recurrence") or {}).get("startDate") or task.get("recurrenceStartDate")
        if rec_start and str(rec_start).strip():
            try:
                start_dt = datetime.strptime(str(rec_start).strip()[:10], "%Y-%m-%d").date()
                if current_date < start_dt:
                    return False
            except Exception:
                pass

        # Check recurrence end date / deadline boundary
        rec_end = task.get("deadline") or (task.get("recurrence") or {}).get("endDate") or task.get("recurrenceEndDate")
        if rec_end and str(rec_end).strip():
            try:
                end_dt = datetime.strptime(str(rec_end).strip()[:10], "%Y-%m-%d").date()
                if current_date > end_dt:
                    return False
            except Exception:
                pass

        rec_type = task.get("recurringType") or (task.get("recurrence") or {}).get("type") or "weekly_days"

        # 1. Daily recurrence
        if rec_type == "daily":
            return True

        # 2. Monthly on specific day of month (e.g. 5th, 15th)
        if rec_type == "monthly_date":
            target_mday = task.get("recurringMonthDay") or (task.get("recurrence") or {}).get("monthDay")
            if target_mday is not None:
                try:
                    target_mday = int(target_mday)
                    if day_of_month == target_mday:
                        return True
                    # Month-end safety (e.g. target 31 in a 30-day month or Feb)
                    _, last_day = calendar.monthrange(current_date.year, current_date.month)
                    if target_mday > last_day and day_of_month == last_day:
                        return True
                except Exception:
                    pass
            return False

        # 3. Weekly / Specific Days of Week (e.g. Saturday, Monday)
        rec_days = task.get("recurringDays") or (task.get("recurrence") or {}).get("daysOfWeek") or []
        if isinstance(rec_days, str):
            rec_days = [x.strip() for x in rec_days.replace(";", ",").split(",") if x.strip()]

        rec_days_clean = [str(d).strip().lower() for d in rec_days if str(d).strip()]
        
        day_aliases = {
            "mon": "monday", "monday": "monday",
            "tue": "tuesday", "tues": "tuesday", "tuesday": "tuesday",
            "wed": "wednesday", "wednesday": "wednesday",
            "thu": "thursday", "thur": "thursday", "thurs": "thursday", "thursday": "thursday",
            "fri": "friday", "friday": "friday",
            "sat": "saturday", "saturday": "saturday",
            "sun": "sunday", "sunday": "sunday",
            "weekdays": ["monday", "tuesday", "wednesday", "thursday", "friday"],
            "weekends": ["saturday", "sunday"],
            "everyday": ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
            "all": ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
            "daily": ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
        }

        matched_days = set()
        for d in rec_days_clean:
            if d in day_aliases:
                val = day_aliases[d]
                if isinstance(val, list):
                    matched_days.update(val)
                else:
                    matched_days.add(val)

        return day_name.lower() in matched_days

    def _get_recurrence_label(self, task):
        """Generates a human-friendly recurrence label e.g. 'Every Sat, Mon' or 'Every month on 15th'."""
        rec_type = task.get("recurringType") or (task.get("recurrence") or {}).get("type") or "weekly_days"
        if rec_type == "daily":
            return "Daily (Everyday)"
        if rec_type == "monthly_date":
            m_day = task.get("recurringMonthDay") or (task.get("recurrence") or {}).get("monthDay") or 1
            try:
                m_int = int(m_day)
                suffix = "th" if 11 <= m_int <= 13 else {1: "st", 2: "nd", 3: "rd"}.get(m_int % 10, "th")
                return f"Every month on {m_int}{suffix}"
            except Exception:
                return f"Monthly on day {m_day}"
        rec_days = task.get("recurringDays") or (task.get("recurrence") or {}).get("daysOfWeek") or []
        if isinstance(rec_days, str):
            rec_days = [x.strip() for x in rec_days.replace(";", ",").split(",") if x.strip()]
        if not rec_days:
            return "Weekly Recurring"
        short_days = []
        for d in rec_days:
            clean = str(d).strip().capitalize()
            short_days.append(clean[:3])
        return f"Every {', '.join(short_days)}"

    def build_free_gaps(self, start_date_str, num_days, availability_list, fixed_events,
                        holiday_map=None, weekly_off_days=None, date_overrides=None, current_time=None):
        """
        Builds free time intervals (gaps) for each day, strictly taking current system time into account.
        Past days have 0 gaps. Today trims any hours that have already elapsed based on current_time.
        """
        start_date = datetime.strptime(start_date_str, "%Y-%m-%d").date()
        daily_gaps = {}
        now_dt = current_time if isinstance(current_time, datetime) else datetime.now()
        today_date = now_dt.date()
        holiday_map = holiday_map or {}
        weekly_off_days = set(weekly_off_days or ["Saturday", "Sunday"])

        date_overrides_map = {}
        for item in (date_overrides or []):
            d = item.get("date")
            if d:
                date_overrides_map[d] = item.get("slots", [])

        default_working = [
            {"start": "06:00", "end": "08:00"},
            {"start": "16:00", "end": "18:00"},
            {"start": "20:00", "end": "22:00"}
        ]
        default_holiday = [
            {"start": "09:00", "end": "13:00"},
            {"start": "15:00", "end": "18:00"}
        ]

        avail_map = {}
        for item in availability_list:
            day_name = item.get("day")
            if day_name:
                avail_map[day_name] = item.get("slots", [])

        working_slots = avail_map["Working Day"] if "Working Day" in avail_map else (avail_map.get("Additional Working Day") if "Additional Working Day" in avail_map else default_working)
        holiday_slots = avail_map["Holiday"] if "Holiday" in avail_map else (avail_map.get("Additional Holiday") if "Additional Holiday" in avail_map else default_holiday)

        for d_idx in range(num_days):
            current_date = start_date + timedelta(days=d_idx)
            date_str = current_date.strftime("%Y-%m-%d")
            day_name = self.get_day_name(current_date)

            # If the date is entirely in the past (before today's date), NO free gaps can be scheduled
            if current_date < today_date:
                daily_gaps[date_str] = []
                continue

            # Classify day as Working Day or Holiday
            is_working_day = True
            is_full_off = False

            if date_str in holiday_map:
                h_entry = holiday_map[date_str]
                t_mode = h_entry.get("timingMode")
                if t_mode == "full_off":
                    is_full_off = True
                elif t_mode in ("working", "additional_working") or h_entry.get("isWorkingOverride") or h_entry.get("type") == "working":
                    is_working_day = True
                else:
                    is_working_day = False
            elif day_name in weekly_off_days:
                is_working_day = False
            else:
                is_working_day = True

            # 1. SPECIFIC DATE OVERRIDE (e.g. TODAY'S CUSTOM TIMINGS)
            if date_str in date_overrides_map:
                slots = date_overrides_map[date_str]
            elif is_full_off:
                daily_gaps[date_str] = []
                continue
            elif is_working_day:
                slots = working_slots
            else:
                slots = holiday_slots

            avail_intervals = []
            for slot in slots:
                st = self._parse_time(slot["start"])
                et = self._parse_time(slot["end"])
                dt_st = datetime.combine(current_date, st)
                dt_et = datetime.combine(current_date, et)

                # For today: strictly trim any time slot or portion that has already passed according to system clock
                if current_date == today_date:
                    if dt_et <= now_dt:
                        continue
                    if dt_st < now_dt:
                        mins = math.ceil(now_dt.minute / 15.0) * 15
                        dt_st = now_dt.replace(minute=0, second=0, microsecond=0) + timedelta(minutes=mins)

                if dt_et > dt_st:
                    avail_intervals.append({"start": dt_st, "end": dt_et})

            # Fixed events matching for Working Day vs Holiday
            day_events = []
            for ev in fixed_events:
                ev_date = ev.get("date")
                applies_to = ev.get("appliesTo") or ev.get("recurringDays") or []
                if isinstance(applies_to, str):
                    applies_to = [applies_to]

                is_on_day = False
                if ev_date and ev_date == date_str:
                    is_on_day = True
                elif applies_to:
                    applies_to_lower = [str(x).lower().replace(" ", "_") for x in applies_to]
                    if is_working_day:
                        if "working_day" in applies_to_lower or "working" in applies_to_lower or "both" in applies_to_lower or "everyday" in applies_to_lower or day_name.lower() in applies_to_lower:
                            is_on_day = True
                    else:
                        # Holiday / Weekend
                        if "holiday" in applies_to_lower or "both" in applies_to_lower or "everyday" in applies_to_lower or day_name.lower() in applies_to_lower:
                            is_on_day = True

                if is_on_day:
                    st = self._parse_time(ev["startTime"])
                    et = self._parse_time(ev["endTime"])
                    dt_st = datetime.combine(current_date, st)
                    dt_et = datetime.combine(current_date, et)
                    if dt_et > dt_st:
                        day_events.append({"start": dt_st, "end": dt_et, "title": ev.get("title", "Fixed Event")})

            free_gaps = []
            for interval in avail_intervals:
                curr_start = interval["start"]
                interval_end = interval["end"]

                relevant_events = [e for e in day_events if e["end"] > curr_start and e["start"] < interval_end]
                relevant_events.sort(key=lambda x: x["start"])

                for ev in relevant_events:
                    if ev["start"] > curr_start:
                        gap_dur = int((ev["start"] - curr_start).total_seconds() / 60)
                        if gap_dur >= 15:
                            free_gaps.append({"start": curr_start, "end": ev["start"], "duration": gap_dur, "date": date_str})
                    if ev["end"] > curr_start:
                        curr_start = ev["end"]

                if curr_start < interval_end:
                    gap_dur = int((interval_end - curr_start).total_seconds() / 60)
                    if gap_dur >= 15:
                        free_gaps.append({"start": curr_start, "end": interval_end, "duration": gap_dur, "date": date_str})

            daily_gaps[date_str] = free_gaps

        return daily_gaps




    def calculate_urgency_score(self, task, current_time):
        deadline_dt = self._parse_datetime(task.get("deadline"))
        prio = (task.get("priority") or "medium").lower()
        base_prio = 10000 if prio == "high" else (5000 if prio == "medium" else 1000)

        if deadline_dt is None:
            # Tasks without deadline have lower proximity score
            return base_prio

        hours_until_deadline = (deadline_dt - current_time).total_seconds() / 3600.0
        if hours_until_deadline <= 0:
            proximity_score = 900
        elif hours_until_deadline < 24:
            proximity_score = 500
        elif hours_until_deadline < 48:
            proximity_score = 300
        elif hours_until_deadline < 168:
            proximity_score = 150
        else:
            proximity_score = max(0, int(100 - (hours_until_deadline / 24.0)))

        return base_prio + proximity_score


    def calculate_deadline_risk(self, task, total_avail_minutes_before_deadline):
        if not task.get("deadline"):
            return {
                "level": "none",
                "label": "⚪ No Deadline",
                "message": "Task has no deadline and can be completed whenever free.",
                "color": "secondary"
            }

        rem_minutes = task.get("remainingDuration")
        if rem_minutes is None:
            rem_minutes = task.get("estimatedDuration", 60)

        if total_avail_minutes_before_deadline < rem_minutes:
            return {
                "level": "critical",
                "label": "🔴 Critical Risk",
                "message": f"Insufficient available time ({total_avail_minutes_before_deadline} mins) before deadline to complete {rem_minutes} mins.",
                "color": "danger"
            }
        elif total_avail_minutes_before_deadline < rem_minutes * 1.25:
            return {
                "level": "high",
                "label": "🟠 High Risk",
                "message": "Tight available hours before deadline. Risk of delay.",
                "color": "warning"
            }
        elif total_avail_minutes_before_deadline < rem_minutes * 2.0:
            return {
                "level": "medium",
                "label": "🟡 Medium Risk",
                "message": "Moderate deadline cushion.",
                "color": "info"
            }
        else:
            return {
                "level": "low",
                "label": "🟢 Low Risk",
                "message": "Sufficient cushion available before deadline.",
                "color": "success"
            }


    def generate(self, tasks, fixed_events, availability_list, start_date_str, num_days=7,
                 holidays=None, weekly_off_days=None, date_overrides=None, current_time=None):
        now_dt = current_time if isinstance(current_time, datetime) else datetime.now()
        current_time = now_dt
        today_date = now_dt.date()

        # Build holiday lookup map: { 'YYYY-MM-DD': {label, type, timingMode, isWorkingOverride} }
        holiday_map = {}
        for h in (holidays or []):
            d = h.get("date")
            if d:
                holiday_map[d] = {
                    "label": h.get("label", "Holiday"),
                    "type": h.get("type", "working" if h.get("isWorkingOverride") else "holiday"),
                    "timingMode": h.get("timingMode", "additional_working" if h.get("isWorkingOverride") else "additional_holiday"),
                    "isWorkingOverride": bool(h.get("isWorkingOverride", False))
                }


        # Default weekly off days: Saturday and Sunday
        if weekly_off_days is None:
            weekly_off_days = ["Saturday", "Sunday"]

        # Convert fixed_events cursor to list so it can be iterated multiple times
        fixed_events_list = list(fixed_events) if not isinstance(fixed_events, list) else fixed_events

        # Convert cursor to list if needed
        tasks_list = list(tasks) if not isinstance(tasks, list) else tasks
        incomplete_tasks = [t for t in tasks_list if not t.get("completed", False)]


        # Dynamically calculate required days to ensure ALL tasks can be scheduled
        total_remaining_mins = 0
        for t in incomplete_tasks:
            subtasks = t.get("subtasks", [])
            if subtasks:
                for s in subtasks:
                    if not s.get("completed", False):
                        total_remaining_mins += int(s.get("duration", 30))
            else:
                total_remaining_mins += int(t.get("remainingDuration") or t.get("estimatedDuration", 60))

        has_recurring = any(t.get("isRecurring") for t in incomplete_tasks)
        base_days = max(int(num_days), 14)
        if has_recurring:
            has_monthly = any(t.get("isRecurring") and (t.get("recurringType") == "monthly_date" or (t.get("recurrence") or {}).get("type") == "monthly_date") for t in incomplete_tasks)
            if has_monthly:
                base_days = max(base_days, 30)

        days_needed = max(base_days, int(total_remaining_mins / 200) + 3) if total_remaining_mins > 0 else base_days
        actual_days = min(max(days_needed, base_days), 60)

        # Extend actual_days if any pinned task has a specific date further out
        for t in incomplete_tasks:
            if t.get("specificTiming") and t.get("specificDate"):
                try:
                    p_d = datetime.strptime(t["specificDate"], "%Y-%m-%d").date()
                    diff_d = (p_d - datetime.strptime(start_date_str, "%Y-%m-%d").date()).days
                    if diff_d >= actual_days:
                        actual_days = diff_d + 7
                except Exception:
                    pass

        daily_gaps = self.build_free_gaps(
            start_date_str, actual_days,
            availability_list, fixed_events_list,
            holiday_map=holiday_map,
            weekly_off_days=weekly_off_days,
            date_overrides=date_overrides,
            current_time=now_dt
        )

        scheduled_entries = []
        unscheduled_tasks = []
        task_risks = {}
        daily_workload = {d: 0 for d in daily_gaps.keys()}
        daily_available = {d: sum(g["duration"] for g in daily_gaps[d]) for d in daily_gaps.keys()}
        task_last_scheduled_end = {}

        # ── PARTITION INCOMPLETE TASKS ───────────────────────────────
        # 1. Pinned Recurring: isRecurring=True, specificTiming=True, specificStartTime
        # 2. Pinned One-off: not isRecurring, specificTiming=True, specificDate, specificStartTime
        # 3. Flexible Recurring: isRecurring=True, not pinned
        # 4. Flexible Regular: not isRecurring, not pinned
        pinned_recurring = []
        pinned_one_off = []
        flexible_recurring = []
        flexible_regular = []

        for t in incomplete_tasks:
            is_rec = bool(t.get("isRecurring"))
            has_spec_timing = bool(t.get("specificTiming"))
            has_spec_start = bool(t.get("specificStartTime"))
            has_spec_date = bool(t.get("specificDate"))

            if is_rec:
                if has_spec_timing and has_spec_start:
                    pinned_recurring.append(t)
                else:
                    flexible_recurring.append(t)
            else:
                if has_spec_timing and has_spec_date and has_spec_start:
                    pinned_one_off.append(t)
                else:
                    flexible_regular.append(t)

        # ── STEP 1: SCHEDULE PINNED RECURRING TASKS ──────────────────
        for t in pinned_recurring:
            t_id = str(t.get("_id", t.get("id", "")))
            t_title = t.get("title", "")
            t_cat = t.get("category", "General")
            t_prio = t.get("priority", "medium")
            p_start_str = t.get("specificStartTime")
            subtasks = t.get("subtasks", [])
            rec_type = t.get("recurringType") or (t.get("recurrence") or {}).get("type") or "weekly_days"
            rec_label = self._get_recurrence_label(t)

            for d_str in daily_gaps.keys():
                d_obj = datetime.strptime(d_str, "%Y-%m-%d").date()
                if not self.is_date_matching_recurrence(d_obj, t):
                    continue

                try:
                    p_start_time = self._parse_time(p_start_str)
                    cur_slot_start = datetime.combine(d_obj, p_start_time)
                except Exception:
                    continue

                # Skip if date is in the past or start time has already passed today
                if d_obj < today_date:
                    continue
                if d_obj == today_date and cur_slot_start < now_dt:
                    continue

                pinned_span_start = cur_slot_start
                if subtasks and len(subtasks) > 0:
                    subtasks_sorted = sorted(subtasks, key=lambda s: s.get("order", 1))
                    for s in subtasks_sorted:
                        if not s.get("completed", False):
                            s_dur = int(s.get("duration", 30))
                            s_end = cur_slot_start + timedelta(minutes=s_dur)
                            scheduled_entries.append({
                                "id": f"sched_{len(scheduled_entries)+1}",
                                "taskId": t_id,
                                "taskTitle": t_title,
                                "subtaskId": s.get("id") or s.get("title"),
                                "title": f"{t_title} - {s.get('title')}",
                                "subtaskTitle": s.get("title"),
                                "date": d_str,
                                "startTime": cur_slot_start.strftime("%H:%M"),
                                "endTime": s_end.strftime("%H:%M"),
                                "duration": s_dur,
                                "category": t_cat,
                                "priority": t_prio,
                                "deadline": None,
                                "isPinned": True,
                                "specificTiming": True,
                                "isRecurring": True,
                                "recurringType": rec_type,
                                "recurrenceLabel": rec_label
                            })
                            cur_slot_start = s_end
                            daily_workload[d_str] = daily_workload.get(d_str, 0) + s_dur
                else:
                    rem_dur = int(t.get("remainingDuration") or t.get("estimatedDuration", 60))
                    s_end = cur_slot_start + timedelta(minutes=rem_dur)
                    scheduled_entries.append({
                        "id": f"sched_{len(scheduled_entries)+1}",
                        "taskId": t_id,
                        "taskTitle": t_title,
                        "subtaskId": None,
                        "title": t_title,
                        "subtaskTitle": None,
                        "date": d_str,
                        "startTime": cur_slot_start.strftime("%H:%M"),
                        "endTime": s_end.strftime("%H:%M"),
                        "duration": rem_dur,
                        "category": t_cat,
                        "priority": t_prio,
                        "deadline": None,
                        "isPinned": True,
                        "specificTiming": True,
                        "isRecurring": True,
                        "recurringType": rec_type,
                        "recurrenceLabel": rec_label
                    })
                    cur_slot_start = s_end
                    daily_workload[d_str] = daily_workload.get(d_str, 0) + rem_dur

                pinned_span_end = cur_slot_start
                task_last_scheduled_end[f"{t_id}_{d_str}"] = cur_slot_start

                # Carve out occupied interval from daily_gaps[d_str]
                if d_str in daily_gaps:
                    new_gaps = []
                    for gap in daily_gaps[d_str]:
                        if pinned_span_end <= gap["start"] or pinned_span_start >= gap["end"]:
                            new_gaps.append(gap)
                        else:
                            if gap["start"] < pinned_span_start:
                                dur_before = int((pinned_span_start - gap["start"]).total_seconds() / 60)
                                if dur_before >= 15:
                                    new_gaps.append({
                                        "start": gap["start"],
                                        "end": pinned_span_start,
                                        "duration": dur_before
                                    })
                            if pinned_span_end < gap["end"]:
                                dur_after = int((gap["end"] - pinned_span_end).total_seconds() / 60)
                                if dur_after >= 15:
                                    new_gaps.append({
                                        "start": pinned_span_end,
                                        "end": gap["end"],
                                        "duration": dur_after
                                    })
                    daily_gaps[d_str] = new_gaps

        # ── STEP 2: SCHEDULE PINNED ONE-OFF TASKS ─────────────────────
        for t in pinned_one_off:
            t_id = str(t.get("_id", t.get("id", "")))
            t_title = t.get("title", "")
            t_cat = t.get("category", "General")
            t_prio = t.get("priority", "medium")
            t_deadline = self._parse_datetime(t.get("deadline"))
            p_date = t.get("specificDate")
            p_start_str = t.get("specificStartTime")

            try:
                p_date_obj = datetime.strptime(p_date, "%Y-%m-%d").date()
                p_start_time = self._parse_time(p_start_str)
                p_start_dt = datetime.combine(p_date_obj, p_start_time)
            except Exception:
                flexible_regular.append(t)
                continue

            # If pinned time is in the past, fallback to flexible regular scheduling so it gets scheduled into next available slot
            if p_date_obj < today_date or (p_date_obj == today_date and p_start_dt < now_dt):
                flexible_regular.append(t)
                continue

            subtasks = t.get("subtasks", [])
            cur_slot_start = p_start_dt
            pinned_span_start = p_start_dt

            if subtasks and len(subtasks) > 0:
                subtasks_sorted = sorted(subtasks, key=lambda s: s.get("order", 1))
                for s in subtasks_sorted:
                    if not s.get("completed", False):
                        s_dur = int(s.get("duration", 30))
                        s_end = cur_slot_start + timedelta(minutes=s_dur)
                        scheduled_entries.append({
                            "id": f"sched_{len(scheduled_entries)+1}",
                            "taskId": t_id,
                            "taskTitle": t_title,
                            "subtaskId": s.get("id") or s.get("title"),
                            "title": f"{t_title} - {s.get('title')}",
                            "subtaskTitle": s.get("title"),
                            "date": p_date,
                            "startTime": cur_slot_start.strftime("%H:%M"),
                            "endTime": s_end.strftime("%H:%M"),
                            "duration": s_dur,
                            "category": t_cat,
                            "priority": t_prio,
                            "deadline": t_deadline.strftime("%Y-%m-%d") if t_deadline else None,
                            "isPinned": True,
                            "specificTiming": True,
                            "isRecurring": False
                        })
                        cur_slot_start = s_end
                        daily_workload[p_date] = daily_workload.get(p_date, 0) + s_dur
            else:
                rem_dur = int(t.get("remainingDuration") or t.get("estimatedDuration", 60))
                s_end = cur_slot_start + timedelta(minutes=rem_dur)
                scheduled_entries.append({
                    "id": f"sched_{len(scheduled_entries)+1}",
                    "taskId": t_id,
                    "taskTitle": t_title,
                    "subtaskId": None,
                    "title": t_title,
                    "subtaskTitle": None,
                    "date": p_date,
                    "startTime": cur_slot_start.strftime("%H:%M"),
                    "endTime": s_end.strftime("%H:%M"),
                    "duration": rem_dur,
                    "category": t_cat,
                    "priority": t_prio,
                    "deadline": t_deadline.strftime("%Y-%m-%d") if t_deadline else None,
                    "isPinned": True,
                    "specificTiming": True,
                    "isRecurring": False
                })
                cur_slot_start = s_end
                daily_workload[p_date] = daily_workload.get(p_date, 0) + rem_dur

            task_last_scheduled_end[t_id] = cur_slot_start
            pinned_span_end = cur_slot_start

            if p_date in daily_gaps:
                new_gaps = []
                for gap in daily_gaps[p_date]:
                    if pinned_span_end <= gap["start"] or pinned_span_start >= gap["end"]:
                        new_gaps.append(gap)
                    else:
                        if gap["start"] < pinned_span_start:
                            dur_before = int((pinned_span_start - gap["start"]).total_seconds() / 60)
                            if dur_before >= 15:
                                new_gaps.append({
                                    "start": gap["start"],
                                    "end": pinned_span_start,
                                    "duration": dur_before
                                })
                        if pinned_span_end < gap["end"]:
                            dur_after = int((gap["end"] - pinned_span_end).total_seconds() / 60)
                            if dur_after >= 15:
                                new_gaps.append({
                                    "start": pinned_span_end,
                                    "end": gap["end"],
                                    "duration": dur_after
                                })
                daily_gaps[p_date] = new_gaps

        # ── STEP 3: SCHEDULE FLEXIBLE RECURRING TASKS ────────────────
        recurring_units = []
        for t in flexible_recurring:
            t_id = str(t.get("_id", t.get("id", "")))
            t_title = t.get("title", "")
            t_cat = t.get("category", "General")
            t_prio = (t.get("priority") or "medium").lower()
            prio_rank = 0 if t_prio == "high" else (1 if t_prio == "medium" else 2)
            subtasks = t.get("subtasks", [])
            rec_type = t.get("recurringType") or (t.get("recurrence") or {}).get("type") or "weekly_days"
            rec_label = self._get_recurrence_label(t)

            for d_str in daily_gaps.keys():
                d_obj = datetime.strptime(d_str, "%Y-%m-%d").date()
                if d_obj < today_date:
                    continue
                if not self.is_date_matching_recurrence(d_obj, t):
                    continue

                if subtasks and len(subtasks) > 0:
                    subtasks_sorted = sorted(subtasks, key=lambda s: s.get("order", 1))
                    for s in subtasks_sorted:
                        if not s.get("completed", False):
                            recurring_units.append({
                                "taskId": t_id,
                                "taskTitle": t_title,
                                "subtaskId": s.get("id") or s.get("title"),
                                "title": f"{t_title} - {s.get('title')}",
                                "subtaskTitle": s.get("title"),
                                "duration": int(s.get("duration", 30)),
                                "category": t_cat,
                                "priority": t_prio,
                                "prioRank": prio_rank,
                                "targetDate": d_str,
                                "parentTask": t,
                                "recType": rec_type,
                                "recLabel": rec_label
                            })
                else:
                    dur = int(t.get("estimatedDuration", 60))
                    recurring_units.append({
                        "taskId": t_id,
                        "taskTitle": t_title,
                        "subtaskId": None,
                        "title": t_title,
                        "subtaskTitle": None,
                        "duration": dur,
                        "category": t_cat,
                        "priority": t_prio,
                        "prioRank": prio_rank,
                        "targetDate": d_str,
                        "parentTask": t,
                        "recType": rec_type,
                        "recLabel": rec_label
                    })

        # Sort recurring units: High priority first, then chronological
        recurring_units.sort(key=lambda u: (u["prioRank"], u["targetDate"]))

        for unit in recurring_units:
            t_id = unit["taskId"]
            d_str = unit["targetDate"]
            rem_needed = unit["duration"]
            gaps = daily_gaps.get(d_str, [])
            allow_split = unit.get("parentTask", {}).get("allowSplit", True)
            min_allowed_time = task_last_scheduled_end.get(f"{t_id}_{d_str}", datetime.min)

            if allow_split:
                g_idx = 0
                while g_idx < len(gaps) and rem_needed > 0:
                    gap = gaps[g_idx]
                    effective_start = max(gap["start"], min_allowed_time)
                    avail_dur = int((gap["end"] - effective_start).total_seconds() / 60)

                    if avail_dur >= 15:
                        chunk_dur = min(rem_needed, avail_dur)
                        sched_start = effective_start
                        sched_end = sched_start + timedelta(minutes=chunk_dur)

                        is_part = chunk_dur < unit["duration"]
                        unit_title = f"{unit['title']} (Part)" if is_part else unit["title"]

                        scheduled_entries.append({
                            "id": f"sched_{len(scheduled_entries)+1}",
                            "taskId": unit["taskId"],
                            "taskTitle": unit["taskTitle"],
                            "subtaskId": unit["subtaskId"],
                            "title": unit_title,
                            "subtaskTitle": unit["subtaskTitle"],
                            "date": d_str,
                            "startTime": sched_start.strftime("%H:%M"),
                            "endTime": sched_end.strftime("%H:%M"),
                            "duration": chunk_dur,
                            "category": unit["category"],
                            "priority": unit["priority"],
                            "deadline": None,
                            "isPinned": False,
                            "specificTiming": False,
                            "isRecurring": True,
                            "recurringType": unit["recType"],
                            "recurrenceLabel": unit["recLabel"]
                        })

                        task_last_scheduled_end[f"{t_id}_{d_str}"] = sched_end
                        min_allowed_time = sched_end
                        daily_workload[d_str] = daily_workload.get(d_str, 0) + chunk_dur
                        rem_needed -= chunk_dur

                        if sched_end < gap["end"]:
                            gap["start"] = sched_end
                            gap["duration"] = int((gap["end"] - sched_end).total_seconds() / 60)
                            g_idx += 1
                        else:
                            gaps.pop(g_idx)
                    else:
                        g_idx += 1
            else:
                for gap_idx, gap in enumerate(gaps):
                    effective_start = max(gap["start"], min_allowed_time)
                    available_gap_dur = int((gap["end"] - effective_start).total_seconds() / 60)

                    if available_gap_dur >= rem_needed:
                        sched_start = effective_start
                        sched_end = sched_start + timedelta(minutes=rem_needed)

                        scheduled_entries.append({
                            "id": f"sched_{len(scheduled_entries)+1}",
                            "taskId": unit["taskId"],
                            "taskTitle": unit["taskTitle"],
                            "subtaskId": unit["subtaskId"],
                            "title": unit["title"],
                            "subtaskTitle": unit["subtaskTitle"],
                            "date": d_str,
                            "startTime": sched_start.strftime("%H:%M"),
                            "endTime": sched_end.strftime("%H:%M"),
                            "duration": rem_needed,
                            "category": unit["category"],
                            "priority": unit["priority"],
                            "deadline": None,
                            "isPinned": False,
                            "specificTiming": False,
                            "isRecurring": True,
                            "recurringType": unit["recType"],
                            "recurrenceLabel": unit["recLabel"]
                        })

                        task_last_scheduled_end[f"{t_id}_{d_str}"] = sched_end
                        min_allowed_time = sched_end
                        daily_workload[d_str] = daily_workload.get(d_str, 0) + rem_needed
                        rem_needed = 0

                        if sched_end < gap["end"]:
                            gap["start"] = sched_end
                            gap["duration"] = int((gap["end"] - sched_end).total_seconds() / 60)
                        else:
                            gaps.pop(gap_idx)
                        break

            if rem_needed > 0:
                unscheduled_tasks.append({
                    "title": f"{unit['title']} ({d_str})",
                    "duration": rem_needed,
                    "reason": f"Insufficient available hours on {d_str} for recurring task."
                })

        # ── STEP 4: SCHEDULE FLEXIBLE REGULAR ONE-OFF TASKS ──────────
        # Strict Priority Hierarchy: High (0) -> Medium (1) -> Low (2)
        def task_sort_key(t):
            prio = (t.get("priority") or "medium").lower()
            prio_rank = 0 if prio == "high" else (1 if prio == "medium" else 2)

            deadline_val = t.get("deadline")
            deadline_dt = self._parse_datetime(deadline_val)

            has_deadline_flag = 0 if deadline_dt is not None else 1
            deadline_sort = deadline_dt if deadline_dt is not None else datetime.max

            created_at = t.get("createdAt") or ""
            return (prio_rank, has_deadline_flag, deadline_sort, created_at)

        for t in flexible_regular:
            t["urgency_score"] = self.calculate_urgency_score(t, current_time)

        flexible_regular.sort(key=task_sort_key)

        schedulable_units = []
        for t in flexible_regular:
            t_id = str(t.get("_id", t.get("id", "")))
            t_title = t.get("title", "")
            t_cat = t.get("category", "General")
            t_prio = t.get("priority", "medium")
            t_deadline = self._parse_datetime(t.get("deadline"))
            
            subtasks = t.get("subtasks", [])
            if subtasks and len(subtasks) > 0:
                subtasks_sorted = sorted(subtasks, key=lambda s: s.get("order", 1))
                for s in subtasks_sorted:
                    if not s.get("completed", False):
                        schedulable_units.append({
                            "taskId": t_id,
                            "taskTitle": t_title,
                            "subtaskId": s.get("id") or s.get("title"),
                            "title": f"{t_title} - {s.get('title')}",
                            "subtaskTitle": s.get("title"),
                            "duration": int(s.get("duration", 30)),
                            "category": t_cat,
                            "priority": t_prio,
                            "deadline": t_deadline,
                            "order": s.get("order", 1),
                            "parentTask": t
                        })
            else:
                rem_dur = t.get("remainingDuration") or t.get("estimatedDuration", 60)
                schedulable_units.append({
                    "taskId": t_id,
                    "taskTitle": t_title,
                    "subtaskId": None,
                    "title": t_title,
                    "subtaskTitle": None,
                    "duration": int(rem_dur),
                    "category": t_cat,
                    "priority": t_prio,
                    "deadline": t_deadline,
                    "order": 1,
                    "parentTask": t
                })

        for t in flexible_regular:
            t_deadline = self._parse_datetime(t.get("deadline"))
            t_id_str = str(t.get("_id", t.get("id", "")))
            if t_deadline is None:
                task_risks[t_id_str] = self.calculate_deadline_risk(t, 999999)
            else:
                total_avail = 0
                for d_str, gaps in daily_gaps.items():
                    d_date = datetime.strptime(d_str, "%Y-%m-%d").date()
                    if datetime.combine(d_date, time(23, 59)) <= t_deadline:
                        total_avail += sum(g["duration"] for g in gaps)
                task_risks[t_id_str] = self.calculate_deadline_risk(t, total_avail)

        for unit in schedulable_units:
            t_id = unit["taskId"]
            rem_needed = unit["duration"]
            min_allowed_time = task_last_scheduled_end.get(t_id, datetime.min)
            allow_split = unit.get("parentTask", {}).get("allowSplit", True)

            if allow_split:
                for d_str, gaps in daily_gaps.items():
                    if rem_needed <= 0:
                        break
                    g_idx = 0
                    while g_idx < len(gaps) and rem_needed > 0:
                        gap = gaps[g_idx]
                        effective_start = max(gap["start"], min_allowed_time)
                        avail_dur = int((gap["end"] - effective_start).total_seconds() / 60)

                        if avail_dur >= 15:
                            chunk_dur = min(rem_needed, avail_dur)
                            sched_start = effective_start
                            sched_end = sched_start + timedelta(minutes=chunk_dur)

                            is_part = chunk_dur < unit["duration"]
                            unit_title = f"{unit['title']} (Part)" if is_part else unit["title"]

                            scheduled_entries.append({
                                "id": f"sched_{len(scheduled_entries)+1}",
                                "taskId": unit["taskId"],
                                "taskTitle": unit["taskTitle"],
                                "subtaskId": unit["subtaskId"],
                                "title": unit_title,
                                "subtaskTitle": unit["subtaskTitle"],
                                "date": d_str,
                                "startTime": sched_start.strftime("%H:%M"),
                                "endTime": sched_end.strftime("%H:%M"),
                                "duration": chunk_dur,
                                "category": unit["category"],
                                "priority": unit["priority"],
                                "deadline": unit["deadline"].strftime("%Y-%m-%d") if unit["deadline"] else None,
                                "isPinned": False,
                                "specificTiming": False,
                                "isRecurring": False
                            })

                            task_last_scheduled_end[t_id] = sched_end
                            min_allowed_time = sched_end
                            daily_workload[d_str] = daily_workload.get(d_str, 0) + chunk_dur
                            rem_needed -= chunk_dur

                            if sched_end < gap["end"]:
                                gap["start"] = sched_end
                                gap["duration"] = int((gap["end"] - sched_end).total_seconds() / 60)
                                g_idx += 1
                            else:
                                gaps.pop(g_idx)
                        else:
                            g_idx += 1
            else:
                for d_str, gaps in daily_gaps.items():
                    if rem_needed <= 0:
                        break
                    for gap_idx, gap in enumerate(gaps):
                        effective_start = max(gap["start"], min_allowed_time)
                        available_gap_dur = int((gap["end"] - effective_start).total_seconds() / 60)

                        if available_gap_dur >= rem_needed:
                            sched_start = effective_start
                            sched_end = sched_start + timedelta(minutes=rem_needed)

                            scheduled_entries.append({
                                "id": f"sched_{len(scheduled_entries)+1}",
                                "taskId": unit["taskId"],
                                "taskTitle": unit["taskTitle"],
                                "subtaskId": unit["subtaskId"],
                                "title": unit["title"],
                                "subtaskTitle": unit["subtaskTitle"],
                                "date": d_str,
                                "startTime": sched_start.strftime("%H:%M"),
                                "endTime": sched_end.strftime("%H:%M"),
                                "duration": rem_needed,
                                "category": unit["category"],
                                "priority": unit["priority"],
                                "deadline": unit["deadline"].strftime("%Y-%m-%d") if unit["deadline"] else None,
                                "isPinned": False,
                                "specificTiming": False,
                                "isRecurring": False
                            })

                            task_last_scheduled_end[t_id] = sched_end
                            min_allowed_time = sched_end
                            daily_workload[d_str] = daily_workload.get(d_str, 0) + rem_needed
                            rem_needed = 0

                            if sched_end < gap["end"]:
                                gap["start"] = sched_end
                                gap["duration"] = int((gap["end"] - sched_end).total_seconds() / 60)
                            else:
                                gaps.pop(gap_idx)
                            break

            if rem_needed > 0:
                unscheduled_tasks.append({
                    "title": unit["title"],
                    "duration": rem_needed,
                    "reason": "Available hours exhausted before all task duration could be scheduled."
                })

        # Sort all scheduled entries chronologically
        scheduled_entries.sort(key=lambda x: (x["date"], x["startTime"]))

        overload_analysis = {}
        for d_str in daily_gaps.keys():
            avail_mins = daily_available[d_str]
            work_mins = daily_workload[d_str]
            is_overloaded = work_mins > avail_mins
            overload_mins = max(0, work_mins - avail_mins)

            overload_analysis[d_str] = {
                "availableMinutes": avail_mins,
                "scheduledMinutes": work_mins,
                "isOverloaded": is_overloaded,
                "overloadMinutes": overload_mins,
                "availableHours": round(avail_mins / 60.0, 1),
                "scheduledHours": round(work_mins / 60.0, 1),
                "overloadHours": round(overload_mins / 60.0, 1)
            }

        # Calculate deadline shortfalls for incomplete tasks with deadlines
        shortfalls = []
        for t in incomplete_tasks:
            t_id = str(t.get("_id", t.get("id", "")))
            t_title = t.get("title", "")
            t_prio = t.get("priority", "medium")
            t_cat = t.get("category", "General")
            deadline_dt = self._parse_datetime(t.get("deadline"))

            if deadline_dt is not None:
                subtasks = t.get("subtasks", [])
                if subtasks and len(subtasks) > 0:
                    t_req_dur = sum(int(s.get("duration", 30)) for s in subtasks if not s.get("completed", False))
                else:
                    t_req_dur = int(t.get("remainingDuration") or t.get("estimatedDuration", 60))

                t_sched = [e for e in scheduled_entries if e["taskId"] == t_id]
                sched_before = 0
                for e in t_sched:
                    try:
                        e_date = datetime.strptime(e["date"], "%Y-%m-%d").date()
                        e_end_t = self._parse_time(e["endTime"])
                        e_end_dt = datetime.combine(e_date, e_end_t)
                        if e_end_dt <= deadline_dt:
                            sched_before += e["duration"]
                    except Exception:
                        pass

                deficit = max(0, t_req_dur - sched_before)
                if deficit > 0:
                    dates_before = [d for d in daily_gaps.keys() if datetime.strptime(d, "%Y-%m-%d").date() <= deadline_dt.date()]
                    if not dates_before:
                        dates_before = list(daily_gaps.keys())[:3]
                    shortfalls.append({

                        "taskId": t_id,
                        "taskTitle": t_title,
                        "priority": t_prio,
                        "category": t_cat,
                        "deadline": deadline_dt.strftime("%Y-%m-%d"),
                        "requiredMinutes": t_req_dur,
                        "scheduledBeforeDeadlineMins": sched_before,
                        "deficitMinutes": deficit,
                        "deficitHours": round(deficit / 60.0, 1),
                        "datesBeforeDeadline": dates_before
                    })

        return {
            "timetable": scheduled_entries,
            "unscheduled": unscheduled_tasks,
            "overload": overload_analysis,
            "risks": task_risks,
            "shortfalls": shortfalls
        }

    def simulate_addition(self, tasks, fixed_events, availability_list, new_task, start_date_str=None, current_time=None):

        """
        What-If Simulation (2.4 Fix):
        - Checks if new_task has '_id', generates one if missing
        - Converts tasks cursor to list and creates deepcopy
        - Adds new_task to copied list
        - Generates schedule with copied tasks
        """
        if not start_date_str:
            start_date_str = (current_time.date() if isinstance(current_time, datetime) else date.today()).strftime("%Y-%m-%d")

        # Convert cursor or iterable to list
        tasks_list = list(tasks) if not isinstance(tasks, list) else tasks

        # Create deep copy
        copied_tasks = copy.deepcopy(tasks_list)
        copied_events = copy.deepcopy(list(fixed_events) if not isinstance(fixed_events, list) else fixed_events)
        copied_avail = copy.deepcopy(list(availability_list) if not isinstance(availability_list, list) else availability_list)

        # Prepare new_task
        sim_task = copy.deepcopy(new_task)
        if "_id" not in sim_task and "id" not in sim_task:
            sim_task["_id"] = str(uuid.uuid4())
        elif "_id" not in sim_task and "id" in sim_task:
            sim_task["_id"] = sim_task["id"]

        copied_tasks.append(sim_task)

        result = self.generate(copied_tasks, copied_events, copied_avail, start_date_str, current_time=current_time)

        new_task_id = str(sim_task.get("_id", sim_task.get("id", "")))
        new_task_title = sim_task.get("title", "")
        new_task_scheduled = [s for s in result["timetable"] if s.get("taskId") == new_task_id or new_task_title in s.get("title", "")]

        total_sched_dur = sum(s["duration"] for s in new_task_scheduled)
        req_dur = int(sim_task.get("estimatedDuration", 60))

        fits = total_sched_dur >= req_dur

        suggestions = []
        if not fits:
            suggestions = [
                {
                    "option": 1,
                    "title": "Move low-priority tasks",
                    "description": "Postpone low-priority tasks scheduled this week to free up 2+ hours."
                },
                {
                    "option": 2,
                    "title": "Move flexible tasks to weekend",
                    "description": "Shift non-urgent study/project tasks to Saturday or Sunday."
                },
                {
                    "option": 3,
                    "title": "Extend available hours",
                    "description": "Add an extra 1-hour evening availability slot (e.g. 22:00 - 23:00)."
                },
                {
                    "option": 4,
                    "title": "Split task across multiple days",
                    "description": "Allow splitting task into smaller 30-minute subtasks."
                }
            ]

        return {
            "fits": fits,
            "scheduledMinutes": total_sched_dur,
            "requiredMinutes": req_dur,
            "proposedSchedule": result["timetable"],
            "suggestions": suggestions,
            "message": f"✓ Task '{new_task_title}' fits perfectly into schedule!" if fits else f"⚠️ Task '{new_task_title}' cannot completely fit (Scheduled {total_sched_dur}/{req_dur} mins)."
        }

    def validate_move(self, move_data, current_schedule, fixed_events, availability_list, tasks):
        target_date_str = move_data.get("targetDate")
        target_time_str = move_data.get("targetTime")
        item_id = move_data.get("itemId")
        task_id = move_data.get("taskId")
        subtask_id = move_data.get("subtaskId")

        target_item = None
        for entry in current_schedule:
            if entry["id"] == item_id or (str(entry.get("taskId")) == str(task_id) and str(entry.get("subtaskId")) == str(subtask_id)):
                target_item = entry
                break

        if not target_item:
            return {"valid": False, "reason": "Target timetable item not found."}

        dur = target_item["duration"]
        t_date = datetime.strptime(target_date_str, "%Y-%m-%d").date()
        st_time = self._parse_time(target_time_str)
        st_dt = datetime.combine(t_date, st_time)
        et_dt = st_dt + timedelta(minutes=dur)
        et_time_str = et_dt.strftime("%H:%M")
        day_name = self.get_day_name(t_date)

        avail_map = {item.get("day"): item.get("slots", []) for item in availability_list}
        day_slots = avail_map.get(day_name, [])
        inside_avail = False
        for slot in day_slots:
            slot_st = self._parse_time(slot["start"])
            slot_et = self._parse_time(slot["end"])
            slot_st_dt = datetime.combine(t_date, slot_st)
            slot_et_dt = datetime.combine(t_date, slot_et)
            if st_dt >= slot_st_dt and et_dt <= slot_et_dt:
                inside_avail = True
                break

        if not inside_avail:
            return {
                "valid": False,
                "reason": f"Time slot {target_time_str} - {et_time_str} is outside your defined Available Hours for {day_name}."
            }

        for ev in fixed_events:
            ev_date = ev.get("date")
            ev_days = ev.get("recurringDays", [])
            is_on_day = (ev_date == target_date_str) or (day_name in ev_days)

            if is_on_day:
                ev_st = datetime.combine(t_date, self._parse_time(ev["startTime"]))
                ev_et = datetime.combine(t_date, self._parse_time(ev["endTime"]))
                if st_dt < ev_et and et_dt > ev_st:
                    return {
                        "valid": False,
                        "reason": f"Move overlaps fixed event '{ev.get('title')}' ({ev.get('startTime')} - {ev.get('endTime')})."
                    }

        for entry in current_schedule:
            if entry["id"] == target_item["id"]:
                continue
            if entry["date"] == target_date_str:
                e_st = datetime.combine(t_date, self._parse_time(entry["startTime"]))
                e_et = datetime.combine(t_date, self._parse_time(entry["endTime"]))
                if st_dt < e_et and et_dt > e_st:
                    return {
                        "valid": False,
                        "reason": f"Move overlaps scheduled task '{entry['title']}' ({entry['startTime']} - {entry['endTime']})."
                    }

        if subtask_id:
            parent = next((t for t in tasks if str(t.get("_id")) == str(task_id) or str(t.get("id")) == str(task_id)), None)
            if parent and parent.get("subtasks"):
                subtasks_sorted = sorted(parent["subtasks"], key=lambda s: s.get("order", 1))
                curr_sub_order = next((s.get("order", 1) for s in subtasks_sorted if str(s.get("id") or s.get("title")) == str(subtask_id)), 1)

                for entry in current_schedule:
                    if str(entry.get("taskId")) == str(task_id) and entry.get("subtaskId"):
                        other_sub_id = entry["subtaskId"]
                        other_sub_order = next((s.get("order", 1) for s in subtasks_sorted if str(s.get("id") or s.get("title")) == str(other_sub_id)), 1)
                        other_st_dt = datetime.combine(datetime.strptime(entry["date"], "%Y-%m-%d").date(), self._parse_time(entry["startTime"]))

                        if other_sub_order < curr_sub_order and st_dt < other_st_dt:
                            return {
                                "valid": False,
                                "reason": f"Subtask sequence violation: Cannot move subtask order {curr_sub_order} before subtask order {other_sub_order}."
                            }
                        elif other_sub_order > curr_sub_order and st_dt > other_st_dt:
                            return {
                                "valid": False,
                                "reason": f"Subtask sequence violation: Subtask order {curr_sub_order} must be scheduled before subtask order {other_sub_order}."
                            }

        parent = next((t for t in tasks if str(t.get("_id")) == str(task_id) or str(t.get("id")) == str(task_id)), None)
        if parent and parent.get("deadline"):
            deadline_dt = self._parse_datetime(parent["deadline"])
            if et_dt > deadline_dt:
                return {
                    "valid": False,
                    "reason": f"Move violates deadline ({deadline_dt.strftime('%Y-%m-%d %H:%M')}) for task '{parent.get('title')}'."
                }

        updated_item = dict(target_item)
        updated_item["date"] = target_date_str
        updated_item["startTime"] = target_time_str
        updated_item["endTime"] = et_time_str

        return {
            "valid": True,
            "updatedItem": updated_item,
            "reason": "Move valid and applied successfully."
        }
