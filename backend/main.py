from fastapi import FastAPI, HTTPException, Depends, Header, status, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel, EmailStr
from typing import Optional
import io
import os
import random
from pathlib import Path
from PIL import Image
import torch
from torchvision import transforms
from dotenv import load_dotenv
import psycopg2
import psycopg2.extras
import bcrypt
from datetime import datetime

# load .env file so we can read database settings
ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")

# import predict_category from the category detection folder
import importlib.util
_predict_spec = importlib.util.spec_from_file_location(
    "predict", ROOT_DIR / "category detection" / "predict.py"
)
_predict_mod = importlib.util.module_from_spec(_predict_spec)
_predict_spec.loader.exec_module(_predict_mod)
predict_category = _predict_mod.predict_category

# app setup
app = FastAPI(
    title="Scanova API",
    description="Medical Imaging AI Backend",
    version="1.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Sample-Path"],
)

# database config
DB_PASSWORD = os.getenv("DB_PASSWORD")
if DB_PASSWORD is None:
    raise RuntimeError("DB_PASSWORD environment variable is not set")

DB_CONFIG = {
    "host": os.getenv("DB_HOST", "localhost"),
    "port": int(os.getenv("DB_PORT", "5432")),
    "dbname": os.getenv("DB_NAME", "scanova"),
    "user": os.getenv("DB_USER", "postgres"),
    "password": DB_PASSWORD,
}

# open a database connection for each request and close it when done
def get_db():
    conn = psycopg2.connect(**DB_CONFIG)
    try:
        yield conn
    finally:
        conn.close()


# check password (supports plain text for old demo user and bcrypt for new users)
def verify_password(plain: str, stored: str) -> bool:
    if plain == stored:
        return True
    try:
        return bcrypt.checkpw(plain.encode(), stored.encode())
    except Exception:
        return False


# read user id from request header and load user from db
def get_current_user(x_user_id: Optional[str] = Header(default=None), conn=Depends(get_db)):
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
    )
    if not x_user_id:
        raise credentials_exception
    try:
        user_id = int(x_user_id)
    except (ValueError, TypeError):
        raise credentials_exception

    cursor = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cursor.execute("SELECT id, username, email, role, full_name, specialty, created_at FROM users WHERE id = %s", (user_id,))
    user = cursor.fetchone()
    if user is None:
        raise credentials_exception
    return user


# block non-admin users from admin routes
def require_admin(current_user=Depends(get_current_user)):
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return current_user


# data models
class UserRegister(BaseModel):
    username: str
    email: EmailStr
    password: str

class UserResponse(BaseModel):
    id: int
    username: str
    email: str
    role: str = "doctor"
    full_name: Optional[str] = None
    specialty: Optional[str] = None
    created_at: datetime

class DoctorCreate(BaseModel):
    full_name: str
    username: str
    email: EmailStr
    password: str
    specialty: Optional[str] = "Radiology"

class AuthResponse(BaseModel):
    user: UserResponse


class PatientCreate(BaseModel):
    name: str
    patient_id: Optional[str] = None
    age: Optional[int] = None
    gender: Optional[str] = "Unspecified"
    contact_phone: Optional[str] = None
    notes: Optional[str] = None


class ScanCreate(BaseModel):
    patient_id: int
    category: str
    category_title: str
    prediction: str
    confidence: float
    status: str
    clinical_notes: Optional[str] = None
    patient_history: Optional[str] = None


class ScanHistoryUpdate(BaseModel):
    patient_history: str


class ScanNotesUpdate(BaseModel):
    clinical_notes: str


# endpoints

@app.get("/", tags=["Health"])
def root():
    return {"status": "Scanova API is running", "version": "1.0.0"}


@app.get("/health", tags=["Health"])
def health():
    return {"status": "ok"}


@app.post("/auth/register", response_model=AuthResponse, tags=["Auth"])
def register(data: UserRegister, conn=Depends(get_db)):
    cursor = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cursor.execute("SELECT id FROM users WHERE username = %s OR email = %s", (data.username, data.email))
    if cursor.fetchone():
        raise HTTPException(status_code=400, detail="Username or email already registered")

    cursor.execute(
        "INSERT INTO users (username, email, password) VALUES (%s, %s, %s) RETURNING id, username, email, role, full_name, specialty, created_at",
        (data.username, data.email, data.password)
    )
    user = cursor.fetchone()
    conn.commit()

    return {"user": user}


