// =========================================================
// CONFIGURATION & REAL-TIME SYNC
// Uses BroadcastChannel for instant local/multi-tab preview.
// To track students across different devices, plug in Firebase Realtime DB here.
// =========================================================
const channel = new BroadcastChannel("mock_test_live");

const SAMPLE_QUESTIONS = [
  {
    qNo: "1",
    section: "Stock Market Basics",
    text: "What is the primary function of a stock exchange?",
    options: {
      A: "To print currency",
      B: "To facilitate buying and selling of securities",
      C: "To issue bank loans",
      D: "To fix retail inflation"
    },
    answer: "B",
    explanation: "A stock exchange provides an organised marketplace for trading securities.",
    marks: 1
  },
  {
    qNo: "2",
    section: "Stock Market Basics",
    text: "Which are major stock exchanges in India?",
    options: {
      A: "NYSE and NASDAQ",
      B: "LSE and TSE",
      C: "NSE and BSE",
      D: "SGX and HKEX"
    },
    answer: "C",
    explanation: "NSE and BSE are India's major stock exchanges.",
    marks: 1
  }
];

let questions = [];
let studentState = {
  id: "stu_" + Math.random().toString(36).slice(2, 8),
  name: "",
  answers: {},      // { index: "A" | "B" | "C" | "D" }
  skipped: {},      // { index: true }
  currentIndex: 0,
  submitted: false,
  score: 0,
  maxScore: 0
};
let testConfig = {
  title: "Sarkar Traders Stock Market Mock Test",
  duration: 15,
  applySameMarks: true,
  globalMarks: 1,
  questionsSheetUrl: "",
  answersSheetUrl: ""
};
let timerInterval = null;
let liveStudents = {}; // Admin live monitor map

// =========================================================
// CSV PARSERS (Handles Sarkar Traders Banner Rows & Quoted Text)
// =========================================================
function csvToRows(csvText) {
  const rows = [];
  let row = [], cell = "", inQuotes = false;
  for (let i = 0; i < csvText.length; i++) {
    const c = csvText[i], next = csvText[i + 1];
    if (c === '"' && inQuotes && next === '"') { cell += '"'; i++; }
    else if (c === '"') { inQuotes = !inQuotes; }
    else if (c === "," && !inQuotes) { row.push(cell.trim()); cell = ""; }
    else if ((c === "\n" || c === "\r") && !inQuotes) {
      if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
      row = []; cell = "";
      if (c === "\r" && next === "\n") i++;
    } else { cell += c; }
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows;
}

function parseSheetWithHeader(csvText, keyColumn = "Q.No.") {
  const rows = csvToRows(csvText);
  const headerIdx = rows.findIndex(r => r.some(col => col.toLowerCase() === keyColumn.toLowerCase()));
  if (headerIdx === -1) return [];

  const headers = rows[headerIdx].map(h => h.trim());
  return rows.slice(headerIdx + 1)
    .filter(r => r[0] && r[0].trim() !== "")
    .map(r => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = (r[i] || "").trim(); });
      return obj;
    });
}

async function fetchAndMergeSheets(qUrl, aUrl, defaultMarks = 1, customMarks = null) {
  const [qRes, aRes] = await Promise.all([fetch(qUrl), fetch(aUrl)]);
  const [qCsv, aCsv] = await Promise.all([qRes.text(), aRes.text()]);

  const studentRows = parseSheetWithHeader(qCsv, "Q.No.");
  const answerRows = parseSheetWithHeader(aCsv, "Q.No.");

  const answerMap = {};
  answerRows.forEach(row => {
    answerMap[row["Q.No."]] = {
      correct: (row["Correct Answer"] || "").toUpperCase(),
      explanation: row["Explanation"] || ""
    };
  });

  return studentRows.map((row, idx) => {
    const qNo = row["Q.No."];
    const key = answerMap[qNo] || { correct: "A", explanation: "" };
    const m = (customMarks && customMarks[idx] !== undefined) ? Number(customMarks[idx]) : defaultMarks;
    return {
      qNo,
      section: row["Section"] || "General",
      text: row["Question"] || "",
      options: {
        A: row["Option A"] || "",
        B: row["Option B"] || "",
        C: row["Option C"] || "",
        D: row["Option D"] || ""
      },
      answer: key.correct,
      explanation: key.explanation,
      marks: m || 1
    };
  });
}

function showView(id) {
  document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
  document.getElementById(id).classList.add("active");
}

