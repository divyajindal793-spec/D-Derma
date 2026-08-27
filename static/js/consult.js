(function () {
  "use strict";

  const CFG = window.__DDERMA__;
  const chatThread = document.getElementById("chat-thread");
  const textInput = document.getElementById("text-input");
  const sendBtn = document.getElementById("send-btn");
  const micBtn = document.getElementById("mic-btn");
  const formError = document.getElementById("form-error");
  const inputDock = document.getElementById("input-dock");
  const restartBtn = document.getElementById("restart-btn");
  const statusPill = document.getElementById("status-pill");

  const video = document.getElementById("camera-video");
  const canvas = document.getElementById("camera-canvas");
  const preview = document.getElementById("captured-preview");
  const placeholder = document.getElementById("viewfinder-placeholder");
  const cameraToggleBtn = document.getElementById("camera-toggle-btn");
  const captureBtn = document.getElementById("capture-btn");
  const retakeBtn = document.getElementById("retake-btn");
  const fileFallbackBtn = document.getElementById("file-fallback-btn");
  const fileInput = document.getElementById("file-input");

  let mediaStream = null;
  let capturedImageDataUrl = null;
  let isSending = false;

  /* ---------------- helpers ---------------- */

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  function scrollToBottom() {
    chatThread.scrollTop = chatThread.scrollHeight;
  }

  function showError(msg) {
    formError.textContent = msg;
    formError.classList.remove("hidden");
  }

  function clearError() {
    formError.classList.add("hidden");
    formError.textContent = "";
  }

  function appendBubble(role, text, imageUrl) {
    const row = document.createElement("div");
    row.className = "bubble-row " + role;
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.textContent = text || "";
    if (imageUrl) {
      const img = document.createElement("img");
      img.className = "attached";
      img.src = imageUrl;
      img.alt = "Uploaded skin photo";
      bubble.appendChild(img);
    }
    row.appendChild(bubble);
    chatThread.appendChild(row);
    scrollToBottom();
    return row;
  }

  function appendThinking() {
    const row = document.createElement("div");
    row.className = "bubble-row assistant";
    row.id = "thinking-row";
    row.innerHTML =
      '<div class="thinking-row"><span class="thinking-ring"></span> D-Derma is examining that…</div>';
    chatThread.appendChild(row);
    scrollToBottom();
  }

  function removeThinking() {
    const row = document.getElementById("thinking-row");
    if (row) row.remove();
  }

  /* ---- parse the FINAL_ASSESSMENT markdown-lite into a card ---- */
  function parseAssessment(raw) {
    const lines = raw.split("\n").map((l) => l.trim()).filter((l) => l.length);
    const sections = [];
    let current = null;

    lines.forEach((line) => {
      const headerMatch = line.match(/^\*\*(.+?)\*\*$/);
      if (headerMatch) {
        current = { title: headerMatch[1], bullets: [], paras: [] };
        sections.push(current);
        return;
      }
      if (!current) {
        current = { title: "Summary", bullets: [], paras: [] };
        sections.push(current);
      }
      const bulletMatch = line.match(/^[-•]\s*(.+)$/);
      if (bulletMatch) {
        current.bullets.push(bulletMatch[1]);
      } else {
        current.paras.push(line);
      }
    });

    let html = "";
    sections.forEach((sec) => {
      const isRedFlag = /doctor|urgent|emergency/i.test(sec.title);
      html += `<div class="assessment-section${isRedFlag ? " redflags" : ""}">`;
      html += `<h4>${escapeHtml(sec.title)}</h4>`;
      if (sec.bullets.length) {
        html += "<ul>" + sec.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("") + "</ul>";
      }
      sec.paras.forEach((p) => {
        html += `<p>${escapeHtml(p)}</p>`;
      });
      html += "</div>";
    });
    return html;
  }

  function appendAssessmentCard(raw) {
    const row = document.createElement("div");
    row.className = "bubble-row assistant";
    row.style.width = "100%";
    row.innerHTML = `
      <div class="assessment-card" style="width:100%;">
        <span class="eyebrow">✓ D-Derma · summary</span>
        <h2>Here's what I'm seeing</h2>
        ${parseAssessment(raw)}
        <div class="assessment-footer">
          <span>Not a diagnosis — please confirm with a licensed dermatologist.</span>
        </div>
      </div>`;
    chatThread.appendChild(row);
    scrollToBottom();
  }

  function renderExistingFinalBlocks() {
    document.querySelectorAll("[data-final-raw]").forEach((el) => {
      const raw = el.getAttribute("data-final-raw");
      const bubble = el.closest(".bubble");
      if (bubble) {
        bubble.outerHTML = `<div class="assessment-card" style="width:100%;">
          <span class="eyebrow">✓ D-Derma · summary</span>
          <h2>Here's what I'm seeing</h2>
          ${parseAssessment(raw)}
          <div class="assessment-footer">
            <span>Not a diagnosis — please confirm with a licensed dermatologist.</span>
          </div>
        </div>`;
      }
    });
  }

  function lockConversation() {
    inputDock.classList.add("hidden");
    restartBtn.classList.remove("hidden");
    statusPill.textContent = "Assessment ready";
  }

  /* ---------------- camera ---------------- */

  async function openCamera() {
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      video.srcObject = mediaStream;
      video.classList.remove("hidden");
      placeholder.classList.add("hidden");
      preview.classList.add("hidden");
      captureBtn.classList.remove("hidden");
      cameraToggleBtn.classList.add("hidden");
      retakeBtn.classList.add("hidden");
    } catch (err) {
      showError("Couldn't access the camera (" + err.message + "). Try uploading a photo instead.");
    }
  }

  function stopCamera() {
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
      mediaStream = null;
    }
  }

  function capturePhoto() {
    const w = video.videoWidth || 480;
    const h = video.videoHeight || 480;
    const size = Math.min(w, h);
    canvas.width = 400;
    canvas.height = 400;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, (w - size) / 2, (h - size) / 2, size, size, 0, 0, 400, 400);
    capturedImageDataUrl = canvas.toDataURL("image/jpeg", 0.85);
    preview.src = capturedImageDataUrl;
    preview.classList.remove("hidden");
    video.classList.add("hidden");
    captureBtn.classList.add("hidden");
    retakeBtn.classList.remove("hidden");
    stopCamera();
  }

  function retake() {
    capturedImageDataUrl = null;
    preview.classList.add("hidden");
    retakeBtn.classList.add("hidden");
    openCamera();
  }

  cameraToggleBtn.addEventListener("click", openCamera);
  captureBtn.addEventListener("click", capturePhoto);
  retakeBtn.addEventListener("click", retake);

  fileFallbackBtn.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => {
    const file = fileInput.files[0];
    if (!file) return;
    stopCamera();
    const reader = new FileReader();
    reader.onload = () => {
      capturedImageDataUrl = reader.result;
      preview.src = capturedImageDataUrl;
      preview.classList.remove("hidden");
      video.classList.add("hidden");
      placeholder.classList.add("hidden");
      captureBtn.classList.add("hidden");
      cameraToggleBtn.classList.add("hidden");
      retakeBtn.classList.remove("hidden");
    };
    reader.readAsDataURL(file);
  });

  /* ---------------- mic / speech-to-text ---------------- */

  const SpeechRecognitionImpl = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recognizer = null;
  let listening = false;
  let baseTextBeforeListening = "";

  if (SpeechRecognitionImpl) {
    recognizer = new SpeechRecognitionImpl();
    recognizer.continuous = true;
    recognizer.interimResults = true;
    recognizer.lang = "en-US";

    recognizer.onresult = (event) => {
      let transcript = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      textInput.value = (baseTextBeforeListening + " " + transcript).trim();
      autoGrow();
    };
    recognizer.onerror = () => stopListening();
    recognizer.onend = () => {
      if (listening) {
        // auto-restart if the browser stopped it while we still want to listen
        try { recognizer.start(); } catch (e) { stopListening(); }
      }
    };
  } else {
    micBtn.disabled = true;
    micBtn.title = "Voice input isn't supported in this browser — try typing instead.";
  }

  function startListening() {
    if (!recognizer) return;
    baseTextBeforeListening = textInput.value;
    listening = true;
    micBtn.classList.add("listening");
    try { recognizer.start(); } catch (e) { /* already started */ }
  }

  function stopListening() {
    listening = false;
    micBtn.classList.remove("listening");
    if (recognizer) {
      try { recognizer.stop(); } catch (e) { /* noop */ }
    }
  }

  micBtn.addEventListener("click", () => {
    if (listening) stopListening();
    else startListening();
  });

  function autoGrow() {
    textInput.style.height = "auto";
    textInput.style.height = Math.min(textInput.scrollHeight, 140) + "px";
  }
  textInput.addEventListener("input", autoGrow);
  textInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  /* ---------------- sending ---------------- */

  async function sendMessage() {
    if (isSending) return;
    clearError();
    if (listening) stopListening();

    const text = textInput.value.trim();
    const image = capturedImageDataUrl;

    if (!text && !image) {
      showError("Add a description or capture a photo first.");
      return;
    }

    appendBubble("user", text, image);
    textInput.value = "";
    autoGrow();
    const sentImage = image;
    capturedImageDataUrl = null;
    resetCaptureZoneAfterSend();

    isSending = true;
    sendBtn.disabled = true;
    appendThinking();

    try {
      const resp = await fetch(CFG.sendUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": CFG.csrfToken,
        },
        body: JSON.stringify({ text: text, image: sentImage }),
      });
      const data = await resp.json();
      removeThinking();

      if (!resp.ok) {
        showError(data.error || "Something went wrong. Please try again.");
      } else if (data.is_final) {
        appendAssessmentCard(data.reply);
        lockConversation();
      } else {
        appendBubble("assistant", data.reply, null);
      }
    } catch (err) {
      removeThinking();
      showError("Network error — please check your connection and try again.");
    } finally {
      isSending = false;
      sendBtn.disabled = false;
    }
  }

  function resetCaptureZoneAfterSend() {
    preview.classList.add("hidden");
    retakeBtn.classList.add("hidden");
    video.classList.add("hidden");
    placeholder.classList.remove("hidden");
    cameraToggleBtn.classList.remove("hidden");
    captureBtn.classList.add("hidden");
  }

  sendBtn.addEventListener("click", sendMessage);

  restartBtn.addEventListener("click", () => {
    window.location.href = CFG.newConsultationUrl;
  });

  /* ---------------- init ---------------- */
  renderExistingFinalBlocks();
  if (CFG.status === "complete") {
    lockConversation();
  }
  scrollToBottom();
})();
