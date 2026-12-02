const crypto = require("crypto");
const express = require("express");
const session = require("express-session");
const fs = require("fs");
const multer = require("multer");
const path = require("path");

const db = require("./db");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";
const ROOT_DIR = __dirname;
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(ROOT_DIR, "uploads");
app.set("trust proxy", 1);

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const VALID_EXAMS = {
  c: "c.html",
  "c++": "c++.html",
  java: "java.html",
  web: "web.html",
};

const ALLOWED_IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const base = path
      .basename(file.originalname, ext)
      .replace(/[^a-zA-Z0-9_-]/g, "_");
    cb(null, `${Date.now()}_${base}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, ALLOWED_IMAGE_EXT.has(ext));
  },
});

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const parts = String(storedHash || "").split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin === "http://127.0.0.1:5500" || origin === "http://localhost:5500") {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
  }
  next();
});
app.use(
  session({
    secret: process.env.SESSION_SECRET || "classesdb-node-secret-2026",
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: "lax" },
  })
);

// Block direct HTTP access to backend/database files
const BLOCKED_FILES = new Set([
  "/server.js",
  "/db.js",
  "/package.json",
  "/package-lock.json",
  "/sql-worker.ps1",
]);

app.use((req, res, next) => {
  const reqPath = req.path.toLowerCase();
  if (
    BLOCKED_FILES.has(reqPath) ||
    reqPath.startsWith("/database/") ||
    reqPath.endsWith(".ps1") ||
    reqPath.endsWith(".sql")
  ) {
    return res.status(404).send("Not found");
  }
  next();
});

app.use("/uploads", express.static(UPLOAD_DIR));
app.use(express.static(ROOT_DIR));

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/session", (req, res) => {
  res.json({
    loggedIn: Boolean(req.session.studentName),
    studentName: req.session.studentName || "",
    selectedExam: req.session.selectedExam || "",
  });
});

app.post("/register", async (req, res) => {
  const name = (req.body.name || "").trim();
  const password = req.body.pass || "";
  const phone = (req.body.phone || "").trim();
  const email = (req.body.email || "").trim();
  const course = (req.body.course || "").trim();
  const otherCourse = (req.body.other_course || "").trim();

  if (!name || !password || !phone || !email || !course || course === "Select") {
    return res.redirect("/registration.html?error=missing");
  }

  const existing = await db.query(
    "SELECT Id FROM dbo.Registrations WHERE LOWER(Email) = LOWER(@email)",
    { email }
  );

  if (existing.recordset.length > 0) {
    return res.redirect("/registration.html?error=exists");
  }

  const passwordHash = hashPassword(password);
  await db.query(
    `INSERT INTO dbo.Registrations (Name, PasswordHash, Phone, Email, Course, OtherCourse)
     VALUES (@name, @passwordHash, @phone, @email, @course, @otherCourse)`,
    {
      name,
      passwordHash,
      phone,
      email,
      course,
      otherCourse: otherCourse || null,
    }
  );

  return res.redirect("/login.html?registered=1");
});

app.post("/login", async (req, res) => {
  const nameOrEmail = (req.body.name || "").trim();
  const password = req.body.password || "";
  const exam = (req.body.exam || "").trim().toLowerCase();

  if (!VALID_EXAMS[exam]) {
    return res.redirect("/login.html?error=select_exam");
  }

  if (!nameOrEmail || !password) {
    return res.redirect("/login.html?error=invalid");
  }

  const result = await db.query(
    `SELECT Id, Name, PasswordHash
     FROM dbo.Registrations
     WHERE LOWER(Name) = LOWER(@identifier) OR LOWER(Email) = LOWER(@identifier)`,
    { identifier: nameOrEmail }
  );

  const matchedUser = result.recordset.find((row) =>
    verifyPassword(password, row.PasswordHash)
  );

  if (!matchedUser) {
    return res.redirect("/login.html?error=invalid");
  }

  req.session.studentId = matchedUser.Id;
  req.session.studentName = matchedUser.Name;
  req.session.selectedExam = exam;

  return res.redirect(`/${VALID_EXAMS[exam]}`);
});

app.post("/submit-exam", upload.single("image"), async (req, res) => {
  const examCode = (req.body.exam || "").trim().toLowerCase();
  if (!VALID_EXAMS[examCode]) {
    return res.redirect("/login.html?error=select_exam");
  }

  const studentName =
    (req.body.name || "").trim() ||
    (req.session.studentName || "").trim() ||
    "Guest Student";

  const photoPath = req.file ? `uploads/${req.file.filename}` : null;

  const qRes = await db.query(
    `SELECT QuestionNumber, QuestionText, CorrectAnswer
     FROM dbo.ExamQuestions
     WHERE ExamCode = @examCode
     ORDER BY QuestionNumber ASC`,
    { examCode }
  );

  const questions = qRes.recordset;
  if (questions.length === 0) {
    return res.status(400).send("Exam questions not found in classesDB.");
  }

  let score = 0;
  const breakdown = questions.map((q) => {
    const selected = String(req.body[`q${q.QuestionNumber}`] || "").trim();
    const isCorrect = selected === q.CorrectAnswer;
    if (isCorrect) score += 1;
    return {
      questionNumber: q.QuestionNumber,
      questionText: q.QuestionText,
      selectedAnswer: selected,
      correctAnswer: q.CorrectAnswer,
      isCorrect,
    };
  });

  const insertRes = await db.query(
    `INSERT INTO dbo.ExamResults
       (StudentId, StudentName, ExamCode, Score, TotalQuestions, PhotoPath, AnswersJson)
     OUTPUT INSERTED.Id AS ResultId
     VALUES (@studentId, @studentName, @examCode, @score, @totalQuestions, @photoPath, @answersJson)`,
    {
      studentId: req.session.studentId ?? null,
      studentName,
      examCode,
      score,
      totalQuestions: questions.length,
      photoPath,
      answersJson: JSON.stringify(breakdown),
    }
  );

  const resultId = insertRes.recordset[0].ResultId;
  req.session.lastResultId = resultId;

  return res.redirect(`/result.html?id=${resultId}`);
});

app.get("/api/result", async (req, res) => {
  const resultId = Number(req.query.id || req.session.lastResultId);
  if (!resultId || Number.isNaN(resultId)) {
    return res.status(404).json({ error: "Result not found" });
  }

  const result = await db.query(
    `SELECT r.Id, r.StudentName, r.ExamCode, r.Score, r.TotalQuestions,
            r.PhotoPath, r.AnswersJson, r.SubmittedAt, e.Title AS ExamTitle
     FROM dbo.ExamResults r
     INNER JOIN dbo.Exams e ON r.ExamCode = e.ExamCode
     WHERE r.Id = @resultId`,
    { resultId }
  );

  if (result.recordset.length === 0) {
    return res.status(404).json({ error: "Result not found" });
  }

  const row = result.recordset[0];
  let breakdown = [];
  if (row.AnswersJson) {
    try {
      breakdown = JSON.parse(row.AnswersJson);
    } catch {
      breakdown = [];
    }
  }

  return res.json({
    id: row.Id,
    studentName: row.StudentName,
    examCode: row.ExamCode,
    examTitle: row.ExamTitle,
    score: row.Score,
    total: row.TotalQuestions,
    photoPath: row.PhotoPath || "",
    submittedAt: row.SubmittedAt,
    breakdown,
  });
});

app.post("/contact", async (req, res) => {
  const name = (req.body.name || "").trim();
  const email = (req.body.email || "").trim();
  const subject = (req.body.subject || "").trim();
  const message = (req.body.message || "").trim();

  if (!name || !email || !subject || !message) {
    return res.redirect("/contact.html?error=missing");
  }

  await db.query(
    `INSERT INTO dbo.ContactMessages (Name, Email, Subject, Message)
     VALUES (@name, @email, @subject, @message)`,
    { name, email, subject, message }
  );

  return res.redirect("/contact.html?sent=1");
});

app.get("/logout", (req, res) => {
  req.session.destroy(() => {
    res.redirect("/logout.html");
  });
});

app.use((err, _req, res, _next) => {
  console.error("Server error:", err);
  res.status(500).send("Internal server error: " + err.message);
});

app.listen(PORT, HOST, () => {
  console.log(`Server running at http://127.0.0.1:${PORT}`);
  db.init();
});