// URL-safe Base64 helpers
function encodeConfig(obj) {
  return btoa(unescape(encodeURIComponent(JSON.stringify(obj))))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeConfig(str) {
  let b64 = str.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  return JSON.parse(decodeURIComponent(escape(atob(b64))));
}

// =========================================================
// ADMIN DASHBOARD LOGIC
// =========================================================
function renderAdminQuestions() {
  const list = document.getElementById("admin-questions-list");
  document.getElementById("q-count").textContent = questions.length;
  const same = document.getElementById("apply-same-marks").checked;
  const gMarks = Number(document.getElementById("global-marks").value) || 1;

  list.innerHTML = questions.map((q, idx) => {
    const m = same ? gMarks : q.marks;
    return `
      <div class="q-item">
        <div>
          <strong>Q${q.qNo || idx + 1} (${q.section || "General"}):</strong> ${q.text}
          <div class="hint">Correct: ${q.answer}${q.explanation ? " • " + q.explanation : ""}</div>
        </div>
        <div>
          <label class="hint">Marks</label>
          <input type="number" min="1" value="${m}" ${same ? "disabled" : ""} data-idx="${idx}" class="indiv-mark-input" />
        </div>
      </div>`;
  }).join("");

  document.querySelectorAll(".indiv-mark-input").forEach(inp => {
    inp.addEventListener("change", e => {
      questions[e.target.dataset.idx].marks = Number(e.target.value) || 1;
    });
  });
}

function broadcastUpdate() {
  const payload = { ...studentState, updatedAt: Date.now() };
  channel.postMessage(payload);
  localStorage.setItem("live_" + studentState.id, JSON.stringify(payload));
}

function renderLiveStudents() {
  const container = document.getElementById("live-students-container");
  const entries = Object.values(liveStudents);
  if (!entries.length) {
    container.innerHTML = `<p class="empty-state">No students have joined yet. Open the shared link in a new tab to preview.</p>`;
    return;
  }
  container.innerHTML = entries.map(s => {
    const selections = Object.entries(s.answers || {})
      .map(([idx, opt]) => `Q${Number(idx) + 1}: <b>${opt}</b>`)
      .join(", ") || "None yet";
    return `
      <div class="student-card">
        <div class="s-head">
          <span>${s.name}</span>
          <span class="status-pill ${s.submitted ? "done" : ""}">${s.submitted ? `Submitted (${s.score}/${s.maxScore})` : "In Progress"}</span>
        </div>
        <div class="hint" style="margin-top:6px;">Selections: ${selections}</div>
      </div>`;
  }).join("");
}

channel.onmessage = e => {
  if (e.data && e.data.id) {
    liveStudents[e.data.id] = e.data;
    renderLiveStudents();
  }
};

window.addEventListener("storage", e => {
  if (e.key && e.key.startsWith("live_") && e.newValue) {
    const data = JSON.parse(e.newValue);
    liveStudents[data.id] = data;
    renderLiveStudents();
  }
});

document.getElementById("load-sheet-btn").addEventListener("click", async () => {
  const qUrl = document.getElementById("questions-sheet-url").value.trim();
  const aUrl = document.getElementById("answers-sheet-url").value.trim();
  const status = document.getElementById("sheet-status");

  if (!qUrl || !aUrl) {
    status.textContent = "Please paste both the Student Mock Test and Teacher Answer Key CSV links.";
    return;
  }

  try {
    status.textContent = "Loading and merging both Google Sheet tabs...";
    const defaultMarks = Number(document.getElementById("global-marks").value) || 1;
    questions = await fetchAndMergeSheets(qUrl, aUrl, defaultMarks);
    testConfig.questionsSheetUrl = qUrl;
    testConfig.answersSheetUrl = aUrl;
    status.textContent = `Successfully loaded ${questions.length} questions (merged with Answer Key).`;
    renderAdminQuestions();
  } catch (err) {
    status.textContent = "Failed to load sheets. Ensure both tabs are published to web as CSV.";
  }
});

document.getElementById("load-demo-btn").addEventListener("click", () => {
  questions = JSON.parse(JSON.stringify(SAMPLE_QUESTIONS));
  testConfig.questionsSheetUrl = "";
  testConfig.answersSheetUrl = "";
  document.getElementById("sheet-status").textContent = `Loaded ${questions.length} sample questions.`;
  renderAdminQuestions();
});

document.getElementById("apply-same-marks").addEventListener("change", e => {
  document.getElementById("global-marks-wrap").style.opacity = e.target.checked ? "1" : "0.5";
  renderAdminQuestions();
});
document.getElementById("global-marks").addEventListener("change", renderAdminQuestions);

// Generate SHORT student link (no URI Too Long error!)
document.getElementById("generate-link-btn").addEventListener("click", () => {
  if (!questions.length) return alert("Load questions first.");
  testConfig.title = document.getElementById("test-title").value.trim() || "Mock Test";
  testConfig.duration = Number(document.getElementById("test-duration").value) || 15;
  testConfig.applySameMarks = document.getElementById("apply-same-marks").checked;
  testConfig.globalMarks = Number(document.getElementById("global-marks").value) || 1;

  const linkStatus = document.getElementById("link-status");
  let payload;

  if (testConfig.questionsSheetUrl && testConfig.answersSheetUrl) {
    // COMPACT MODE: Only encode sheet URLs & settings (tiny URL, never hits server limit!)
    payload = {
      m: "s", // sheet mode
      t: testConfig.title,
      d: testConfig.duration,
      sm: testConfig.applySameMarks ? 1 : 0,
      gm: testConfig.globalMarks,
      q: testConfig.questionsSheetUrl,
      a: testConfig.answersSheetUrl
    };
    if (!testConfig.applySameMarks) {
      payload.cm = questions.map(q => q.marks); // compact array of individual marks
    }
    linkStatus.textContent = "Short link generated using your live Google Sheet references.";
  } else {
    // DEMO / LOCAL MODE: Encode questions in URL hash (#test=...) so server never receives long query string
    const finalQuestions = questions.map(q => ({
      ...q,
      marks: testConfig.applySameMarks ? testConfig.globalMarks : q.marks
    }));
    payload = { m: "d", config: testConfig, questions: finalQuestions };
    linkStatus.textContent = "Link generated using hash mode (for sample questions).";
  }

  const encoded = encodeConfig(payload);
  const link = `${location.origin}${location.pathname}#test=${encoded}`;
  document.getElementById("share-url").value = link;
  document.getElementById("share-box").classList.remove("hidden");
});

document.getElementById("copy-link-btn").addEventListener("click", () => {
  const inp = document.getElementById("share-url");
  inp.select();
  navigator.clipboard.writeText(inp.value);
  alert("Student link copied!");
});

// =========================================================
// STUDENT TEST LOGIC
// =========================================================
function renderQuestion() {
  const idx = studentState.currentIndex;
  const q = questions[idx];
  document.getElementById("current-q-num").textContent = idx + 1;
  document.getElementById("total-q-num").textContent = questions.length;
  document.getElementById("current-q-section").textContent = q.section || "General";
  document.getElementById("current-q-marks").textContent = q.marks;
  document.getElementById("question-text").textContent = q.text;

  const opts = document.getElementById("options-container");
  opts.innerHTML = Object.entries(q.options).map(([key, val]) => `
    <button class="option-btn ${studentState.answers[idx] === key ? "selected" : ""}" data-opt="${key}">
      <strong>${key}.</strong> ${val}
    </button>
  `).join("");

  opts.querySelectorAll(".option-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      studentState.answers[idx] = btn.dataset.opt;
      delete studentState.skipped[idx];
      renderQuestion();
      renderPalette();
      broadcastUpdate();
    });
  });

  document.getElementById("prev-btn").disabled = idx === 0;
  document.getElementById("next-btn").disabled = idx === questions.length - 1;
}

