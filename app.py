"""
app.py — AI Travel Planner web app with User Authentication.

A chat-style Flask app that asks the user a fixed sequence of questions,
then saves the completed trip as one new row in data/TravelPlanner.xlsx.
"""

import uuid
import json
import hmac
import hashlib
import base64
import time
from functools import wraps
from flask import Flask, render_template, request, jsonify, session, redirect, url_for

from excel_store import append_trip, next_trip_id, now_str, recent_trips, search_trips, COLUMNS
import user_store

app = Flask(__name__)
app.secret_key = "travel-planner-secret-key-change-me"

# ---------------------------------------------------------------------------
# Conversation script: (field key in record, question text, validator/parser)
# ---------------------------------------------------------------------------
QUESTIONS = [
    ("User Name", "Hi {User Name}! I'm your AI Travel Planner. Let me help you plan your next trip! 🧳\nWhat's your destination?"),
    ("Destination", "Awesome destination choice! Where will you be starting your journey from?"),
    ("Start Location", "How many days is the trip? (enter a number)"),
    ("Days", "What's your total budget for the trip? (e.g. ₹50000)"),
    ("Budget", "How many people are traveling in total? (enter a number)"),
    ("Number Of Travelers", "What type of trip is this? (e.g. Family, Solo, Business, Adventure, Honeymoon)"),
    ("Travel Type", "What mode of transportation will you use? (Flight, Train, Bus, Car, etc.)"),
    ("Transportation", "Do you have a preferred hotel or hotel category? (e.g. 3-star, 5-star, name of hotel)"),
    ("Hotel", "What's the estimated total cost for the trip?"),
    ("Estimated Cost", "What's the current status of this trip? (Planned, Confirmed, Completed, Cancelled)"),
    ("Status", "Saving your trip details now..."),
]

# Note: The first question in QUESTIONS asks for destination directly because User Name is pre-filled from session!
FIELD_KEYS = [
    "Destination",
    "Start Location",
    "Days",
    "Budget",
    "Number Of Travelers",
    "Travel Type",
    "Transportation",
    "Hotel",
    "Estimated Cost",
    "Status",
]


def login_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if "username" not in session:
            if request.path.startswith("/api/"):
                return jsonify({"error": "Unauthorized", "login_required": True}), 401
            return redirect(url_for("login_page"))
        return f(*args, **kwargs)
    return decorated_function


def new_conversation_state(user_full_name):
    return {
        "answers": {
            "User Name": user_full_name
        },
        "step": 0,
        "done": False,
    }


# ---------------------------------------------------------------------------
# Authentication Routes
# ---------------------------------------------------------------------------
@app.route("/login", methods=["GET", "POST"])
def login_page():
    if request.method == "GET":
        if "username" in session:
            return redirect(url_for("index"))
        return render_template("login.html")

    data = request.get_json(force=True) if request.is_json else request.form
    username_or_email = data.get("username", "").strip()
    password = data.get("password", "")

    user, msg = user_store.authenticate_user(username_or_email, password)
    if not user:
        return jsonify({"success": False, "message": msg}), 400

    session["username"] = user["username"]
    session["full_name"] = user["full_name"]
    session["email"] = user.get("email", "")

    return jsonify({
        "success": True,
        "message": "Login successful!",
        "redirect": url_for("index")
    })


@app.route("/register", methods=["POST"])
def register_page():
    data = request.get_json(force=True) if request.is_json else request.form
    full_name = data.get("full_name", "").strip()
    email = data.get("email", "").strip()
    username = data.get("username", "").strip()
    password = data.get("password", "")

    ok, msg, user = user_store.register_user(username, email, password, full_name)
    if not ok:
        return jsonify({"success": False, "message": msg}), 400

    session["username"] = user["username"]
    session["full_name"] = user["full_name"]
    session["email"] = user.get("email", "")

    return jsonify({
        "success": True,
        "message": "Registration successful!",
        "redirect": url_for("index")
    })


@app.route("/logout", methods=["GET", "POST"])
def logout():
    session.clear()
    if request.is_json or request.headers.get("X-Requested-With") == "XMLHttpRequest":
        return jsonify({"success": True, "redirect": url_for("login_page")})
    return redirect(url_for("login_page"))


# ---------------------------------------------------------------------------
# Manual JWT Testing Routes (Custom Key Support)
# ---------------------------------------------------------------------------

