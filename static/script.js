const socket = io({
  transports: ["websocket", "polling"],
  reconnection: true,
  reconnectionAttempts: 10,
  reconnectionDelay: 2000
});

socket.on("connect", function () {
  console.log("Connected to server:", socket.id);
});

socket.on("connect_error", function (error) {
  console.error("Socket connection failed:", error.message);
});

socket.on("disconnect", function (reason) {
  console.log("Disconnected:", reason);
});
let roomID = "";
let username = "";
let sessionToken = "";

const MAX_FILE_SIZE = 10 * 1024 * 1024;

// JOIN ROOM
function joinRoom() {
  const nameVal = document.getElementById("usernameInput").value.trim();
  const roomVal = document.getElementById("roomInput").value.trim();
  const err = document.getElementById("joinError");

  if (!nameVal) {
    err.textContent = "Please enter your name.";
    return;
  }

  if (!roomVal) {
    err.textContent = "Please enter a room ID.";
    return;
  }

  err.textContent = "";

  username = nameVal;
  roomID = roomVal;
  sessionToken = "";

  socket.emit("join", {
    room: roomID,
    username
  });

  document.getElementById("joinScreen").classList.add("hidden");
  document.getElementById("chatScreen").classList.remove("hidden");
  document.getElementById("roomLabel").textContent = "Room: " + roomID;
  document.getElementById("msgInput").focus();
}

// RECEIVE SESSION TOKEN
socket.on("joined", function(data) {
  sessionToken = data.token;
});

// LEAVE ROOM
function leaveRoom() {
  socket.emit("leave", {
    room: roomID,
    username
  });

  roomID = "";
  username = "";
  sessionToken = "";

  document.getElementById("chatBox").innerHTML = "";

  document.getElementById("chatScreen").classList.add("hidden");
  document.getElementById("joinScreen").classList.remove("hidden");

  document.getElementById("usernameInput").value = "";
  document.getElementById("roomInput").value = "";

  const fileInput = document.getElementById("fileInput");
  if (fileInput) fileInput.value = "";
}

// SEND MESSAGE
function sendMsg() {
  const input = document.getElementById("msgInput");
  const msg = input.value.trim();

  if (!msg || !roomID) return;

  socket.emit("message", {
    room: roomID,
    msg,
    username
  });

  input.value = "";
  input.focus();
}

// FORMAT TIME
function formatTime() {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });
}

// DISPLAY MESSAGE
function appendMessage(msg, sender, isOwn) {
  const box = document.getElementById("chatBox");

  const row = document.createElement("div");
  row.className = "msg-row" + (isOwn ? " own" : "");

  if (!isOwn) {
    const senderEl = document.createElement("div");
    senderEl.className = "msg-sender";
    senderEl.textContent = sender;
    row.appendChild(senderEl);
  }

  const bubble = document.createElement("div");
  bubble.className = "msg-bubble";
  bubble.textContent = msg;
  row.appendChild(bubble);

  const time = document.createElement("div");
  time.className = "msg-time";
  time.textContent = formatTime();
  row.appendChild(time);

  box.appendChild(row);
  box.scrollTop = box.scrollHeight;
}

// SYSTEM MESSAGE
function appendSystem(text) {
  const box = document.getElementById("chatBox");

  const el = document.createElement("div");
  el.className = "system-msg";
  el.textContent = text;

  box.appendChild(el);
  box.scrollTop = box.scrollHeight;
}

// DISPLAY FILE
function appendFile(data) {
  if (!data || !data.id || !data.filename) return;

  const box = document.getElementById("chatBox");

  const row = document.createElement("div");
  const isOwn = data.username === username;

  row.className = "msg-row" + (isOwn ? " own" : "");

  const card = document.createElement("div");
  card.className = "msg-bubble file-message";

  if (!isOwn) {
    const sender = document.createElement("div");
    sender.className = "msg-sender";
    sender.textContent = data.username || "Anonymous";
    card.appendChild(sender);
  }

  const name = document.createElement("div");
  name.className = "file-name";
  name.textContent = "📎 " + data.filename;

  const size = document.createElement("div");
  size.className = "file-size";
  size.textContent = formatSize(data.size);

  const download = document.createElement("a");
  download.className = "file-download";
  download.textContent = "Download";
  download.href =
    "/download/" + encodeURIComponent(data.id) +
    "?token=" + encodeURIComponent(sessionToken);

  download.setAttribute("download", data.filename);

  card.appendChild(name);
  card.appendChild(size);
  card.appendChild(download);

  row.appendChild(card);
  box.appendChild(row);

  box.scrollTop = box.scrollHeight;
}

// FORMAT FILE SIZE
function formatSize(bytes) {
  if (!bytes) return "File";

  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) {
    return (bytes / 1024).toFixed(1) + " KB";
  }

  return (bytes / (1024 * 1024)).toFixed(2) + " MB";
}

// OPEN FILE PICKER
function selectFile() {
  if (!roomID) {
    alert("Join a room first.");
    return;
  }

  document.getElementById("fileInput").click();
}

// UPLOAD FILE
async function uploadFile() {
  const input = document.getElementById("fileInput");
  const file = input.files[0];

  if (!file) return;

  if (!sessionToken) {
    alert("Please wait until you have joined the room.");
    input.value = "";
    return;
  }

  if (file.size > MAX_FILE_SIZE) {
    alert("Maximum file size is 10 MB.");
    input.value = "";
    return;
  }

  const formData = new FormData();

  formData.append("file", file);
  formData.append("token", sessionToken);

  const attachBtn = document.getElementById("attachBtn");

  if (attachBtn) {
    attachBtn.disabled = true;
    attachBtn.textContent = "Uploading...";
  }

  try {
    const response = await fetch("/upload", {
      method: "POST",
      body: formData
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Upload failed.");
    }

  } catch (error) {
    alert(error.message || "Could not upload file.");
  } finally {
    input.value = "";

    if (attachBtn) {
      attachBtn.disabled = false;
      attachBtn.textContent = "📎";
    }
  }
}

// RECEIVE NORMAL MESSAGES
socket.on("message", function(data) {
  const isOwn = data.username === username;
  appendMessage(data.msg, data.username, isOwn);
});

// RECEIVE SYSTEM MESSAGES
socket.on("system", function(data) {
  appendSystem(data.msg);

  const count = data.users ? data.users.length : 0;

  document.getElementById("onlineCount").textContent =
    count + " online";
});

// RECEIVE SHARED FILES
socket.on("file_shared", function(data) {
  appendFile(data);
});

// FILE PICKER EVENT
document.addEventListener("DOMContentLoaded", function() {
  const fileInput = document.getElementById("fileInput");

  if (fileInput) {
    fileInput.addEventListener("change", uploadFile);
  }
});

// ENTER KEY
document.addEventListener("keydown", function(e) {
  if (e.key === "Enter") {
    if (e.target.id === "msgInput") {
      e.preventDefault();
      sendMsg();
    } else if (
      !document.getElementById("chatScreen").classList.contains("hidden") &&
      e.target.id !== "fileInput"
    ) {
      return;
    } else if (
      document.getElementById("chatScreen").classList.contains("hidden")
    ) {
      joinRoom();
    }
  }
});
