import os
import io
import uuid
import json
import sqlite3
import smtplib
import cv2
import numpy as np
from email.message import EmailMessage
from typing import List, Optional
from datetime import datetime, timedelta
from contextlib import asynccontextmanager
from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Request, BackgroundTasks, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from ultralytics import YOLO
from PIL import Image
import httpx
import hashlib
import secrets
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

# ─── Email Config ─────────────────────────────────────────────────────
EMAIL_USER           = os.getenv("EMAIL_USER", "")
EMAIL_PASS           = os.getenv("EMAIL_PASS", "")
RECAPTCHA_SECRET_KEY = os.getenv("RECAPTCHA_SECRET_KEY", "")

# ─── Orphan Image Cleanup ─────────────────────────────────────────────
def cleanup_orphan_images():
    uploads_dir = "uploads"
    if not os.path.exists(uploads_dir):
        return
    cutoff = datetime.now() - timedelta(hours=1)
    count  = 0
    for fname in os.listdir(uploads_dir):
        if fname.startswith("tmp_"):
            fpath = os.path.join(uploads_dir, fname)
            try:
                mtime = datetime.fromtimestamp(os.path.getmtime(fpath))
                if mtime < cutoff:
                    os.remove(fpath)
                    count += 1
            except Exception as e:
                print(f"[Cleanup] Could not remove {fpath}: {e}")
    print(f"[Cleanup] ✅ Removed {count} orphan tmp_ file(s) older than 1 hour")

# ─── Lifespan ─────────────────────────────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI):
    os.makedirs("uploads", exist_ok=True)
    init_db()
    cleanup_orphan_images()
    yield

# ─── App Setup ────────────────────────────────────────────────────────
limiter = Limiter(key_func=get_remote_address)
app     = FastAPI(title="IRDDP API", version="3.3.0", lifespan=lifespan)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

os.makedirs("uploads", exist_ok=True)
app.mount("/uploads", StaticFiles(directory="uploads"), name="uploads")

# ─── WebSocket Manager ────────────────────────────────────────────────
class ConnectionManager:
    def __init__(self):
        self.active_connections: dict[str, List[WebSocket]] = {}

    async def connect(self, websocket: WebSocket, report_id: str):
        await websocket.accept()
        if report_id not in self.active_connections:
            self.active_connections[report_id] = []
        self.active_connections[report_id].append(websocket)
        print(f"[WS] Connected tracker for {report_id}")

    def disconnect(self, websocket: WebSocket, report_id: str):
        if report_id in self.active_connections:
            self.active_connections[report_id].remove(websocket)
            if not self.active_connections[report_id]:
                del self.active_connections[report_id]
        print(f"[WS] Disconnected tracker for {report_id}")

    async def broadcast_status(self, report_id: str, message: dict):
        if report_id in self.active_connections:
            for connection in list(self.active_connections[report_id]):
                try:
                    await connection.send_json(message)
                except Exception as e:
                    print(f"[WS] Send error: {e}")
                    self.disconnect(connection, report_id)

manager = ConnectionManager()

# ─── Database ─────────────────────────────────────────────────────────
DB_FILE = "reports.db"

