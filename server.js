// وارد کردن ماژول‌های مورد نیاز
require('dotenv').config(); // خواندن متغیرهای محیطی از فایل .env
const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);

// خواندن دامنه مجاز از متغیر محیطی (در توسعه محلی، همه دامنه‌ها مجازند)
const allowedOrigin = process.env.ALLOWED_ORIGIN || '*';

const io = new Server(server, {
  cors: {
    origin: allowedOrigin, // فقط دامنه واقعی سایت اجازه اتصال داره، نه هر سایتی
  },
});

app.use(express.static(path.join(__dirname, 'public')));

const https = require('https');

// --- گرفتن تنظیمات TURN از سرویس رایگان Metered.ca ---
// چرا این‌طوری؟ چون API Key حساس فقط همین‌جا (روی سرور خودمان) استفاده می‌شود،
// هیچ‌وقت به کد کلاینت (که هرکسی می‌تواند با F12 ببیند) فرستاده نمی‌شود.
// خود Metered.ca در پاسخ، credential های TURN را که استفاده کوتاه‌مدت و امن هستند برمی‌گرداند.
function fetchTurnCredentials() {
  return new Promise((resolve, reject) => {
    const appName = process.env.METERED_APP_NAME; // اسم اپ که در پنل Metered ساختی
    const apiKey = process.env.METERED_API_KEY;   // API Key که از پنل Metered گرفتی

    if (!appName || !apiKey) {
      return resolve(null); // اگر تنظیم نشده بود، فقط STUN استفاده می‌شود
    }

    const url = `https://${appName}.metered.live/api/v1/turn/credentials?apiKey=${apiKey}`;

    https.get(url, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          resolve(JSON.parse(data)); // این آرایه شامل TURN + STUN آماده است
        } catch (err) {
          console.error('خطا در پردازش پاسخ Metered:', err);
          resolve(null);
        }
      });
    }).on('error', (err) => {
      console.error('خطا در اتصال به Metered:', err);
      resolve(null);
    });
  });
}

// --- Endpoint: تحویل امن تنظیمات ICE (STUN/TURN) به کلاینت ---
// چرا این کار رو با یک API انجام می‌دیم نه هاردکد در client.js؟
// چون اگر مستقیم در کد عمومی بنویسیم، credential برای همیشه لو می‌رود.
app.get('/ice-config', async (req, res) => {
  const fallback = [{ urls: 'stun:stun.l.google.com:19302' }];

  const meteredServers = await fetchTurnCredentials();

  // اگر Metered جواب داد از همون استفاده کن، وگرنه فقط STUN رایگان گوگل کافی است
  const iceServers = meteredServers && meteredServers.length ? meteredServers : fallback;

  res.json({ iceServers });
});

let connectedUsers = {};

io.on('connection', (socket) => {
  console.log(`✅ کاربر جدید وصل شد: ${socket.id}`);
  connectedUsers[socket.id] = socket.id;

  socket.broadcast.emit('user-connected', socket.id);
  socket.emit('online-users', Object.keys(connectedUsers).filter(id => id !== socket.id));

  socket.on('offer', (data) => {
    io.to(data.to).emit('offer', { from: socket.id, offer: data.offer });
  });

  socket.on('answer', (data) => {
    io.to(data.to).emit('answer', { from: socket.id, answer: data.answer });
  });

  socket.on('ice-candidate', (data) => {
    io.to(data.to).emit('ice-candidate', { from: socket.id, candidate: data.candidate });
  });

  socket.on('disconnect', () => {
    console.log(`❌ کاربر قطع شد: ${socket.id}`);
    delete connectedUsers[socket.id];
    socket.broadcast.emit('user-disconnected', socket.id);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🚀 سرور در حال اجرا روی پورت ${PORT}`);
});
