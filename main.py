import os
import uuid
import tempfile

from flask import (
    Flask, render_template, request,
    jsonify, send_file, abort
)
from flask_socketio import (
    SocketIO, join_room, leave_room, send, emit
)
from werkzeug.utils import secure_filename

app = Flask(__name__, template_folder="templates")

app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024

socketio = SocketIO(
    app,
    cors_allowed_origins=[
        "https://linkchat-xdlu.onrender.com"
    ]
)

# Temporary storage: files can disappear when the server restarts.
UPLOAD_FOLDER = os.path.join(tempfile.gettempdir(), "livechat_uploads")
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

rooms = {}
sid_info = {}
upload_tokens = {}
shared_files = {}


@app.route("/")
def home():
    return render_template("index.html")


# JOIN ROOM
@socketio.on("join")
def on_join(data):
    from flask import request as socket_request

    room = str(data.get("room", "")).strip()
    username = str(data.get("username", "Anonymous")).strip()

    if not room or not username:
        return

    token = uuid.uuid4().hex

    join_room(room)

    if room not in rooms:
        rooms[room] = []

    rooms[room].append(username)

    sid_info[socket_request.sid] = {
        "room": room,
        "username": username,
        "token": token
    }

    upload_tokens[token] = {
        "room": room,
        "username": username
    }

    emit("joined", {"token": token})

    emit(
        "system",
        {"msg": f"{username} joined the room.", "users": rooms[room]},
        to=room
    )


# NORMAL MESSAGE
@socketio.on("message")
def handle_message(data):
    from flask import request as socket_request

    info = sid_info.get(socket_request.sid)

    if not info:
        return

    msg = str(data.get("msg", "")).strip()

    if not msg or len(msg) > 500:
        return

    send(
        {"msg": msg, "username": info["username"]},
        to=info["room"]
    )


# FILE UPLOAD
@app.route("/upload", methods=["POST"])
def upload_file():
    token = request.form.get("token", "")
    info = upload_tokens.get(token)

    if not info:
        return jsonify({"error": "Invalid or expired session."}), 403

    if "file" not in request.files:
        return jsonify({"error": "No file selected."}), 400

    file = request.files["file"]

    if not file.filename:
        return jsonify({"error": "No file selected."}), 400

    filename = secure_filename(file.filename)

    if not filename:
        return jsonify({"error": "Invalid filename."}), 400

    file_id = uuid.uuid4().hex
    saved_path = os.path.join(UPLOAD_FOLDER, file_id)

    try:
        file.save(saved_path)

        if os.path.getsize(saved_path) > 10 * 1024 * 1024:
            os.remove(saved_path)
            return jsonify({"error": "File exceeds 10 MB."}), 413

        shared_files[file_id] = {
            "path": saved_path,
            "filename": filename,
            "room": info["room"],
            "username": info["username"]
        }

        file_data = {
            "id": file_id,
            "filename": filename,
            "username": info["username"],
            "size": os.path.getsize(saved_path)
        }

        socketio.emit(
            "file_shared",
            file_data,
            to=info["room"]
        )

        return jsonify({"success": True, "file": file_data})

    except Exception:
        if os.path.exists(saved_path):
            os.remove(saved_path)

        return jsonify({"error": "Upload failed."}), 500


# FILE DOWNLOAD
@app.route("/download/<file_id>")
def download_file(file_id):
    token = request.args.get("token", "")
    info = upload_tokens.get(token)
    file_info = shared_files.get(file_id)

    if not info or not file_info:
        abort(403)

    # Only members of the same room can download the file.
    if info["room"] != file_info["room"]:
        abort(403)

    if not os.path.exists(file_info["path"]):
        abort(404)

    return send_file(
        file_info["path"],
        as_attachment=True,
        download_name=file_info["filename"],
        mimetype="application/octet-stream"
    )


# LEAVE ROOM
@socketio.on("leave")
def on_leave(data):
    from flask import request as socket_request

    info = sid_info.pop(socket_request.sid, None)

    if not info:
        return

    room = info["room"]
    username = info["username"]

    upload_tokens.pop(info["token"], None)

    leave_room(room)

    if room in rooms and username in rooms[room]:
        rooms[room].remove(username)

    emit(
        "system",
        {"msg": f"{username} left the room.", "users": rooms.get(room, [])},
        to=room
    )


# DISCONNECT
@socketio.on("disconnect")
def on_disconnect():
    from flask import request as socket_request

    info = sid_info.pop(socket_request.sid, None)

    if not info:
        return

    room = info["room"]
    username = info["username"]

    upload_tokens.pop(info["token"], None)

    leave_room(room)

    if room in rooms and username in rooms[room]:
        rooms[room].remove(username)

    emit(
        "system",
        {"msg": f"{username} left the room.", "users": rooms.get(room, [])},
        to=room
    )


@app.errorhandler(413)
def file_too_large(error):
    return jsonify({"error": "File exceeds 10 MB."}), 413


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))

    socketio.run(
        app,
        host="0.0.0.0",
        port=port,
        use_reloader=False,
        allow_unsafe_werkzeug=True
    )
