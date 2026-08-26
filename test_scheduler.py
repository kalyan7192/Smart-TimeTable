import unittest
from datetime import date, timedelta
from scheduler import IntelligentScheduler

class TestSchedulerEngine(unittest.TestCase):
    def setUp(self):
        self.scheduler = IntelligentScheduler()
        self.today = date.today().strftime("%Y-%m-%d")

    def test_subtask_order_and_gaps(self):
        fixed_events = [
            {
                "title": "College",
                "startTime": "09:00",
                "endTime": "14:00",
                "recurringDays": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
            }
        ]
        availability = [
            {
                "day": "Monday",
                "slots": [{"start": "06:00", "end": "08:00"}, {"start": "15:00", "end": "18:00"}]
            }
        ]
        tasks = [
            {
                "id": "t1",
                "title": "Task A",
                "priority": "high",
                "deadline": (date.today() + timedelta(days=2)).strftime("%Y-%m-%d"),
                "estimatedDuration": 120,
                "completed": False,
                "subtasks": [
                    {"id": "s1", "title": "Subtask A1", "duration": 30, "order": 1, "completed": False},
                    {"id": "s2", "title": "Subtask A2", "duration": 30, "order": 2, "completed": False},
                    {"id": "s3", "title": "Subtask A3", "duration": 30, "order": 3, "completed": False},
                    {"id": "s4", "title": "Subtask A4", "duration": 30, "order": 4, "completed": False}
                ]
            }
        ]

        result = self.scheduler.generate(tasks, fixed_events, availability, self.today, 5)
        self.assertIn("timetable", result)
        self.assertIn("risks", result)
        self.assertIn("overload", result)

        sched = result["timetable"]
        t1_items = [s for s in sched if s["taskId"] == "t1"]
        for i in range(len(t1_items) - 1):
            curr_item = t1_items[i]
            next_item = t1_items[i + 1]
            curr_start = curr_item["date"] + " " + curr_item["startTime"]
            next_start = next_item["date"] + " " + next_item["startTime"]
            self.assertLessEqual(curr_start, next_start)

    def test_what_if_simulation_deepcopy(self):
        fixed_events = []
        availability = [
            {
                "day": "Monday",
                "slots": [{"start": "08:00", "end": "12:00"}]
            }
        ]
        tasks = [
            {
                "id": "t1",
                "title": "Existing Task",
                "priority": "medium",
                "deadline": (date.today() + timedelta(days=2)).strftime("%Y-%m-%d"),
                "estimatedDuration": 60,
                "completed": False
            }
        ]

        new_sim_task = {
            "title": "New Sim Task",
            "priority": "high",
            "deadline": (date.today() + timedelta(days=1)).strftime("%Y-%m-%d"),
            "estimatedDuration": 60
        }

        # Check simulation
        sim_res = self.scheduler.simulate_addition(tasks, fixed_events, availability, new_sim_task, self.today)
        self.assertIn("fits", sim_res)
        self.assertIn("suggestions", sim_res)
        # Verify original tasks list length unchanged
        self.assertEqual(len(tasks), 1)

    def test_weekly_recurring_tasks_sat_mon(self):
        """Test recurring tasks on Saturday and Monday."""
        from datetime import datetime
        availability = [
            {"day": "Working Day", "slots": [{"start": "08:00", "end": "12:00"}, {"start": "14:00", "end": "18:00"}]},
            {"day": "Holiday", "slots": [{"start": "09:00", "end": "13:00"}, {"start": "15:00", "end": "18:00"}]}
        ]
        tasks = [
            {
                "id": "rec_sat_mon",
                "title": "Weekend & Monday Review",
                "isRecurring": True,
                "recurringType": "weekly_days",
                "recurringDays": ["Saturday", "Monday"],
                "estimatedDuration": 60,
                "priority": "high",
                "allowSplit": True
            }
        ]
        result = self.scheduler.generate(tasks, [], availability, "2026-08-24", 14, current_time=datetime(2026, 8, 24, 7, 0))
        sched = result["timetable"]
        rec_items = [s for s in sched if s.get("taskId") == "rec_sat_mon"]
        self.assertGreater(len(rec_items), 0)
        
        # Check all dates are Saturday or Monday
        for item in rec_items:
            dt = datetime.strptime(item["date"], "%Y-%m-%d")
            day_name = dt.strftime("%A")
            self.assertIn(day_name, ["Saturday", "Monday"])
            self.assertTrue(item.get("isRecurring"))
            self.assertEqual(item.get("recurringType"), "weekly_days")

    def test_monthly_recurring_tasks_by_date(self):
        """Test recurring tasks on a specific date of every month (e.g. 5th and 15th)."""
        from datetime import datetime
        availability = [
            {"day": "Working Day", "slots": [{"start": "09:00", "end": "17:00"}]},
            {"day": "Holiday", "slots": [{"start": "10:00", "end": "16:00"}]}
        ]
        tasks = [
            {
                "id": "rec_month_15",
                "title": "Monthly Audit",
                "isRecurring": True,
                "recurringType": "monthly_date",
                "recurringMonthDay": 15,
                "estimatedDuration": 90,
                "priority": "high",
                "specificTiming": True,
                "specificStartTime": "10:00"
            }
        ]
        result = self.scheduler.generate(tasks, [], availability, "2026-08-01", 30, current_time=datetime(2026, 8, 1, 8, 0))
        sched = result["timetable"]
        rec_items = [s for s in sched if s.get("taskId") == "rec_month_15"]
        self.assertGreater(len(rec_items), 0)
        for item in rec_items:
            self.assertEqual(item["date"], "2026-08-15")
            self.assertEqual(item["startTime"], "10:00")
            self.assertEqual(item["endTime"], "11:30")
            self.assertTrue(item.get("isPinned"))
            self.assertTrue(item.get("isRecurring"))

    def test_system_time_trims_past_morning_slots(self):
        """Test that if system time is 14:00 on today, tasks are NOT scheduled in morning past hours (e.g. 06:00-13:00)."""
        from datetime import datetime
        availability = [
            {"day": "Working Day", "slots": [
                {"start": "06:00", "end": "08:00"},
                {"start": "09:00", "end": "13:00"},
                {"start": "14:00", "end": "18:00"},
                {"start": "20:00", "end": "22:00"}
            ]}
        ]
        tasks = [
            {
                "id": "t_afternoon",
                "title": "Afternoon Urgent Task",
                "priority": "high",
                "deadline": "2026-08-26",
                "estimatedDuration": 60,
                "completed": False
            }
        ]
        # Simulate system time at 14:02 PM on 2026-08-26 (Wednesday)
        sim_now = datetime(2026, 8, 26, 14, 2, 0)
        result = self.scheduler.generate(tasks, [], availability, "2026-08-26", 3, current_time=sim_now)
        sched = result["timetable"]
        t_items = [s for s in sched if s.get("taskId") == "t_afternoon"]
        self.assertGreater(len(t_items), 0)
        for item in t_items:
            if item["date"] == "2026-08-26":
                # Start time must be >= 14:15 (trimmed morning slots)
                self.assertGreaterEqual(item["startTime"], "14:15")
                print(f"[TEST VERIFICATION] Task correctly scheduled at {item['date']} {item['startTime']} - {item['endTime']} (>= 14:15)")

if __name__ == '__main__':
    unittest.main()
