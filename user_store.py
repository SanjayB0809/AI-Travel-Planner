"""
user_store.py — User management & authentication for AI Travel Planner.
Stores user credentials securely with password hashing in data/users.json.
"""

import os
import json
import threading
from werkzeug.security import generate_password_hash, check_password_hash

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
USERS_FILE = os.path.join(BASE_DIR, "data", "users.json")
_lock = threading.Lock()


def _ensure_users_file():
    os.makedirs(os.path.dirname(USERS_FILE), exist_ok=True)
    if not os.path.exists(USERS_FILE):
        # Create default users file with a demo user
        demo_user = {
            "username": "demo",
            "email": "demo@travelplanner.com",
            "full_name": "Alex Traveler",
            "password_hash": generate_password_hash("password123"),
            "created_at": "2026-01-01 00:00:00"
        }
        initial_data = {"demo": demo_user}
        with open(USERS_FILE, "w", encoding="utf-8") as f:
            json.dump(initial_data, f, indent=2)


def _read_users():
    _ensure_users_file()
    try:
        with open(USERS_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def _write_users(users_dict):
    os.makedirs(os.path.dirname(USERS_FILE), exist_ok=True)
    with open(USERS_FILE, "w", encoding="utf-8") as f:
        json.dump(users_dict, f, indent=2)


def register_user(username, email, password, full_name):
    """
    Registers a new user.
    Returns (success: bool, message: str, user_data: dict)
    """
    username = username.strip().lower()
    email = email.strip().lower()
    full_name = full_name.strip()

    if not username or len(username) < 3:
        return False, "Username must be at least 3 characters long.", None
    if not password or len(password) < 4:
        return False, "Password must be at least 4 characters long.", None
    if not full_name:
        return False, "Full name is required.", None

    with _lock:
        users = _read_users()
        if username in users:
            return False, "Username already exists. Please pick another.", None

        for user_key, user in users.items():
            if user.get("email", "").lower() == email and email != "":
                return False, "An account with this email already exists.", None

        new_user = {
            "username": username,
            "email": email,
            "full_name": full_name,
            "password_hash": generate_password_hash(password),
        }
        users[username] = new_user
        _write_users(users)

    return True, "Registration successful!", new_user


def authenticate_user(username_or_email, password):
    """
    Authenticates a user by username or email and password.
    Returns (user_dict or None, message: str)
    """
    query = username_or_email.strip().lower()
    if not query or not password:
        return None, "Please fill in all fields."

    with _lock:
        users = _read_users()
        found_user = None

        # Check exact username match
        if query in users:
            found_user = users[query]
        else:
            # Check email match
            for u in users.values():
                if u.get("email", "").lower() == query:
                    found_user = u
                    break

        if not found_user:
            return None, "Invalid username/email or password."

        if check_password_hash(found_user["password_hash"], password):
            return found_user, "Authentication successful."
        else:
            return None, "Invalid username/email or password."


def get_user(username):
    if not username:
        return None
    users = _read_users()
    return users.get(username.lower())