# check login email/username and password
@app.post("/auth/login", response_model=AuthResponse, tags=["Auth"])
def login(form_data: OAuth2PasswordRequestForm = Depends(), conn=Depends(get_db)):
    cursor = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    # user can type either email or username in the login box
    cursor.execute("SELECT * FROM users WHERE email = %s OR username = %s", (form_data.username, form_data.username))
    user = cursor.fetchone()

    stored_pass = user.get("password") if user else None
    if not user or not verify_password(form_data.password, stored_pass):
        raise HTTPException(status_code=401, detail="Invalid credentials")

    # return user info without the password so frontend knows their id and role

    user_out = {
        "id": user["id"],
        "username": user["username"],
        "email": user["email"],
        "role": user.get("role", "doctor"),
        "full_name": user.get("full_name"),
        "specialty": user.get("specialty"),
        "created_at": user["created_at"],
    }
    return {"user": user_out}


@app.get("/auth/me", response_model=UserResponse, tags=["Auth"])
def get_me(current_user=Depends(get_current_user)):
    return current_user


@app.get("/users", tags=["Users"])
def list_users(conn=Depends(get_db), current_user=Depends(get_current_user)):
    cursor = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cursor.execute("SELECT id, username, email, created_at FROM users ORDER BY created_at DESC")
    return cursor.fetchall()


@app.delete("/users/{user_id}", tags=["Users"])
def delete_user(user_id: int, conn=Depends(get_db), current_user=Depends(get_current_user)):
    if current_user["id"] != user_id:
        raise HTTPException(status_code=403, detail="Cannot delete another user account")
    cursor = conn.cursor()
    cursor.execute("DELETE FROM users WHERE id = %s", (user_id,))
    conn.commit()
    return {"message": "User deleted successfully"}


# admin: doctor management
# get all doctors for the admin page
@app.get("/admin/doctors", tags=["Admin"])
def list_doctors(conn=Depends(get_db), admin_user=Depends(require_admin)):
    cursor = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cursor.execute("""
        SELECT id, username, email, role, full_name, specialty, created_at
        FROM users
        WHERE role = 'doctor'
        ORDER BY created_at DESC
    """)
    return cursor.fetchall()


# add a new doctor (hash password with bcrypt before saving)
@app.post("/admin/doctors", tags=["Admin"])
def create_doctor(data: DoctorCreate, conn=Depends(get_db), admin_user=Depends(require_admin)):
    cursor = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cursor.execute("SELECT id FROM users WHERE username = %s OR email = %s", (data.username.strip(), data.email.strip()))
    if cursor.fetchone():
        raise HTTPException(status_code=400, detail="Username or email already exists")

    hashed_pw = bcrypt.hashpw(data.password.encode(), bcrypt.gensalt()).decode()
    cursor.execute("""
        INSERT INTO users (username, email, password, role, full_name, specialty)
        VALUES (%s, %s, %s, 'doctor', %s, %s)
        RETURNING id, username, email, role, full_name, specialty, created_at
    """, (data.username.strip(), data.email.strip(), hashed_pw, data.full_name.strip(), (data.specialty or "Radiology").strip()))
    doc = cursor.fetchone()
    conn.commit()
    return doc


# delete a doctor account by id
@app.delete("/admin/doctors/{doctor_id}", tags=["Admin"])
def delete_doctor(doctor_id: int, conn=Depends(get_db), admin_user=Depends(require_admin)):
    cursor = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cursor.execute("SELECT id, role FROM users WHERE id = %s", (doctor_id,))
    target = cursor.fetchone()
    if not target or target["role"] != "doctor":
        raise HTTPException(status_code=404, detail="Doctor account not found")
    cursor.execute("DELETE FROM users WHERE id = %s", (doctor_id,))
    conn.commit()
    return {"message": "Doctor removed successfully"}


