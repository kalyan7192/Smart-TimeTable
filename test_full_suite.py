import unittest
import json
from datetime import date, timedelta
from app import app, db, find_task_by_id

class TestFullApplicationSuite(unittest.TestCase):
    def setUp(self):
        self.app = app.test_client()
        self.app.testing = True
        self.today = date.today().strftime("%Y-%m-%d")
        # Backup live data to prevent tests from mutating user records
        self.orig_avail = [dict(a) for a in db.availability.find()]
        self.orig_settings = [dict(s) for s in db.settings.find()]

    def tearDown(self):
        # Restore live data
        if hasattr(self, 'orig_avail') and self.orig_avail:
            db.availability.delete_many({})
            for a in self.orig_avail:
                db.availability.insert_one(a)
        if hasattr(self, 'orig_settings') and self.orig_settings:
            db.settings.delete_many({})
            for s in self.orig_settings:
                db.settings.insert_one(s)

    def test_01_health_and_index(self):
        """Test home page loads with Smart TimeTable title."""
        response = self.app.get('/')
        self.assertEqual(response.status_code, 200)
        self.assertIn(b'Smart TimeTable', response.data)
        self.assertEqual(response.headers.get('Access-Control-Allow-Origin'), '*')

    def test_02_task_crud_and_id_helper(self):
        """Test complete Task CRUD lifecycle, subtasks, specific timing."""
        task_data = {
            "title": "Suite Test Task",
            "description": "Integration test description",
            "category": "Study",
            "priority": "high",
            "deadline": (date.today() + timedelta(days=3)).strftime("%Y-%m-%d"),
            "estimatedDuration": 120,
            "allowSplit": True,
            "specificTiming": True,
            "specificDate": self.today,
            "specificTime": "15:00",
            "subtasks": [
                {"title": "Subtask 1", "duration": 60, "order": 1, "completed": False},
                {"title": "Subtask 2", "duration": 60, "order": 2, "completed": False}
            ]
        }
        create_res = self.app.post('/api/tasks', data=json.dumps(task_data), content_type='application/json')
        self.assertEqual(create_res.status_code, 201)
        res_json = json.loads(create_res.data)
        self.assertTrue(res_json["success"])
        task_id = res_json["id"]

        # Test find_task_by_id
        found_doc, filter_q = find_task_by_id(task_id)
        self.assertIsNotNone(found_doc)

        # Get
        get_res = self.app.get('/api/tasks')
        self.assertEqual(get_res.status_code, 200)

        # Update
        update_res = self.app.put(f'/api/tasks/{task_id}', data=json.dumps({"priority": "medium", "completed": False}), content_type='application/json')
        self.assertEqual(update_res.status_code, 200)

        # Reschedule
        resched_res = self.app.post(f'/api/tasks/{task_id}/reschedule', data=json.dumps({"remainingDuration": 45}), content_type='application/json')
        self.assertEqual(resched_res.status_code, 200)

        # Delete
        del_res = self.app.delete(f'/api/tasks/{task_id}')
        self.assertEqual(del_res.status_code, 200)

    def test_03_fixed_events_with_applies_to(self):
        """Test Fixed Events CRUD lifecycle with appliesTo."""
        event_data = {
            "title": "Suite Fixed Event",
            "startTime": "10:00",
            "endTime": "11:00",
            "category": "Work",
            "appliesTo": ["working_day", "holiday"]
        }
        create_res = self.app.post('/api/fixed-events', data=json.dumps(event_data), content_type='application/json')
        self.assertEqual(create_res.status_code, 201)
        event_id = json.loads(create_res.data)["id"]

        get_res = self.app.get('/api/fixed-events')
        self.assertEqual(get_res.status_code, 200)

        # Test Editing / Updating Fixed Event
        update_data = {
            "title": "Suite Fixed Event Updated",
            "startTime": "09:30",
            "endTime": "11:30",
            "category": "Education",
            "appliesTo": ["working_day"]
        }
        put_res = self.app.put(f'/api/fixed-events/{event_id}', data=json.dumps(update_data), content_type='application/json')
        self.assertEqual(put_res.status_code, 200)
        put_json = json.loads(put_res.data)
        self.assertTrue(put_json["success"])
        self.assertEqual(put_json["event"]["title"], "Suite Fixed Event Updated")
        self.assertEqual(put_json["event"]["startTime"], "09:30")
        self.assertEqual(put_json["event"]["category"], "Education")

        del_res = self.app.delete(f'/api/fixed-events/{event_id}')
        self.assertEqual(del_res.status_code, 200)

    def test_04_availability_api(self):
        """Test Availability settings for Working Day & Holiday."""
        avail_data = [
            {"day": "Working Day", "slots": [{"start": "06:00", "end": "08:00"}, {"start": "16:00", "end": "18:00"}]},
            {"day": "Holiday", "slots": [{"start": "09:00", "end": "13:00"}, {"start": "15:00", "end": "18:00"}]}
        ]
        post_res = self.app.post('/api/availability', data=json.dumps(avail_data), content_type='application/json')
        self.assertEqual(post_res.status_code, 200)

        get_res = self.app.get('/api/availability')
        self.assertEqual(get_res.status_code, 200)

    def test_05_settings_api(self):
        """Test Settings API endpoints."""
        settings_payload = {
            "minimumDuration": 15,
            "autoGenerate": True,
            "showFreeTime": True,
            "weeklyOffDays": ["Saturday", "Sunday"]
        }
        post_res = self.app.post('/api/settings', data=json.dumps(settings_payload), content_type='application/json')
        self.assertEqual(post_res.status_code, 200)
        res_json = json.loads(post_res.data)
        self.assertTrue(res_json["success"])

        get_res = self.app.get('/api/settings')
        self.assertEqual(get_res.status_code, 200)
        get_json = json.loads(get_res.data)
        self.assertEqual(get_json["minimumDuration"], 15)

    def test_06_analytics_api(self):
        """Test Analytics calculation."""
        analytics_res = self.app.get('/api/analytics')
        self.assertEqual(analytics_res.status_code, 200)
        data = json.loads(analytics_res.data)
        self.assertIn("totalTasks", data)
        self.assertIn("averageProgress", data)
        self.assertIn("hoursPlanned", data)
        self.assertIn("hoursCompleted", data)
        self.assertIn("dailyAnalytics", data)

    def test_07_what_if_and_scheduler(self):
        """Test What-If simulation and timetable generator."""
        sim_data = {
            "task": {
                "title": "Simulation Test Task",
                "estimatedDuration": 90,
                "priority": "high",
                "deadline": (date.today() + timedelta(days=2)).strftime("%Y-%m-%d"),
                "category": "Project",
                "allowSplit": True
            },
            "startDate": self.today
        }
        sim_res = self.app.post('/api/what-if', data=json.dumps(sim_data), content_type='application/json')
        self.assertEqual(sim_res.status_code, 200)
        res_json = json.loads(sim_res.data)
        self.assertIn("fits", res_json)

        gen_res = self.app.post('/api/generate-timetable', data=json.dumps({"startDate": self.today, "days": 7}), content_type='application/json')
        self.assertEqual(gen_res.status_code, 200)

    def test_08_recurring_tasks_full_integration(self):
        """Test creating, updating, and generating schedule for recurring tasks (day-based and month-date based)."""
        # 1. Weekly recurring on Saturday & Monday
        sat_mon_task = {
            "title": "Weekend & Monday Sync",
            "category": "Work",
            "priority": "high",
            "estimatedDuration": 60,
            "allowSplit": True,
            "isRecurring": True,
            "recurringType": "weekly_days",
            "recurringDays": ["Saturday", "Monday"]
        }
        res1 = self.app.post('/api/tasks', data=json.dumps(sat_mon_task), content_type='application/json')
        self.assertEqual(res1.status_code, 201)
        task1_id = json.loads(res1.data)["id"]

        # 2. Monthly recurring on 15th
        month_task = {
            "title": "Mid-Month Budget Review",
            "category": "Personal",
            "priority": "medium",
            "estimatedDuration": 45,
            "allowSplit": False,
            "isRecurring": True,
            "recurringType": "monthly_date",
            "recurringMonthDay": 15,
            "specificTiming": True,
            "specificStartTime": "10:00"
        }
        res2 = self.app.post('/api/tasks', data=json.dumps(month_task), content_type='application/json')
        self.assertEqual(res2.status_code, 201)
        task2_id = json.loads(res2.data)["id"]

        # 3. Generate Timetable over 30 days
        gen_res = self.app.post('/api/generate-timetable', data=json.dumps({"startDate": "2026-08-01", "days": 30, "clientNow": "2026-08-01T08:00:00"}), content_type='application/json')
        self.assertEqual(gen_res.status_code, 200)
        gen_data = json.loads(gen_res.data)
        
        # Check timetable contains recurring tasks
        t1_sched = [s for s in gen_data.get("timetable", []) if s.get("taskId") == task1_id]
        self.assertGreater(len(t1_sched), 0)
        for s in t1_sched:
            self.assertTrue(s.get("isRecurring"))
            self.assertEqual(s.get("recurringType"), "weekly_days")

        t2_sched = [s for s in gen_data.get("timetable", []) if s.get("taskId") == task2_id]
        self.assertGreater(len(t2_sched), 0)
        for s in t2_sched:
            self.assertTrue(s.get("isRecurring"))
            self.assertEqual(s.get("date"), "2026-08-15")
            self.assertEqual(s.get("startTime"), "10:00")

        # Cleanup test tasks
        self.app.delete(f'/api/tasks/{task1_id}')
        self.app.delete(f'/api/tasks/{task2_id}')

    def test_09_current_system_time_trims_morning_hours(self):
        """Test that tasks added at 14:00 are scheduled from afternoon onwards, not morning past hours."""
        task_data = {
            "title": "Real Time Afternoon Test",
            "priority": "high",
            "deadline": self.today,
            "estimatedDuration": 60,
            "allowSplit": False,
            "clientNow": f"{self.today}T14:00:00"
        }
        res = self.app.post('/api/tasks', data=json.dumps(task_data), content_type='application/json')
        self.assertEqual(res.status_code, 201)
        task_id = json.loads(res.data)["id"]

        gen_res = self.app.post('/api/generate-timetable', data=json.dumps({
            "startDate": self.today,
            "days": 3,
            "clientNow": f"{self.today}T14:00:00"
        }), content_type='application/json')
        self.assertEqual(gen_res.status_code, 200)
        gen_data = json.loads(gen_res.data)

        scheduled = [s for s in gen_data.get("timetable", []) if s.get("taskId") == task_id]
        self.assertGreater(len(scheduled), 0)
        for s in scheduled:
            if s["date"] == self.today:
                self.assertGreaterEqual(s["startTime"], "14:00")

        self.app.delete(f'/api/tasks/{task_id}')

if __name__ == '__main__':
    unittest.main()
