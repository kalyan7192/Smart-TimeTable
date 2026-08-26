import os
from datetime import datetime, date, timedelta
from database import db

def seed():
    print("Seeding database with realistic initial data...")

    # 1. Clear existing
    db.tasks.delete_many()
    db.fixed_events.delete_many()
    db.availability.delete_many()
    db.schedules.delete_many()
    db.settings.delete_many()

    today = date.today()
    today_str = today.strftime("%Y-%m-%d")
    tomorrow_str = (today + timedelta(days=1)).strftime("%Y-%m-%d")
    next_week_str = (today + timedelta(days=5)).strftime("%Y-%m-%d")
    yesterday_str = (today - timedelta(days=1)).strftime("%Y-%m-%d")

    # 2. Seed Settings (Part 9.1)
    default_settings = {
        "defaultWorkingHours": {"start": "09:00", "end": "17:00"},
        "minimumDuration": 15,
        "autoGenerate": True,
        "showFreeTime": True,
        "updatedAt": datetime.now().isoformat()
    }
    db.settings.insert_one(default_settings)

    # 3. Seed Fixed Events
    fixed_events = [
        {
            "title": "College Classes",
            "startTime": "09:00",
            "endTime": "14:00",
            "category": "Education",
            "recurringDays": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
        },
        {
            "title": "Lunch Break",
            "startTime": "14:00",
            "endTime": "15:00",
            "category": "Break",
            "recurringDays": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
        },
        {
            "title": "Evening Gym Session",
            "startTime": "18:00",
            "endTime": "19:00",
            "category": "Health",
            "recurringDays": ["Monday", "Wednesday", "Friday"]
        },
        {
            "title": "Family Dinner",
            "startTime": "20:30",
            "endTime": "21:00",
            "category": "Personal",
            "recurringDays": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
        }
    ]
    for ev in fixed_events:
        db.fixed_events.insert_one(ev)

    # 4. Seed Availability Slots (Mon - Sun)
    availability = [
        {
            "day": "Monday",
            "slots": [{"start": "06:00", "end": "08:00"}, {"start": "16:00", "end": "18:00"}, {"start": "20:00", "end": "22:00"}]
        },
        {
            "day": "Tuesday",
            "slots": [{"start": "06:00", "end": "08:00"}, {"start": "15:00", "end": "18:00"}, {"start": "20:00", "end": "22:00"}]
        },
        {
            "day": "Wednesday",
            "slots": [{"start": "06:00", "end": "08:00"}, {"start": "16:00", "end": "18:00"}, {"start": "20:00", "end": "22:00"}]
        },
        {
            "day": "Thursday",
            "slots": [{"start": "06:00", "end": "08:00"}, {"start": "16:00", "end": "18:00"}, {"start": "20:00", "end": "22:00"}]
        },
        {
            "day": "Friday",
            "slots": [{"start": "06:00", "end": "08:00"}, {"start": "16:00", "end": "18:00"}, {"start": "20:00", "end": "22:00"}]
        },
        {
            "day": "Saturday",
            "slots": [{"start": "08:00", "end": "12:00"}, {"start": "14:00", "end": "18:00"}]
        },
        {
            "day": "Sunday",
            "slots": [{"start": "09:00", "end": "13:00"}, {"start": "15:00", "end": "17:00"}]
        }
    ]
    for avail in availability:
        db.availability.insert_one(avail)

    # 5. Seed Tasks with Subtasks & Deadlines
    tasks = [
        {
            "title": "Python Project",
            "description": "Full-stack web application development and testing",
            "category": "Project",
            "priority": "high",
            "deadline": tomorrow_str,
            "estimatedDuration": 180,
            "remainingDuration": 180,
            "allowSplit": True,
            "completed": False,
            "subtasks": [
                {"id": "sub_1", "title": "Database Design", "duration": 30, "order": 1, "completed": False},
                {"id": "sub_2", "title": "Backend Development", "duration": 60, "order": 2, "completed": False},
                {"id": "sub_3", "title": "API Testing", "duration": 30, "order": 3, "completed": False},
                {"id": "sub_4", "title": "Documentation", "duration": 60, "order": 4, "completed": False}
            ]
        },
        {
            "title": "DSA Assignment",
            "description": "Binary search trees and dynamic programming problems",
            "category": "Study",
            "priority": "high",
            "deadline": today_str,
            "estimatedDuration": 120,
            "remainingDuration": 120,
            "allowSplit": True,
            "completed": False,
            "subtasks": [
                {"id": "sub_5", "title": "Tree Traversal Problems", "duration": 60, "order": 1, "completed": False},
                {"id": "sub_6", "title": "DP Knapsack Problems", "duration": 60, "order": 2, "completed": False}
            ]
        },
        {
            "title": "DBMS Revision",
            "description": "SQL normalization, indexing, and ACID transactions",
            "category": "Study",
            "priority": "medium",
            "deadline": next_week_str,
            "estimatedDuration": 90,
            "remainingDuration": 90,
            "allowSplit": True,
            "completed": False,
            "subtasks": []
        },
        {
            "title": "Research Paper Reading",
            "description": "Review recent transformer architecture paper",
            "category": "Personal",
            "priority": "low",
            "deadline": next_week_str,
            "estimatedDuration": 60,
            "remainingDuration": 60,
            "allowSplit": True,
            "completed": True,
            "subtasks": []
        }
    ]
    for t in tasks:
        db.tasks.insert_one(t)

    print("Initial seed data inserted successfully!")

if __name__ == "__main__":
    seed()