# patient management
# get all patients for the dropdown list
@app.get("/patients", tags=["Patients"])
def list_patients(conn=Depends(get_db)):
    cursor = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cursor.execute("""
        SELECT p.*, COUNT(s.id)::int AS scan_count
        FROM patients p
        LEFT JOIN scans s ON s.patient_id = p.id
        GROUP BY p.id
        ORDER BY p.name ASC
    """)
    return cursor.fetchall()


# save a new patient to the database
@app.post("/patients", tags=["Patients"])
def create_patient(data: PatientCreate, conn=Depends(get_db)):
    import random
    cursor = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    patient_code = data.patient_id
    if not patient_code:
        patient_code = f"PT-{random.randint(1000, 9999)}"
        cursor.execute("SELECT id FROM patients WHERE patient_id = %s", (patient_code,))
        while cursor.fetchone():
            patient_code = f"PT-{random.randint(1000, 9999)}"
            cursor.execute("SELECT id FROM patients WHERE patient_id = %s", (patient_code,))
    else:
        cursor.execute("SELECT id FROM patients WHERE patient_id = %s", (patient_code,))
        if cursor.fetchone():
            raise HTTPException(status_code=400, detail="Patient ID / MRN already exists")

    cursor.execute("""
        INSERT INTO patients (name, patient_id, age, gender, contact_phone, notes)
        VALUES (%s, %s, %s, %s, %s, %s)
        RETURNING *
    """, (data.name, patient_code, data.age, data.gender, data.contact_phone, data.notes))
    patient = cursor.fetchone()
    conn.commit()
    patient["scan_count"] = 0
    return patient


@app.get("/patients/{patient_id}", tags=["Patients"])
def get_patient(patient_id: int, conn=Depends(get_db)):
    cursor = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cursor.execute("SELECT * FROM patients WHERE id = %s", (patient_id,))
    patient = cursor.fetchone()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    
    cursor.execute("""
        SELECT * FROM scans 
        WHERE patient_id = %s 
        ORDER BY created_at DESC
    """, (patient_id,))
    patient["scans"] = cursor.fetchall()
    return patient


# scan history
# get all saved scans with patient info
@app.get("/scans", tags=["Scans"])
def list_scans(conn=Depends(get_db)):
    cursor = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cursor.execute("""
        SELECT s.*, 
               p.name AS patient_name, 
               p.patient_id AS patient_code,
               p.age AS patient_age,
               p.gender AS patient_gender,
               COALESCE(s.patient_history, p.notes) AS patient_history
        FROM scans s
        JOIN patients p ON s.patient_id = p.id
        ORDER BY s.created_at DESC
    """)
    return cursor.fetchall()


# save a new scan result (no image saved for privacy)
@app.post("/scans", tags=["Scans"])
def create_scan(data: ScanCreate, conn=Depends(get_db)):
    cursor = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cursor.execute("SELECT id, name, patient_id, age, gender, notes FROM patients WHERE id = %s", (data.patient_id,))
    patient = cursor.fetchone()
    if not patient:
        raise HTTPException(status_code=404, detail="Selected patient does not exist")

    # use history from form, or patient notes if empty
    hist = data.patient_history.strip() if data.patient_history and data.patient_history.strip() else patient.get("notes")

    cursor.execute("""
        INSERT INTO scans (patient_id, category, category_title, prediction, confidence, status, clinical_notes, patient_history)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        RETURNING *
    """, (data.patient_id, data.category, data.category_title, data.prediction, data.confidence, data.status, data.clinical_notes, hist))
    scan = cursor.fetchone()

    # update patient notes too if doctor changed history
    if data.patient_history and data.patient_history.strip():
        cursor.execute("UPDATE patients SET notes = %s WHERE id = %s", (data.patient_history.strip(), data.patient_id))

    conn.commit()
    scan["patient_name"] = patient["name"]
    scan["patient_code"] = patient["patient_id"]
    scan["patient_age"] = patient["age"]
    scan["patient_gender"] = patient["gender"]
    scan["patient_history"] = hist
    return scan


# update patient history text from report or modal
@app.patch("/scans/{scan_id}/history", tags=["Scans"])
def update_scan_history(scan_id: int, data: ScanHistoryUpdate, conn=Depends(get_db)):
    cursor = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cursor.execute("""
        UPDATE scans
        SET patient_history = %s
        WHERE id = %s
        RETURNING id, patient_history
    """, (data.patient_history.strip(), scan_id))
    updated = cursor.fetchone()
    if not updated:
        raise HTTPException(status_code=404, detail="Scan record not found")
    conn.commit()
    return updated