def init_db():
    with sqlite3.connect(DB_FILE) as conn:
        cursor = conn.cursor()
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS reports (
                id                    INTEGER PRIMARY KEY AUTOINCREMENT,
                report_id             TEXT UNIQUE,
                citizen_name          TEXT,
                citizen_email         TEXT,
                citizen_phone         TEXT,
                location              TEXT,
                total_potholes        INTEGER DEFAULT 0,
                worst_severity        TEXT,
                overall_priority      TEXT,
                max_confidence        REAL,
                image_count           INTEGER DEFAULT 1,
                image_paths           TEXT,
                processed_image_paths TEXT,
                status                TEXT DEFAULT 'Pending',
                admin_note            TEXT DEFAULT '',
                latitude              REAL,
                longitude             REAL,
                address               TEXT,
                title                 TEXT,
                description           TEXT,
                created_at            TEXT,
                updated_at            TEXT
            )
        ''')
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS admins (
                id       INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE,
                password TEXT,
                name     TEXT
            )
        ''')
        cursor.execute("SELECT count(*) FROM admins")
        if cursor.fetchone()[0] == 0:
            cursor.execute(
                "INSERT INTO admins (username, password, name) VALUES (?, ?, ?)",
                ("admin", "admin123", "Road Authority Admin")
            )
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS otp_verifications (
                email      TEXT PRIMARY KEY,
                otp_hash   TEXT,
                otp_code   TEXT,
                expires_at TEXT,
                verified   INTEGER DEFAULT 0,
                updated_at TEXT
            )
        ''')
        migrations = [
            "ALTER TABLE reports ADD COLUMN total_potholes INTEGER DEFAULT 0",
            "ALTER TABLE reports ADD COLUMN worst_severity TEXT",
            "ALTER TABLE reports ADD COLUMN overall_priority TEXT",
            "ALTER TABLE reports ADD COLUMN max_confidence REAL",
            "ALTER TABLE reports ADD COLUMN image_count INTEGER DEFAULT 1",
            "ALTER TABLE reports ADD COLUMN image_paths TEXT",
            "ALTER TABLE reports ADD COLUMN processed_image_paths TEXT",
            "ALTER TABLE reports ADD COLUMN admin_note TEXT DEFAULT ''",
            "ALTER TABLE reports ADD COLUMN updated_at TEXT",
            "ALTER TABLE reports ADD COLUMN latitude REAL",
            "ALTER TABLE reports ADD COLUMN longitude REAL",
            "ALTER TABLE reports ADD COLUMN address TEXT",
            "ALTER TABLE reports ADD COLUMN title TEXT",
            "ALTER TABLE reports ADD COLUMN description TEXT",
        ]
        for sql in migrations:
            try:
                cursor.execute(sql)
            except sqlite3.OperationalError:
                pass
        cursor.execute("UPDATE reports SET status = 'Pending' WHERE status = 'OPEN'")

def save_report_to_db(data: dict):
    try:
        with sqlite3.connect(DB_FILE) as conn:
            cursor = conn.cursor()
            cursor.execute('''
                INSERT INTO reports (
                    report_id, citizen_name, citizen_email, citizen_phone, location,
                    total_potholes, worst_severity, overall_priority, max_confidence,
                    image_count, image_paths, processed_image_paths, status,
                    latitude, longitude, address, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''', (
                data.get("report_id"),
                data.get("citizen_name", ""),
                data.get("citizen_email", ""),
                data.get("citizen_phone", ""),
                data.get("location", ""),
                data.get("total_potholes", 0),
                data.get("worst_severity", ""),
                data.get("overall_priority", ""),
                data.get("max_confidence", 0.0),
                data.get("image_count", 1),
                json.dumps(data.get("image_paths", [])),
                json.dumps(data.get("processed_image_paths", [])),
                data.get("status", "Pending"),
                data.get("latitude"),
                data.get("longitude"),
                data.get("address", ""),
                data.get("created_at", datetime.now().isoformat()),
            ))
        print(f"[DB] ✅ Saved report {data.get('report_id')}")
    except Exception as e:
        print(f"[DB] ❌ Save Error: {e}")

# ─── File Validation ──────────────────────────────────────────────────
MAX_FILE_SIZE_BYTES  = 10 * 1024 * 1024
MAX_BATCH_SIZE_BYTES = 50 * 1024 * 1024

def validate_image_file(filename: str, contents: bytes) -> None:
    if len(contents) > MAX_FILE_SIZE_BYTES:
        raise HTTPException(status_code=400, detail={
            "filename": filename,
            "reason": f"File too large ({len(contents)//(1024*1024)}MB). Max 10MB per image."
        })
    header  = contents[:12]
    is_jpeg = header[:3]  == b"\xFF\xD8\xFF"
    is_png  = header[:4]  == b"\x89\x50\x4E\x47"
    is_webp = header[:4]  == b"\x52\x49\x46\x46" and header[8:12] == b"\x57\x45\x42\x50"
    if not (is_jpeg or is_png or is_webp):
        raise HTTPException(status_code=400, detail={
            "filename": filename,
            "reason": "Invalid file type. Only JPEG, PNG, and WEBP are accepted."
        })

# ─── Email ────────────────────────────────────────────────────────────
def send_email_task(citizen_name, citizen_email, report_id,
                    total_potholes, worst_severity, overall_priority,
                    image_count, location):
    if not citizen_email or "@" not in citizen_email:
        return
    action_map = {
        "LOW":      "Regular monitoring has been scheduled.",
        "MEDIUM":   "A repair has been scheduled.",
        "HIGH":     "Immediate maintenance has been flagged.",
        "CRITICAL": "Emergency response team has been notified.",
        "CLEAR":    "No action needed — road is in good condition.",
    }
    msg = EmailMessage()
    msg["Subject"] = f"Road Damage Report Confirmed — {report_id}"
    msg["From"]    = EMAIL_USER
    msg["To"]      = citizen_email
    msg.set_content(f"""Hello {citizen_name or 'Citizen'},

Your road damage report has been officially submitted and recorded.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
REPORT DETAILS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Report ID       : {report_id}
Location        : {location or 'Not specified'}
Images Analyzed : {image_count}
Total Potholes  : {total_potholes}
Worst Severity  : {worst_severity}
Priority Level  : {overall_priority}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Next Step: {action_map.get(overall_priority, "Under review.")}

Track your report anytime using Report ID: {report_id}

Thank you for helping improve road infrastructure.

Regards,
Intelligent Road Damage Detection and Prioritization System
VI Semester Capstone Project — CSE
""")
    try:
        server = smtplib.SMTP("smtp.gmail.com", 587)
        server.ehlo(); server.starttls(); server.ehlo()
        server.login(EMAIL_USER, EMAIL_PASS)
        server.send_message(msg)
        server.quit()
        print(f"[Email] ✅ Sent to {citizen_email} for {report_id}")
    except Exception as e:
        print(f"[Email] ❌ Failed: {e}")

# ─── OTP ──────────────────────────────────────────────────────────────
def send_otp_email(email: str, otp: str):
    msg = EmailMessage()
    msg["Subject"] = f"Verification Code — {otp}"
    msg["From"]    = EMAIL_USER
    msg["To"]      = email
    msg.set_content(f"""Your verification code is: {otp}

This code will expire in 5 minutes.
If you did not request this code, please ignore this email.

Regards,
IRDDP Security Team
""")
    try:
        server = smtplib.SMTP("smtp.gmail.com", 587)
        server.ehlo(); server.starttls(); server.ehlo()
        server.login(EMAIL_USER, EMAIL_PASS)
        server.send_message(msg)
        server.quit()
        print(f"[OTP] ✅ Sent to {email}")
        return True
    except Exception as e:
        print(f"[OTP] ❌ Failed: {e}")
        return False

async def verify_recaptcha(token: str):
    if not RECAPTCHA_SECRET_KEY or RECAPTCHA_SECRET_KEY == "YOUR_RECAPTCHA_SECRET_HERE":
        print("[reCAPTCHA] ⚠️ Not configured — DEV MODE, skipping.")
        return 1.0
    async with httpx.AsyncClient() as client:
        try:
            res  = await client.post(
                "https://www.google.com/recaptcha/api/siteverify",
                data={"secret": RECAPTCHA_SECRET_KEY, "response": token},
                timeout=10.0
            )
            data = res.json()
            return data.get("score", 0.0) if data.get("success") else 0.0
        except Exception as e:
            print(f"[reCAPTCHA] ❌ API Error: {e}")
            return 0.0

# ─── Priority Helpers ─────────────────────────────────────────────────
PRIORITY_ORDER = ["LOW", "MEDIUM", "HIGH", "CRITICAL"]

def score_to_priority(score: float) -> tuple:
    if score < 1.5:   return "LOW",      "Monitor"
    if score <= 2.5:  return "MEDIUM",   "Schedule Repair"
    if score <= 3.2:  return "HIGH",     "Immediate Maintenance"
    return             "CRITICAL",  "Emergency Response Required"

def pick_worst_priority(p1, p2):
    i1 = PRIORITY_ORDER.index(p1) if p1 in PRIORITY_ORDER else 0
    i2 = PRIORITY_ORDER.index(p2) if p2 in PRIORITY_ORDER else 0
    return PRIORITY_ORDER[max(i1, i2)]

def pick_worst_severity(s1, s2):
    order = ["Minor", "Moderate", "Severe"]
    i1 = order.index(s1) if s1 in order else 0
    i2 = order.index(s2) if s2 in order else 0
    return order[max(i1, i2)]

# ─── Severity Algorithm ───────────────────────────────────────────────
def calculate_severity(x1, y1, x2, y2, image_width, image_height):
    """
    3-factor severity:
    1. Area ratio  — Minor < 4%, Moderate 4-10%, Severe > 10%
    2. Position    — center lane potholes more dangerous (+20%)
    3. Shape       — square potholes deeper than elongated (+10%)
    """
    full_area  = image_width * image_height
    bbox_area  = (x2 - x1) * (y2 - y1)
    area_ratio = (bbox_area / full_area) * 100

    if area_ratio < 4:
        base_weight, label = 1, "Minor"
    elif area_ratio <= 10:
        base_weight, label = 2, "Moderate"
    else:
        base_weight, label = 3, "Severe"

    bbox_cx         = (x1 + x2) / 2
    center_dist     = abs(bbox_cx - image_width/2) / (image_width/2)
    position_factor = 1.2 - (0.2 * center_dist)  # 1.0 to 1.2

    w            = max(x2 - x1, 1)
    h            = max(y2 - y1, 1)
    aspect       = min(w, h) / max(w, h)
    shape_factor = 0.9 + (0.2 * aspect)           # 0.9 to 1.1

    return base_weight * position_factor * shape_factor, label, base_weight

# ─── False Detection Filter ───────────────────────────────────────────
def filter_false_detections(boxes, image_height: int, image_width: int) -> list:
    """
    Removes:
    1. Top 30% of image — sky, signs, dashboard
    2. Boxes > 60% of frame — whole-frame misfire
    3. Thin horizontal bands w/h > 8 — road markings
    """
    valid      = []
    top_cutoff = image_height * 0.30
    max_area   = image_width * image_height * 0.60

    for box in boxes:
        confidence = float(box.conf[0])
        if confidence < 0.45:
            continue
        x1, y1, x2, y2 = box.xyxy[0].tolist()
        if y2 < top_cutoff:
            print(f"[Filter] Skipped top-30% box")
            continue
        box_area = (x2 - x1) * (y2 - y1)
        if box_area > max_area:
            print(f"[Filter] Skipped oversized box")
            continue
        w = max(x2 - x1, 1)
        h = max(y2 - y1, 1)
        if (w / h) > 8:
            print(f"[Filter] Skipped thin band")
            continue
        valid.append(box)
    return valid

# ─── Non-Road Image Check ─────────────────────────────────────────────
def is_likely_road_image(image_width, image_height,
                          filtered_box_count, raw_box_count):
    if raw_box_count >= 3 and filtered_box_count == 0:
        return False, "Image does not appear to show a road surface. All detections were in non-road areas."
    aspect = image_height / image_width if image_width > 0 else 1
    if aspect > 2.2 and raw_box_count == 0:
        return False, "Image appears to be a portrait photo or screenshot, not a road surface."
    return True, ""

# ─── Image Enhancement (CLAHE + Sharpen) ─────────────────────────────
def enhance_image(image_pil):
    """
    CLAHE contrast enhancement for better pothole detection.
    Especially effective for water-filled potholes (low contrast).
    Operates on L channel in LAB space — preserves natural colors.
    """
    img = np.array(image_pil)
    lab = cv2.cvtColor(img, cv2.COLOR_RGB2LAB)
    l, a, b = cv2.split(lab)
    clahe   = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8))
    l_enh   = clahe.apply(l)
    enhanced = cv2.cvtColor(cv2.merge([l_enh, a, b]), cv2.COLOR_LAB2RGB)

    # Unsharp masking — sharpens pothole edges
    gaussian  = cv2.GaussianBlur(enhanced, (0, 0), 2.0)
    sharpened = cv2.addWeighted(enhanced, 1.4, gaussian, -0.4, 0)

    print(f"[Enhance] CLAHE + sharpen applied")
    return Image.fromarray(sharpened)

# ─── Model Loading ────────────────────────────────────────────────────
def find_best_model():
    search_dir = "runs/detect"
    if os.path.exists(search_dir):
        try:
            train_dirs = sorted(
                [d for d in os.listdir(search_dir) if d.startswith("train")],
                reverse=True
            )
            for d in train_dirs:
                p = os.path.join(search_dir, d, "weights", "best.pt")
                if os.path.exists(p):
                    return p
        except Exception:
            pass
    return "best.pt"

model_path = find_best_model()
print(f"[Model] Loading from: {model_path}")
app.state.model = YOLO(model_path)

# ─── /analyze ─────────────────────────────────────────────────────────
@app.post("/analyze")
async def analyze_images(
    request: Request,
    files: List[UploadFile] = File(...),
):
    if len(files) > 10:
        raise HTTPException(status_code=400, detail="Maximum 10 images allowed")

    file_contents = []
    total_bytes   = 0
    for file in files:
        contents     = await file.read()
        total_bytes += len(contents)
        if total_bytes > MAX_BATCH_SIZE_BYTES:
            raise HTTPException(status_code=400, detail={
                "filename": file.filename,
                "reason": "Total batch size exceeds 50MB."
            })
        validate_image_file(file.filename, contents)
        file_contents.append((file.filename, contents))

    timestamp_base         = datetime.now().strftime("%Y%m%d_%H%M%S")
    batch_total_potholes   = 0
    batch_overall_priority = "LOW"
    batch_worst_severity   = "Minor"
    batch_max_confidence   = 0.0
    batch_image_paths      = []
    batch_processed_paths  = []
    batch_has_detection    = False
    results_list           = []

    try:
        for idx, (filename, contents) in enumerate(file_contents):
            timestamp_str = f"{timestamp_base}_{idx:02d}"
            safe_filename = filename.replace(" ","_").replace("/","_").replace("\\","_")
            file_path     = os.path.join("uploads", f"tmp_{timestamp_str}_{safe_filename}")

            with open(file_path, "wb") as f:
                f.write(contents)

            image         = Image.open(io.BytesIO(contents)).convert("RGB")
            width, height = image.size

            # CLAHE enhancement — improves water pothole detection
            enhanced_image = enhance_image(image)

            # Run pothole model on enhanced image
            yolo_results  = request.app.state.model(enhanced_image, conf=0.45)
            boxes         = yolo_results[0].boxes
            raw_box_count = len(boxes) if boxes is not None else 0

            filtered_boxes = filter_false_detections(boxes, height, width) if boxes is not None else []

            # Non-road rejection
            is_valid, rejection_reason = is_likely_road_image(
                width, height, len(filtered_boxes), raw_box_count
            )
            if not is_valid:
                if os.path.exists(file_path):
                    os.remove(file_path)
                raise HTTPException(status_code=400, detail={
                    "filename": filename,
                    "reason":   rejection_reason
                })

            detections       = []
            severity_weights = []
            max_conf         = 0.0

            if filtered_boxes:
                for box in filtered_boxes:
                    confidence = float(box.conf[0])
                    if confidence > max_conf:
                        max_conf = confidence
                    x1, y1, x2, y2 = box.xyxy[0].tolist()
                    adj_weight, sev_label, base_weight = calculate_severity(
                        x1, y1, x2, y2, width, height
                    )
                    severity_weights.append(adj_weight)
                    detections.append({
                        "confidence":  confidence,
                        "weight":      adj_weight,
                        "base_weight": base_weight,
                        "severity":    sev_label,
                        "bbox":        [x1, y1, x2, y2],
                    })

            processed_file_path = file_path
            image_report        = None

            if detections:
                batch_has_detection = True
                pothole_count   = len(detections)
                density_weight  = 1 if pothole_count == 1 else 2 if pothole_count <= 3 else 3
                conf_multiplier = 1.0 if max_conf <= 0.85 else 1.2

                max_severity = max(severity_weights)
                avg_severity = sum(severity_weights) / len(severity_weights)
                combined_sev = (max_severity * 0.7) + (avg_severity * 0.3)
                base_score   = (combined_sev * 0.6) + (density_weight * 0.4)
                final_score  = base_score * conf_multiplier

                priority, action = score_to_priority(final_score)

                worst_base     = max(d["base_weight"] for d in detections)
                severity_label = "Minor" if worst_base == 1 else "Moderate" if worst_base == 2 else "Severe"

                batch_total_potholes   += pothole_count
                batch_max_confidence    = max(batch_max_confidence, max_conf)
                batch_overall_priority  = pick_worst_priority(batch_overall_priority, priority)
                batch_worst_severity    = pick_worst_severity(batch_worst_severity, severity_label)

                # Save annotated image
                result_img = yolo_results[0].plot()
                res_pil    = Image.fromarray(result_img[:, :, ::-1]).convert("RGB")
                proc_fname = f"tmp_proc_{timestamp_str}_{safe_filename}"
                processed_file_path = os.path.join("uploads", proc_fname)
                res_pil.save(processed_file_path, format="JPEG")

                image_report = {
                    "image_index":        idx + 1,
                    "detected_potholes":  pothole_count,
                    "highest_severity":   severity_label,
                    "priority_level":     priority,
                    "recommended_action": action,
                    "confidence_level":   f"{max_conf:.4f}",
                }

            batch_image_paths.append(file_path)
            batch_processed_paths.append(processed_file_path)
            results_list.append({
                "filename":            filename,
                "image_index":         idx + 1,
                "image_url":           f"/{file_path}",
                "processed_image_url": f"/{processed_file_path}",
                "image_report":        image_report,
            })

        action_map = {
            "LOW":      "Monitor",
            "MEDIUM":   "Schedule Repair",
            "HIGH":     "Immediate Maintenance",
            "CRITICAL": "Emergency Response Required",
        }
        batch_summary = {
            "total_images":       len(file_contents),
            "total_potholes":     batch_total_potholes,
            "worst_severity":     batch_worst_severity if batch_has_detection else "None",
            "overall_priority":   batch_overall_priority if batch_has_detection else "CLEAR",
            "recommended_action": action_map.get(batch_overall_priority, "Monitor") if batch_has_detection else "No action needed",
            "max_confidence":     f"{batch_max_confidence:.4f}",
            "has_detection":      batch_has_detection,
        }
        return {
            "batch_summary":    batch_summary,
            "results":          results_list,
            "_image_paths":     batch_image_paths,
            "_processed_paths": batch_processed_paths,
        }

    except HTTPException:
        raise
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))

# ─── /submit ──────────────────────────────────────────────────────────
class LocationDetail(BaseModel):
    latitude:  float
    longitude: float
    address:   Optional[str] = ""

class SubmitRequest(BaseModel):
    citizen_name:     str
    citizen_email:    str
    citizen_phone:    Optional[str] = ""
    location_text:    Optional[str] = ""
    image_paths:      List[str]
    processed_paths:  List[str]
    total_potholes:   int
    worst_severity:   str
    overall_priority: str
    max_confidence:   str
    has_detection:    bool
    total_images:     int
    captcha_token:    str
    location:         LocationDetail

@app.post("/submit")
@limiter.limit("10/hour")
async def submit_report(request: Request, payload: SubmitRequest, background_tasks: BackgroundTasks):
    if not payload.citizen_email or "@" not in payload.citizen_email:
        raise HTTPException(status_code=400, detail="A valid email is required.")

    with sqlite3.connect(DB_FILE) as conn:
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        cursor.execute(
            "SELECT verified FROM otp_verifications WHERE email = ? ORDER BY updated_at DESC LIMIT 1",
            (payload.citizen_email,)
        )
        row = cursor.fetchone()
        # OTP check — uncomment to re-enable:
        # if not row or not row["verified"]:
        #     raise HTTPException(status_code=403, detail="Email not verified. Please verify via OTP first.")

    score = await verify_recaptcha(payload.captcha_token)
    if score < 0.5:
        raise HTTPException(status_code=400, detail=f"reCAPTCHA failed (score={score:.1f}).")

    uid        = uuid.uuid4().hex[:8].upper()
    report_id  = f"RD-{datetime.now().year}-{uid}"
    created_at = datetime.now().isoformat()

    permanent_image_paths     = []
    permanent_processed_paths = []

    for path in payload.image_paths:
        fname = os.path.basename(path)
        if fname.startswith("tmp_"):
            new_path = os.path.join("uploads", fname[4:])
            if os.path.exists(path):
                try:
                    os.rename(path, new_path)
                    permanent_image_paths.append(new_path)
                except Exception as e:
                    print(f"[Submit] Rename error: {e}")
                    permanent_image_paths.append(path)
            elif os.path.exists(new_path):
                permanent_image_paths.append(new_path)
            else:
                permanent_image_paths.append(path)
        else:
            permanent_image_paths.append(path)

    for i, path in enumerate(payload.processed_paths):
        if path == payload.image_paths[i]:
            permanent_processed_paths.append(permanent_image_paths[i])
            continue
        fname = os.path.basename(path)
        if fname.startswith("tmp_"):
            new_path = os.path.join("uploads", fname[4:])
            if os.path.exists(path):
                try:
                    os.rename(path, new_path)
                    permanent_processed_paths.append(new_path)
                except Exception as e:
                    print(f"[Submit] Rename error: {e}")
                    permanent_processed_paths.append(path)
            elif os.path.exists(new_path):
                permanent_processed_paths.append(new_path)
            else:
                permanent_processed_paths.append(permanent_image_paths[i])
        else:
            permanent_processed_paths.append(path)

    save_report_to_db({
        "report_id":             report_id,
        "citizen_name":          payload.citizen_name,
        "citizen_email":         payload.citizen_email,
        "citizen_phone":         payload.citizen_phone,
        "location":              payload.location.address,
        "latitude":              payload.location.latitude,
        "longitude":             payload.location.longitude,
        "address":               payload.location.address,
        "total_potholes":        payload.total_potholes,
        "worst_severity":        payload.worst_severity,
        "overall_priority":      payload.overall_priority,
        "max_confidence":        float(payload.max_confidence),
        "image_count":           payload.total_images,
        "image_paths":           permanent_image_paths,
        "processed_image_paths": permanent_processed_paths,
        "status":                "Pending",
        "created_at":            created_at,
    })

    if payload.citizen_email and "@" in payload.citizen_email:
        background_tasks.add_task(
            send_email_task,
            payload.citizen_name, payload.citizen_email,
            report_id, payload.total_potholes,
            payload.worst_severity, payload.overall_priority,
            payload.total_images, payload.location.address,
        )

    return {
        "report_id":                 report_id,
        "created_at":                created_at,
        "status":                    "Pending",
        "email_sent":                bool(payload.citizen_email and "@" in payload.citizen_email),
        "permanent_image_paths":     permanent_image_paths,
        "permanent_processed_paths": permanent_processed_paths,
        "location": {
            "latitude":  payload.location.latitude,
            "longitude": payload.location.longitude,
            "address":   payload.location.address,
        }
    }

# ─── /report/{report_id} ──────────────────────────────────────────────
@app.get("/report/{report_id}")
def get_report(report_id: str):
    with sqlite3.connect(DB_FILE) as conn:
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM reports WHERE report_id = ?", (report_id,))
        row = cursor.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Report not found")
    data = dict(row)
    try:    image_paths     = json.loads(data.get("image_paths") or "[]")
    except: image_paths     = [data.get("image_paths", "")]
    try:    processed_paths = json.loads(data.get("processed_image_paths") or "[]")
    except: processed_paths = [data.get("processed_image_paths", "")]
    priority   = data.get("overall_priority") or "LOW"
    action_map = {
        "LOW": "Monitor", "MEDIUM": "Schedule Repair",
        "HIGH": "Immediate Maintenance", "CRITICAL": "Emergency Response Required",
        "CLEAR": "No action needed",
    }
    return {
        "report_id":          data["report_id"],
        "citizen_name":       data.get("citizen_name", ""),
        "citizen_email":      data.get("citizen_email", ""),
        "citizen_phone":      data.get("citizen_phone", ""),
        "location": {
            "latitude":       data.get("latitude"),
            "longitude":      data.get("longitude"),
            "address":        data.get("address") or data.get("location", ""),
        },
        "detected_potholes":  data.get("total_potholes", 0),
        "highest_severity":   data.get("worst_severity", ""),
        "priority_level":     priority,
        "confidence_level":   f"{float(data.get('max_confidence') or 0):.4f}",
        "recommended_action": action_map.get(priority, "Monitor"),
        "image_count":        data.get("image_count", 1),
        "generated_at":       data.get("created_at", ""),
        "status":             data.get("status", "Pending"),
        "admin_note":         data.get("admin_note", ""),
        "updated_at":         data.get("updated_at", ""),
        "processed_image_url": f"/{processed_paths[0]}" if processed_paths else "",
        "original_image_url":  f"/{image_paths[0]}"     if image_paths     else "",
        "all_image_urls":      [f"/{p}" for p in image_paths],
        "all_processed_urls":  [f"/{p}" for p in processed_paths],
    }

# ─── /send-email/{report_id} ──────────────────────────────────────────
@app.post("/send-email/{report_id}")
def resend_email(report_id: str):
    with sqlite3.connect(DB_FILE) as conn:
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM reports WHERE report_id = ?", (report_id,))
        row = cursor.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Report not found")
    data = dict(row)
    if not data.get("citizen_email"):
        raise HTTPException(status_code=400, detail="No email on record")
    send_email_task(
        data.get("citizen_name", ""), data["citizen_email"],
        data["report_id"], data.get("total_potholes", 0),
        data.get("worst_severity", ""), data.get("overall_priority", "LOW"),
        data.get("image_count", 1), data.get("location", ""),
    )
    return {"status": "success", "message": f"Email sent to {data['citizen_email']}"}

# ─── OTP Endpoints ────────────────────────────────────────────────────
class OtpRequest(BaseModel):
    email: str

@app.post("/send-otp")
@limiter.limit("5/minute")
async def send_otp(request: Request, payload: OtpRequest):
    email = payload.email
    if not email or "@" not in email:
        raise HTTPException(status_code=400, detail="Invalid email address")
    otp        = "".join([str(secrets.randbelow(10)) for _ in range(6)])
    otp_hash   = hashlib.sha256(otp.encode()).hexdigest()
    expires_at = (datetime.now() + timedelta(minutes=5)).isoformat()
    with sqlite3.connect(DB_FILE) as conn:
        cursor = conn.cursor()
        cursor.execute('''
            INSERT OR REPLACE INTO otp_verifications
            (email, otp_hash, otp_code, expires_at, verified, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
        ''', (email, otp_hash, otp, expires_at, 0, datetime.now().isoformat()))
    if not send_otp_email(email, otp):
        raise HTTPException(status_code=500, detail="Failed to send OTP.")
    return {"status": "success", "message": "OTP sent successfully"}

class VerifyRequest(BaseModel):
    email: str
    otp:   str

@app.post("/verify-otp")
@limiter.limit("10/minute")
async def verify_otp(request: Request, payload: VerifyRequest):
    if not payload.email or not payload.otp:
        raise HTTPException(status_code=400, detail="Email and OTP are required")
    otp_hash = hashlib.sha256(payload.otp.encode()).hexdigest()
    now      = datetime.now().isoformat()
    with sqlite3.connect(DB_FILE) as conn:
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        cursor.execute(
            "SELECT * FROM otp_verifications WHERE email=? AND otp_hash=? AND expires_at>?",
            (payload.email, otp_hash, now)
        )
        if not cursor.fetchone():
            raise HTTPException(status_code=400, detail="Invalid or expired OTP")
        cursor.execute(
            "UPDATE otp_verifications SET verified=1, updated_at=? WHERE email=?",
            (now, payload.email)
        )
    return {"status": "success", "message": "Email verified successfully"}

# ─── /test-email ──────────────────────────────────────────────────────
@app.get("/test-email")
def test_email():
    result = {}
    try:
        server = smtplib.SMTP("smtp.gmail.com", 587, timeout=10)
        server.ehlo(); server.starttls(); server.ehlo()
        result["smtp_connect"] = "ok"
        server.login(EMAIL_USER, EMAIL_PASS)
        result["smtp_login"] = "ok"
        msg = EmailMessage()
        msg["Subject"] = "IRDDP Email Test"
        msg["From"]    = EMAIL_USER
        msg["To"]      = EMAIL_USER
        msg.set_content("Test email from IRDDP backend.")
        server.send_message(msg)
        server.quit()
        result["status"] = f"Email sent to {EMAIL_USER}"
    except smtplib.SMTPAuthenticationError as e:
        result["smtp_login"] = f"Auth failed: {e.smtp_code}"
        result["fix"] = "Regenerate App Password at myaccount.google.com"
    except Exception as e:
        result["error"] = str(e)
    result["email_user"]       = EMAIL_USER
    result["email_configured"] = bool(EMAIL_PASS)
    return result

# ─── Admin Endpoints ──────────────────────────────────────────────────
class AdminLoginRequest(BaseModel):
    username: str
    password: str

@app.post("/admin/login")
async def admin_login(payload: AdminLoginRequest):
    with sqlite3.connect(DB_FILE) as conn:
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        cursor.execute(
            "SELECT * FROM admins WHERE username=? AND password=?",
            (payload.username, payload.password)
        )
        admin = cursor.fetchone()
        if not admin:
            raise HTTPException(status_code=401, detail="Invalid credentials")
        return {"status": "success", "token": "mock-admin-token", "name": admin["name"]}

@app.get("/admin/stats")
async def get_admin_stats():
    with sqlite3.connect(DB_FILE) as conn:
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        def count(where=""):
            cursor.execute(f"SELECT count(*) as c FROM reports {where}")
            return cursor.fetchone()["c"]
        return {
            "total":        count(),
            "pending":      count("WHERE status='Pending'"),
            "under_review": count("WHERE status='Under Review'"),
            "resolved":     count("WHERE status='Resolved'"),
            "rejected":     count("WHERE status='Rejected'"),
        }

@app.get("/admin/reports")
async def get_admin_reports():
    with sqlite3.connect(DB_FILE) as conn:
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM reports ORDER BY created_at DESC")
        reports = [dict(row) for row in cursor.fetchall()]
        for r in reports:
            try:    r["image_paths"]           = json.loads(r["image_paths"])
            except: r["image_paths"]           = []
            try:    r["processed_image_paths"] = json.loads(r["processed_image_paths"])
            except: r["processed_image_paths"] = []
            r["location"] = {
                "latitude":  r.get("latitude"),
                "longitude": r.get("longitude"),
                "address":   r.get("address") or r.get("location", ""),
            }
        return reports

class AdminUpdateRequest(BaseModel):
    status:     str
    admin_note: Optional[str] = ""

@app.patch("/admin/reports/{report_id}")
async def update_report_status(report_id: str, payload: AdminUpdateRequest):
    now = datetime.now().isoformat()
    with sqlite3.connect(DB_FILE) as conn:
        cursor = conn.cursor()
        cursor.execute(
            "UPDATE reports SET status=?, admin_note=?, updated_at=? WHERE report_id=?",
            (payload.status, payload.admin_note, now, report_id)
        )
        if conn.total_changes == 0:
            raise HTTPException(status_code=404, detail="Report not found")
    await manager.broadcast_status(report_id, {
        "status":     payload.status,
        "admin_note": payload.admin_note,
        "updated_at": now,
    })
    return {"status": "success", "updated_at": now}

@app.delete("/admin/reports/{report_id}")
async def delete_report(report_id: str):
    with sqlite3.connect(DB_FILE) as conn:
        cursor = conn.cursor()
        cursor.execute("DELETE FROM reports WHERE report_id=?", (report_id,))
        if conn.total_changes == 0:
            raise HTTPException(status_code=404, detail="Report not found")
    return {"status": "success", "message": f"Report {report_id} deleted"}

# ─── Citizen Tracking ─────────────────────────────────────────────────
@app.get("/track/{report_id}")
async def track_report(report_id: str, email: str):
    with sqlite3.connect(DB_FILE) as conn:
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        cursor.execute(
            "SELECT * FROM reports WHERE report_id=? AND citizen_email=?",
            (report_id, email)
        )
        report = cursor.fetchone()
        if not report:
            raise HTTPException(status_code=404, detail="Report not found or email mismatch")
        r = dict(report)
        try:    r["image_paths"]           = json.loads(r["image_paths"])
        except: r["image_paths"]           = []
        try:    r["processed_image_paths"] = json.loads(r["processed_image_paths"])
        except: r["processed_image_paths"] = []
        r["location"] = {
            "latitude":  r.get("latitude"),
            "longitude": r.get("longitude"),
            "address":   r.get("address") or r.get("location", ""),
        }
        return r

@app.websocket("/ws/track/{report_id}")
async def websocket_endpoint(websocket: WebSocket, report_id: str):
    await manager.connect(websocket, report_id)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket, report_id)
    except Exception as e:
        print(f"[WS] Error: {e}")
        manager.disconnect(websocket, report_id)

# ─── /health ──────────────────────────────────────────────────────────
@app.get("/health")
def health_check():
    db_status    = "ok"
    orphan_count = 0
    try:
        with sqlite3.connect(DB_FILE) as conn:
            conn.execute("SELECT 1")
    except Exception as e:
        db_status = f"error: {e}"
    try:
        if os.path.exists("uploads"):
            orphan_count = sum(1 for f in os.listdir("uploads") if f.startswith("tmp_"))
    except Exception:
        pass
    return {
        "status":            "ok",
        "version":           "3.3.0",
        "model":             model_path,
        "model_loaded":      app.state.model is not None,
        "email_user":        EMAIL_USER,
        "email_configured":  bool(EMAIL_PASS),
        "db_status":         db_status,
        "orphan_file_count": orphan_count,
        "enhancements":      "CLAHE + unsharp masking active",
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000, ws="websockets")