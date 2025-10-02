import express from 'express';
import cors from 'cors';
import http from 'http';
import { Server } from 'socket.io';

// Environment
const PORT = process.env.PORT || 4000;
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '*')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const app = express();

// Basic middleware
app.use(express.json());
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
  })
);

// Health check
app.get('/health', (_req, res) => {
  res.json({ ok: true, uptime: process.uptime() });
});

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
  },
});

// Utility: room names
const matchRoom = (matchId) => `match_${matchId}`;
const userRoom = (userId) => `user_${userId}`;

io.on('connection', (socket) => {
  console.log(`[socket] connected: ${socket.id}`);

  // Join rooms
  socket.on('joinMatchRoom', ({ matchId }) => {
    if (!matchId) return;
    const room = matchRoom(matchId);
    socket.join(room);
    console.log(`[socket] ${socket.id} joined room ${room}`);
  });

  socket.on('leaveMatchRoom', ({ matchId }) => {
    if (!matchId) return;
    const room = matchRoom(matchId);
    socket.leave(room);
    console.log(`[socket] ${socket.id} left room ${room}`);
  });

  socket.on('joinUserRoom', ({ userId }) => {
    if (!userId) return;
    const room = userRoom(userId);
    socket.join(room);
    console.log(`[socket] ${socket.id} joined room ${room}`);
  });

  // Core real-time events (broadcast within a match room)
  const relayToMatch = (event) => {
    socket.on(event, (payload) => {
      try {
        const { matchId } = payload || {};
        if (!matchId) return;
        const room = matchRoom(matchId);
        socket.to(room).emit(event, payload);
        // Also echo back to sender to keep UI in sync if needed
        socket.emit(event, { ...payload, __echo: true });
        console.log(`[relay] ${event} -> room=${room}`);
      } catch (err) {
        console.error(`[relay:error] ${event}`, err);
      }
    });
  };

  [
    'tossUpdate',
    'score:update',
    'matchUpdate',
    'opening:show',
    'opening:hide',
    'teamVsTeam:show',
    'teamVsTeam:hide',
    'default:toggle',
    'matchSummary:update',
  ].forEach(relayToMatch);

  // Universal scorecard: send to user room only
  socket.on('sendToUserScorecard', (payload) => {
    try {
      const { userId } = payload || {};
      if (!userId) return;
      const room = userRoom(userId);
      io.to(room).emit('userMatchUpdate', payload);
      console.log(`[relay] userMatchUpdate -> room=${room}`);
    } catch (err) {
      console.error('[relay:error] sendToUserScorecard', err);
    }
  });

  socket.on('disconnect', (reason) => {
    console.log(`[socket] disconnected: ${socket.id} reason=${reason}`);
  });
});

server.listen(PORT, () => {
  console.log(`Realtime server listening on :${PORT}`);
  console.log('Allowed origins:', ALLOWED_ORIGINS.join(', '));
});
