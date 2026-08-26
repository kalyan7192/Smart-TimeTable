import unittest
import json
from datetime import date, timedelta
from app import app, db, find_task_by_id

class TestFullApplicationSuite(unittest.TestCase):
    def setUp(self):
        self.app = app.test_client()
        self.app.testing = True
        self.today = date.today().strftime("%Y-%m-%d")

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

if __name__ == '__main__':
    unittest.main()
