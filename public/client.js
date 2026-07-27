// اتصال به سرور Socket.IO (همان سروری که صفحه از آن سرو شده)
const socket = io();

// عناصر HTML
const myIdSpan = document.getElementById('my-id');
const onlineUsersDiv = document.getElementById('online-users');
const localVideo = document.getElementById('localVideo');
const remoteVideo = document.getElementById('remoteVideo');
const hangupBtn = document.getElementById('hangupBtn');

// متغیرهای وضعیت تماس
let localStream = null;
let peerConnection = null;
let currentCallPartner = null;

// تنظیمات ICE Server دیگر هاردکد نیست؛ از سرور خودمان می‌گیریم (شامل STUN + TURN امن)
let iceServers = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }], // مقدار پیش‌فرض تا زمان دریافت پاسخ سرور
};

async function loadIceServers() {
  try {
    const res = await fetch('/ice-config');
    const data = await res.json();
    iceServers = { iceServers: data.iceServers };
    console.log('تنظیمات ICE دریافت شد:', iceServers);
  } catch (err) {
    console.error('خطا در دریافت تنظیمات ICE، استفاده از تنظیمات پیش‌فرض:', err);
  }
}

// --- گرفتن دسترسی به دوربین و میکروفون ---
async function startLocalMedia() {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true,
    });
    localVideo.srcObject = localStream;
  } catch (err) {
    alert('دسترسی به دوربین/میکروفون داده نشد: ' + err.message);
  }
}

// اجرای اولیه: هم رسانه محلی و هم تنظیمات ICE را همزمان آماده می‌کنیم
Promise.all([startLocalMedia(), loadIceServers()]);

// --- دریافت شناسه خودمان و لیست کاربران آنلاین ---
socket.on('connect', () => {
  myIdSpan.textContent = socket.id;
});

socket.on('online-users', (users) => {
  renderUserList(users);
});

socket.on('user-connected', (userId) => {
  addUserToList(userId);
});

socket.on('user-disconnected', (userId) => {
  const el = document.getElementById(`user-${userId}`);
  if (el) el.remove();
  if (userId === currentCallPartner) {
    endCall();
  }
});

function renderUserList(users) {
  onlineUsersDiv.innerHTML = '';
  users.forEach(addUserToList);
}

function addUserToList(userId) {
  const div = document.createElement('div');
  div.className = 'user-item';
  div.id = `user-${userId}`;
  div.innerHTML = `
    <span>${userId}</span>
    <button class="call-btn">تماس</button>
  `;
  div.querySelector('.call-btn').onclick = () => callUser(userId);
  onlineUsersDiv.appendChild(div);
}

// --- ساخت PeerConnection ---
function createPeerConnection(targetId) {
  const pc = new RTCPeerConnection(iceServers);

  localStream.getTracks().forEach((track) => {
    pc.addTrack(track, localStream);
  });

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      socket.emit('ice-candidate', { to: targetId, candidate: event.candidate });
    }
  };

  pc.ontrack = (event) => {
    remoteVideo.srcObject = event.streams[0];
  };

  pc.onconnectionstatechange = () => {
    console.log('وضعیت اتصال:', pc.connectionState);
    if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
      endCall();
    }
  };

  return pc;
}

// --- شروع تماس (سمت تماس‌گیرنده) ---
async function callUser(targetId) {
  currentCallPartner = targetId;
  peerConnection = createPeerConnection(targetId);

  const offer = await peerConnection.createOffer();
  await peerConnection.setLocalDescription(offer);
  socket.emit('offer', { to: targetId, offer });

  hangupBtn.disabled = false;
}

// --- دریافت offer (سمت گیرنده تماس) ---
socket.on('offer', async (data) => {
  currentCallPartner = data.from;
  peerConnection = createPeerConnection(data.from);

  await peerConnection.setRemoteDescription(new RTCSessionDescription(data.offer));
  const answer = await peerConnection.createAnswer();
  await peerConnection.setLocalDescription(answer);
  socket.emit('answer', { to: data.from, answer });

  hangupBtn.disabled = false;
});

socket.on('answer', async (data) => {
  await peerConnection.setRemoteDescription(new RTCSessionDescription(data.answer));
});

socket.on('ice-candidate', async (data) => {
  if (peerConnection) {
    try {
      await peerConnection.addIceCandidate(new RTCIceCandidate(data.candidate));
    } catch (err) {
      console.error('خطا در افزودن ICE candidate:', err);
    }
  }
});

function endCall() {
  if (peerConnection) {
    peerConnection.close();
    peerConnection = null;
  }
  remoteVideo.srcObject = null;
  currentCallPartner = null;
  hangupBtn.disabled = true;
}

hangupBtn.onclick = endCall;