function renderPalette() {
  const pal = document.getElementById("question-palette");
  pal.innerHTML = questions.map((_, i) => {
    const cls = [
      "pal-btn",
      studentState.answers[i] ? "answered" : "",
      studentState.skipped[i] ? "skipped" : "",
      studentState.currentIndex === i ? "current" : ""
    ].join(" ");
    return `<button class="${cls}" data-i="${i}">${i + 1}</button>`;
  }).join("");
  pal.querySelectorAll(".pal-btn").forEach(b => {
    b.addEventListener("click", () => {
      studentState.currentIndex = Number(b.dataset.i);
      renderQuestion();
      renderPalette();
    });
  });
}

function startTimer(minutes) {
  let seconds = minutes * 60;
  const display = document.getElementById("timer-display");
  const tick = () => {
    const m = String(Math.floor(seconds / 60)).padStart(2, "0");
    const s = String(seconds % 60).padStart(2, "0");
    display.textContent = `${m}:${s}`;
    if (seconds <= 0) {
      clearInterval(timerInterval);
      submitTest("Time ended — your test was automatically submitted.");
    }
    seconds--;
  };
  tick();
  timerInterval = setInterval(tick, 1000);
}

function submitTest(reason) {
  if (studentState.submitted) return;
  clearInterval(timerInterval);
  studentState.submitted = true;

  let score = 0, maxScore = 0, correct = 0, wrong = 0, skipped = 0;
  const reviewHtml = questions.map((q, i) => {
    maxScore += q.marks;
    const picked = studentState.answers[i];
    let statusClass = "skipped", statusText = "Skipped";
    if (!picked) {
      skipped++;
    } else if (picked === q.answer) {
      score += q.marks;
      correct++;
      statusClass = "correct";
      statusText = "Correct";
    } else {
      wrong++;
      statusClass = "wrong";
      statusText = `Wrong (Your answer: ${picked})`;
    }
    return `
      <div class="review-item">
        <div class="review-status ${statusClass}">Q${i + 1} • ${statusText} • Correct Answer: ${q.answer}</div>
        <div><strong>${q.text}</strong></div>
        ${q.explanation ? `<div class="explanation">${q.explanation}</div>` : ""}
      </div>`;
  }).join("");

  studentState.score = score;
  studentState.maxScore = maxScore;
  broadcastUpdate();

  document.getElementById("result-reason").textContent = reason;
  document.getElementById("final-score").textContent = score;
  document.getElementById("max-score").textContent = maxScore;
  document.getElementById("stat-correct").textContent = correct;
  document.getElementById("stat-wrong").textContent = wrong;
  document.getElementById("stat-skipped").textContent = skipped;
  document.getElementById("review-container").innerHTML = reviewHtml;
  showView("result-view");
}