# update scan notes text from report or modal
@app.patch("/scans/{scan_id}/notes", tags=["Scans"])
def update_scan_notes(scan_id: int, data: ScanNotesUpdate, conn=Depends(get_db)):
    cursor = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cursor.execute("""
        UPDATE scans
        SET clinical_notes = %s
        WHERE id = %s
        RETURNING id, clinical_notes
    """, (data.clinical_notes.strip(), scan_id))
    updated = cursor.fetchone()
    if not updated:
        raise HTTPException(status_code=404, detail="Scan record not found")
    conn.commit()
    return updated


# load the 4 AI models and class names
MODELS_DIR = Path(__file__).resolve().parent / "models"
MODEL_CONFIG = {
    "bone_xray": {
        "file": "bone_fracture_model.pt",
        "classes": [
            {"label": "Bone Fracture Detected", "normal": False},
            {"label": "Normal (No Fracture Detected)", "normal": True},
        ],
    },
    "brain_mri": {
        "file": "brain_tumor_model.pt",
        "classes": [
            {"label": "Glioma Tumor", "normal": False},
            {"label": "Meningioma Tumor", "normal": False},
            {"label": "Normal (No Tumor Detected)", "normal": True},
            {"label": "Pituitary Tumor", "normal": False},
        ],
    },
    "chest_xray": {
        "file": "chest_xray_model.pt",
        "classes": [
            {"label": "Normal / Clear Lungs", "normal": True},
            {"label": "Pneumonia", "normal": False},
            {"label": "Tuberculosis", "normal": False},
        ],
    },
    "kidney_stone": {
        "file": "kidney_stone_model.pt",
        "classes": [
            {"label": "Normal (Non-Stone)", "normal": True},
            {"label": "Kidney Stone Detected", "normal": False},
        ],
    },
}

_LOADED_MODELS = {}
_DATASET_IMAGES_CACHE = {}
DATASETS_DIR = Path(__file__).resolve().parent.parent.parent / "datasets"
DATASET_FOLDERS = {
    "bone_xray": "Bone fracture",
    "brain_mri": "BrainTumor",
    "chest_xray": "Chest X-Ray",
    "kidney_stone": "Kidney Stone Detection",
}
_VALID_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
# resize and normalize image to match what the models expect
_PREPROCESS = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
])


# load a model once and keep it in memory so we dont reload it every time
def _get_model(category: str):
    if category not in MODEL_CONFIG:
        raise HTTPException(status_code=400, detail=f"Unsupported category: {category}")
    if category not in _LOADED_MODELS:
        model_path = MODELS_DIR / MODEL_CONFIG[category]["file"]
        if not model_path.exists():
            raise HTTPException(status_code=500, detail=f"Model file not found: {model_path.name}")
        model = torch.jit.load(str(model_path), map_location="cpu")
        model.eval()
        _LOADED_MODELS[category] = model
    return _LOADED_MODELS[category]


# run AI prediction (or auto-detect category first if category == "auto")
@app.post("/predict", tags=["Inference"])
async def predict_scan(category: str = Form(...), file: UploadFile = File(...)):
    # read uploaded image bytes and make sure its RGB (3 channels)
    contents = await file.read()
    try:
        img = Image.open(io.BytesIO(contents)).convert("RGB")
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid or unreadable image file")

    auto_detected = False
    category_confidence = None
    active_category = category

    # if user clicked Auto Detect, run our category detector model first to know which scan type it is
    if category == "auto":
        cat_res = predict_category(img)
        active_category = cat_res["category"]
        category_confidence = cat_res["confidence"]
        auto_detected = True

    cfg = MODEL_CONFIG.get(active_category)
    if not cfg:
        raise HTTPException(status_code=400, detail=f"Unsupported category: {active_category}")

    # load the right model, resize/normalize the image, and add batch dimension (1, 3, 224, 224)
    model = _get_model(active_category)
    tensor = _PREPROCESS(img).unsqueeze(0)
    with torch.no_grad():
        out = model(tensor)
        # some models already output probabilities (0 to 1 summing to 1), otherwise apply softmax
        probs = out if (out.min() >= 0.0 and out.max() <= 1.01 and abs(float(out.sum()) - 1.0) < 0.05) else torch.softmax(out, dim=1)
        probs = probs.squeeze(0)

    # pick the class with the highest score
    top_idx = int(torch.argmax(probs).item())
    top_cls = cfg["classes"][top_idx]
    return {
        "category": active_category,
        "auto_detected": auto_detected,
        "category_confidence": category_confidence,
        "prediction": top_cls["label"],
        "confidence": round(float(probs[top_idx].item()), 4),
        "status": "Normal" if top_cls["normal"] else "Abnormal",
        "probabilities": [
            {"label": c["label"], "probability": round(float(probs[i].item()), 4)}
            for i, c in enumerate(cfg["classes"])
        ],
    }


