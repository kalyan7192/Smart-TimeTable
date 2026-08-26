import os
from pymongo import MongoClient
import certifi

# MongoDB Atlas Connection URI provided by user
MONGODB_URI = os.environ.get(
    "MONGODB_URI",
    os.environ.get("MONGO_URI", "mongodb+srv://kalyannagendra1234_db_user:o2eRO2YrlSODpkUV@smarttimetable.aeedvw6.mongodb.net/smarttimetable?retryWrites=true&w=majority")
)
DB_NAME = "smarttimetable"

class Database:
    def __init__(self, uri=None):
        self.uri = uri or MONGODB_URI
        self.client = None
        self.db = None
        self._init_db()

    def _init_db(self):
        try:
            # Connect to MongoDB Atlas with TLS certificate verification
            self.client = MongoClient(
                self.uri,
                serverSelectionTimeoutMS=8000,
                tlsCAFile=certifi.where() if hasattr(certifi, 'where') else None
            )
            # Test connection
            self.client.admin.command('ping')
            # Select default smarttimetable database
            self.db = self.client[DB_NAME]
            print(f"[MONGODB ATLAS] Connected successfully to database '{DB_NAME}' on MongoDB Atlas!")
        except Exception as e:
            print(f"[MONGODB ATLAS ERROR] Connection failed: {e}")
            raise RuntimeError(f"Failed to connect to MongoDB Atlas at {self.uri}: {e}")

    def __getattr__(self, name):
        if self.db is not None:
            return self.db[name]
        raise AttributeError(f"Database has no collection or attribute '{name}'")

    @property
    def tasks(self):
        return self.db.tasks

    @property
    def fixed_events(self):
        return self.db.fixed_events

    @property
    def availability(self):
        return self.db.availability

    @property
    def schedules(self):
        return self.db.schedules

    @property
    def analytics(self):
        return self.db.analytics

    @property
    def settings(self):
        return self.db.settings

    @property
    def holidays(self):
        return self.db.holidays

    @property
    def date_availability(self):
        return self.db.date_availability

db = Database()