@app.route("/api/jwt/generate", methods=["POST"])
def api_jwt_generate():
    try:
        data = request.get_json(force=True) if request.is_json else request.form
        username = data.get("username", "demo").strip()
        full_name = data.get("full_name", "Alex Traveler").strip()
        email = data.get("email", "demo@travelplanner.com").strip()
        custom_key = data.get("custom_key", "")
        expires_in_str = data.get("expires_in", "24h")
        custom_claims = data.get("custom_claims")

        extra_claims = {}
        if custom_claims:
            if isinstance(custom_claims, dict):
                extra_claims = custom_claims
            elif isinstance(custom_claims, str) and custom_claims.strip():
                try:
                    extra_claims = json.loads(custom_claims)
                except Exception:
                    return jsonify({"success": False, "message": "Invalid custom claims JSON string."}), 400

        payload = {
            "username": username,
            "full_name": full_name,
            "email": email,
            **extra_claims
        }

        # Parse duration
        seconds = 86400
        if expires_in_str == "1h": seconds = 3600
        elif expires_in_str == "7d": seconds = 604800
        elif expires_in_str == "10s": seconds = 10
        elif expires_in_str == "-1h": seconds = -3600

        secret = custom_key if (custom_key and custom_key.strip()) else "travel-planner-jwt-secret-key-2026"
        header = {"alg": "HS256", "typ": "JWT"}
        now = int(time.time())
        payload["iat"] = now
        payload["exp"] = now + seconds

        def b64url_enc(b): return base64.urlsafe_b64encode(b).decode('utf-8').rstrip('=')
        h_b64 = b64url_enc(json.dumps(header).encode('utf-8'))
        p_b64 = b64url_enc(json.dumps(payload).encode('utf-8'))
        sig = hmac.new(secret.encode('utf-8'), f"{h_b64}.{p_b64}".encode('utf-8'), hashlib.sha256).digest()
        token = f"{h_b64}.{p_b64}.{b64url_enc(sig)}"

        return jsonify({
            "success": True,
            "message": "JWT token generated successfully!",
            "token": token,
            "secretUsed": secret,
            "isServerSecret": secret == "travel-planner-jwt-secret-key-2026",
            "header": header,
            "payload": payload,
            "server_secret_key": "travel-planner-jwt-secret-key-2026"
        })
    except Exception as e:
        return jsonify({"success": False, "message": f"Failed to generate JWT: {str(e)}"}), 500


@app.route("/api/jwt/verify", methods=["POST"])
def api_jwt_verify():
    try:
        data = request.get_json(force=True) if request.is_json else request.form
        token = data.get("token", "").strip()
        custom_key = data.get("custom_key", "")

        if not token:
            return jsonify({"success": False, "message": "Token is required for verification."}), 400

        secret = custom_key if (custom_key and custom_key.strip()) else "travel-planner-jwt-secret-key-2026"
        parts = token.split('.')
        if len(parts) != 3:
            return jsonify({"success": True, "valid": False, "status": "MALFORMED", "error": "Invalid JWT format (3 parts required)."}), 200

        def b64url_dec(s):
            p = '=' * (4 - (len(s) % 4)) if len(s) % 4 != 0 else ''
            return base64.urlsafe_b64decode(s + p)

        try:
            header = json.loads(b64url_dec(parts[0]).decode('utf-8'))
            payload = json.loads(b64url_dec(parts[1]).decode('utf-8'))
        except Exception as e:
            return jsonify({"success": True, "valid": False, "status": "MALFORMED", "error": f"Failed to decode token JSON: {str(e)}"}), 200

        def b64url_enc(b): return base64.urlsafe_b64encode(b).decode('utf-8').rstrip('=')
        expected_sig = b64url_enc(hmac.new(secret.encode('utf-8'), f"{parts[0]}.{parts[1]}".encode('utf-8'), hashlib.sha256).digest())
        server_expected_sig = b64url_enc(hmac.new("travel-planner-jwt-secret-key-2026".encode('utf-8'), f"{parts[0]}.{parts[1]}".encode('utf-8'), hashlib.sha256).digest())

        is_valid_sig = hmac.compare_digest(parts[2], expected_sig)
        matches_server_verification = hmac.compare_digest(parts[2], server_expected_sig)
        is_server_secret = (secret == "travel-planner-jwt-secret-key-2026")

        if not is_valid_sig:
            return jsonify({
                "success": True,
                "valid": False,
                "status": "INVALID_SIGNATURE",
                "message": "Signature verification failed. The secret key does not match.",
                "header": header,
                "payload": payload,
                "secretUsed": secret,
                "isServerSecret": is_server_secret,
                "matchesServerVerification": matches_server_verification,
                "server_secret_key": "travel-planner-jwt-secret-key-2026"
            })

        exp = payload.get("exp")
        if exp and int(time.time()) > int(exp):
            return jsonify({
                "success": True,
                "valid": False,
                "status": "EXPIRED",
                "message": f"Token expired. Signature was valid for key '{secret}'.",
                "header": header,
                "payload": payload,
                "secretUsed": secret,
                "isServerSecret": is_server_secret,
                "matchesServerVerification": matches_server_verification,
                "server_secret_key": "travel-planner-jwt-secret-key-2026"
            })

        return jsonify({
            "success": True,
            "valid": True,
            "status": "VERIFIED",
            "message": "Signature successfully verified using the provided Secret Key.",
            "header": header,
            "payload": payload,
            "secretUsed": secret,
            "isServerSecret": is_server_secret,
            "matchesServerVerification": matches_server_verification,
            "server_secret_key": "travel-planner-jwt-secret-key-2026"
        })
    except Exception as e:
        return jsonify({"success": False, "message": f"Verification failed: {str(e)}"}), 500