document.getElementById("start-test-btn").addEventListener("click", () => {
  if (!questions.length) return alert("Questions are still loading. Please wait a moment.");
  const name = document.getElementById("student-name-input").value.trim();
  if (!name) return alert("Please enter your name.");
  studentState.name = name;
  document.getElementById("active-student-name").textContent = name;
  document.getElementById("active-test-title").textContent = testConfig.title;
  showView("student-test-view");
  renderQuestion();
  renderPalette();
  startTimer(testConfig.duration);
  broadcastUpdate();
});

document.getElementById("prev-btn").addEventListener("click", () => {
  if (studentState.currentIndex > 0) { studentState.currentIndex--; renderQuestion(); renderPalette(); }
});
document.getElementById("next-btn").addEventListener("click", () => {
  if (studentState.currentIndex < questions.length - 1) { studentState.currentIndex++; renderQuestion(); renderPalette(); }
});
document.getElementById("skip-btn").addEventListener("click", () => {
  const idx = studentState.currentIndex;
  delete studentState.answers[idx];
  studentState.skipped[idx] = true;
  if (idx < questions.length - 1) studentState.currentIndex++;
  renderQuestion();
  renderPalette();
  broadcastUpdate();
});
document.getElementById("submit-test-btn").addEventListener("click", () => {
  if (confirm("Submit your test now?")) submitTest("Submitted manually before time ended.");
});

// =========================================================
// INITIALIZE ROUTE (Admin vs Shared Student Link)
// Supports #test=... (short hash links) and legacy ?test=...
// =========================================================
(async function init() {
  const hashMatch = location.hash.match(/test=([^&]+)/);
  const queryEncoded = new URLSearchParams(location.search).get("test");
  const encoded = hashMatch ? hashMatch[1] : queryEncoded;

  if (encoded) {
    try {
      const data = decodeConfig(decodeURIComponent(encoded));
      showView("student-login-view");

      if (data.m === "s") {
        // Short sheet-mode link: fetch live questions from Google Sheets
        testConfig.title = data.t || "Mock Test";
        testConfig.duration = Number(data.d) || 15;
        testConfig.applySameMarks = Boolean(data.sm);
        testConfig.globalMarks = Number(data.gm) || 1;
        document.getElementById("student-test-title").textContent = testConfig.title;
        const loadStatus = document.getElementById("student-load-status");
        const startBtn = document.getElementById("start-test-btn");
        startBtn.disabled = true;
        loadStatus.textContent = "Loading questions...";

        questions = await fetchAndMergeSheets(
          data.q,
          data.a,
          testConfig.globalMarks,
          data.cm || null
        );
        document.getElementById("student-test-info").textContent = `${questions.length} Questions • ${testConfig.duration} Minutes`;
        loadStatus.textContent = "";
        startBtn.disabled = false;
      } else {
        // Demo / direct mode
        testConfig = data.config;
        questions = data.questions;
        document.getElementById("student-test-title").textContent = testConfig.title;
        document.getElementById("student-test-info").textContent = `${questions.length} Questions • ${testConfig.duration} Minutes`;
      }
      return;
    } catch (e) {
      alert("Invalid or unreadable test link.");
    }
  }
  showView("admin-view");
})();
