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

if __name__ == '__main__':
    unittest.main()