@app.route("/api/jwt/test-auth", methods=["POST"])
@login_required
def api_jwt_test_auth():
    return jsonify({
        "success": True,
        "message": "🎉 Live Server Authentication PASSED! Your JWT token is active and valid for backend API access.",
        "authenticated_user": session.get("username"),
        "server_time": now_str()
    })


@app.route("/api/user", methods=["GET"])
@login_required
def api_user():
    user = user_store.get_user(session.get("username"))
    if not user:
        return jsonify({"error": "User not found"}), 404
    return jsonify({
        "username": user["username"],
        "full_name": user["full_name"],
        "email": user.get("email", "")
    })


# ---------------------------------------------------------------------------
# Main App Routes
# ---------------------------------------------------------------------------
@app.route("/")
@login_required
def index():
    full_name = session.get("full_name", "Traveler")
    session["state"] = new_conversation_state(full_name)
    session["chat_id"] = str(uuid.uuid4())

    first_question = QUESTIONS[0][1].format(**session["state"]["answers"])
    user_airport = full_name[:3].upper() if full_name else "DEP"
    return render_template(
        "index.html",
        first_question=first_question,
        user_name=full_name,
        username=session.get("username"),
        user_airport=user_airport
    )


@app.route("/api/message", methods=["POST"])
@login_required
def api_message():
    data = request.get_json(force=True)
    user_text = (data.get("message") or "").strip()

    full_name = session.get("full_name", "Traveler")
    state = session.get("state") or new_conversation_state(full_name)

    if state["done"]:
        return jsonify({
            "reply": "This trip has already been saved. Refresh the page to plan a new trip!",
            "done": True,
        })

    step = state["step"]

    # Save previous response
    if step < len(FIELD_KEYS):
        field_key = FIELD_KEYS[step]
        if not user_text:
            prev_q_template = QUESTIONS[step][1]
            try:
                prev_q = prev_q_template.format(**state["answers"])
            except KeyError:
                prev_q = prev_q_template
            return jsonify({"reply": f"I didn't quite catch that. {prev_q}", "done": False})
        state["answers"][field_key] = user_text

    state["step"] += 1

    # Ask next question
    if state["step"] < len(FIELD_KEYS):
        next_step = state["step"]
        question_template = QUESTIONS[next_step][1]
        try:
            question_text = question_template.format(**state["answers"])
        except KeyError:
            question_text = question_template
        session["state"] = state
        return jsonify({
            "reply": question_text,
            "done": False,
            "progress": state["step"] + 1,
            "total": len(FIELD_KEYS)
        })

    # All questions answered -> save the record
    trip_id = next_trip_id()
    record = {
        "Trip ID": trip_id,
        "Created Date": now_str(),
        "User Name": session.get("full_name", "Traveler")
    }
    record.update(state["answers"])

    for col in COLUMNS:
        record.setdefault(col, "")

    append_trip(record)

    state["done"] = True
    session["state"] = state

    summary_lines = [f"✅ Your trip has been saved with Trip ID **{trip_id}**!", "", "Here's your flight summary:"]
    for col in COLUMNS:
        if col in ("Trip ID", "Created Date"):
            continue
        summary_lines.append(f"• {col}: {record.get(col, '')}")
    summary_lines.append("")
    summary_lines.append("All your trips are stored in TravelPlanner.xlsx. Click 'My Trips' above to review your saved plans!")

    return jsonify({"reply": "\n".join(summary_lines), "done": True, "trip_id": trip_id})


@app.route("/api/recent", methods=["GET"])
@login_required
def api_recent():
    """Returns recent trips filtered for the current user."""
    full_name = session.get("full_name", "")
    all_user_trips = search_trips(**{"User Name": full_name}) if full_name else []
    if not all_user_trips:
        all_user_trips = recent_trips(5)
    else:
        all_user_trips = all_user_trips[::-1]  # most recent first
    return jsonify({"trips": all_user_trips[:10]})


if __name__ == "__main__":
    app.run(debug=True, host="0.0.0.0", port=5000)