@app.get("/sample-scan/{category}", tags=["Inference"])
def get_random_sample_scan(category: str):
    folder_name = DATASET_FOLDERS.get(category)
    if not folder_name:
        raise HTTPException(status_code=400, detail=f"Unsupported category: {category}")

    if category not in _DATASET_IMAGES_CACHE:
        folder_path = DATASETS_DIR / folder_name
        if not folder_path.exists():
            raise HTTPException(status_code=404, detail=f"Dataset folder not found: {folder_name}")
        _DATASET_IMAGES_CACHE[category] = [
            p for p in folder_path.rglob("*")
            if p.is_file() and p.suffix.lower() in _VALID_IMAGE_EXTS
        ]

    images = _DATASET_IMAGES_CACHE[category]
    if not images:
        raise HTTPException(status_code=404, detail=f"No images found in {folder_name}")

    chosen = random.choice(images)
    rel_path = str(chosen.relative_to(DATASETS_DIR))
    return FileResponse(
        path=str(chosen),
        headers={
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "X-Sample-Path": rel_path,
        }
    )


# stats for dashboard
# calculate all numbers and breakdowns for the stats page
@app.get("/stats", tags=["Stats"])
def get_stats(conn=Depends(get_db)):
    cursor = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)

    # total scans, normal vs abnormal count, and average model confidence
    cursor.execute("""
        SELECT 
            COUNT(*)::int AS total_scans,
            COUNT(*) FILTER (WHERE status = 'Normal')::int AS normal_scans,
            COUNT(*) FILTER (WHERE status = 'Abnormal')::int AS abnormal_scans,
            ROUND(COALESCE(AVG(confidence), 0)::numeric, 3)::float AS avg_confidence
        FROM scans
    """)
    scan_overview = cursor.fetchone()

    # total patients, male/female counts, and average age
    cursor.execute("""
        SELECT 
            COUNT(*)::int AS total_patients,
            COUNT(*) FILTER (WHERE gender = 'Male')::int AS male_count,
            COUNT(*) FILTER (WHERE gender = 'Female')::int AS female_count,
            COUNT(*) FILTER (WHERE gender NOT IN ('Male', 'Female'))::int AS other_gender_count,
            ROUND(COALESCE(AVG(age), 0)::numeric, 1)::float AS avg_patient_age
        FROM patients
    """)
    patient_overview = cursor.fetchone()

    # how many scans we have for each category (brain, bone, lung, kidney)
    cursor.execute("""
        SELECT 
            category,
            category_title,
            COUNT(*)::int AS count,
            COUNT(*) FILTER (WHERE status = 'Normal')::int AS normal_count,
            COUNT(*) FILTER (WHERE status = 'Abnormal')::int AS abnormal_count,
            ROUND(COALESCE(AVG(confidence), 0)::numeric, 3)::float AS avg_confidence
        FROM scans
        GROUP BY category, category_title
        ORDER BY count DESC
    """)
    category_breakdown = cursor.fetchall()

    # count patients in each age range
    cursor.execute("""
        SELECT 
            b.age_group,
            COUNT(p.id)::int AS count
        FROM (
            VALUES 
                ('0-14 years', 1),
                ('15-24 years', 2),
                ('25-44 years', 3),
                ('45-59 years', 4),
                ('60-74 years', 5),
                ('75+ years', 6)
        ) AS b(age_group, sort_order)
        LEFT JOIN patients p ON (
            CASE 
                WHEN p.age BETWEEN 0 AND 14 THEN '0-14 years'
                WHEN p.age BETWEEN 15 AND 24 THEN '15-24 years'
                WHEN p.age BETWEEN 25 AND 44 THEN '25-44 years'
                WHEN p.age BETWEEN 45 AND 59 THEN '45-59 years'
                WHEN p.age BETWEEN 60 AND 74 THEN '60-74 years'
                WHEN p.age >= 75 THEN '75+ years'
            END
        ) = b.age_group
        GROUP BY b.age_group, b.sort_order
        ORDER BY b.sort_order
    """)
    age_groups = cursor.fetchall()

    # group by gender
    cursor.execute("""
        SELECT 
            s.category,
            s.category_title,
            COUNT(*) FILTER (WHERE p.gender = 'Male')::int AS male_count,
            COUNT(*) FILTER (WHERE p.gender = 'Female')::int AS female_count,
            COUNT(*)::int AS total_cases
        FROM scans s
        JOIN patients p ON s.patient_id = p.id
        WHERE s.status = 'Abnormal'
        GROUP BY s.category, s.category_title
        ORDER BY total_cases DESC
    """)
    gender_correlations = cursor.fetchall()

    # group by age
    cursor.execute("""
        SELECT 
            s.category,
            s.category_title,
            COUNT(*) FILTER (WHERE p.age BETWEEN 0 AND 14)::int AS age_0_14,
            COUNT(*) FILTER (WHERE p.age BETWEEN 15 AND 24)::int AS age_15_24,
            COUNT(*) FILTER (WHERE p.age BETWEEN 25 AND 44)::int AS age_25_44,
            COUNT(*) FILTER (WHERE p.age BETWEEN 45 AND 59)::int AS age_45_59,
            COUNT(*) FILTER (WHERE p.age BETWEEN 60 AND 74)::int AS age_60_74,
            COUNT(*) FILTER (WHERE p.age >= 75)::int AS age_75_plus,
            ROUND(COALESCE(AVG(p.age), 0)::numeric, 1)::float AS avg_age,
            COUNT(*)::int AS total_cases
        FROM scans s
        JOIN patients p ON s.patient_id = p.id
        WHERE s.status = 'Abnormal'
        GROUP BY s.category, s.category_title
        ORDER BY total_cases DESC
    """)
    age_correlations = cursor.fetchall()

    # breakdown for each disease
    cursor.execute("""
        SELECT 
            s.prediction AS disease,
            s.category,
            s.category_title,
            COUNT(*) FILTER (WHERE p.gender = 'Male')::int AS male_count,
            COUNT(*) FILTER (WHERE p.gender = 'Female')::int AS female_count,
            COUNT(*) FILTER (WHERE p.age BETWEEN 0 AND 14)::int AS age_0_14,
            COUNT(*) FILTER (WHERE p.age BETWEEN 15 AND 24)::int AS age_15_24,
            COUNT(*) FILTER (WHERE p.age BETWEEN 25 AND 44)::int AS age_25_44,
            COUNT(*) FILTER (WHERE p.age BETWEEN 45 AND 59)::int AS age_45_59,
            COUNT(*) FILTER (WHERE p.age BETWEEN 60 AND 74)::int AS age_60_74,
            COUNT(*) FILTER (WHERE p.age >= 75)::int AS age_75_plus,
            ROUND(COALESCE(AVG(p.age), 0)::numeric, 1)::float AS avg_age,
            COUNT(*)::int AS total_cases
        FROM scans s
        JOIN patients p ON s.patient_id = p.id
        WHERE s.status = 'Abnormal'
        GROUP BY s.prediction, s.category, s.category_title
        ORDER BY total_cases DESC
    """)
    disease_correlations = cursor.fetchall()

    return {
        "overview": scan_overview,
        "patients": patient_overview,
        "categories": category_breakdown,
        "age_groups": age_groups,
        "correlations": {
            "by_gender": gender_correlations,
            "by_age": age_correlations,
            "by_disease": disease_correlations
        }
    }
