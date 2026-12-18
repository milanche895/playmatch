const express = require('express');
const cookieParser = require('cookie-parser');
const morgan = require('morgan');
const session = require('express-session');
const passport = require('passport');

const authRoutes = require('./routes/auth');
const fieldRoutes = require('./routes/fields');
const matchRoutesFactory = require('./routes/matches');
const courtRoutes = require('./routes/courts');
const playerRoutes = require('./routes/players');
const notificationRoutes = require('./routes/notifications');
const adminRoutes = require('./routes/admin');
const gamesRoutes = require('./routes/games');
const { refreshCustomGames } = require('./utils/customGames');
const { connectDb, hasMongoUri } = require('./db');
const { processExpiredMatches } = require('./utils/matchStatus');
const { getRequiredSecret } = require('./utils/secrets');
const { createRealtime } = require('./utils/realtime');
const { rejectOperatorInjection } = require('./middleware/sanitize');

function createNoopIo() {
  return {
    to() {
      return { emit() {} };
    },
    emit() {},
  };
}

function attachApi(app, baseIo = createNoopIo()) {
  const io = createRealtime(baseIo);
  app.set('io', io);

  app.use(async (req, res, next) => {
    if (!req.url.startsWith('/api') || req.url.startsWith('/api/health')) return next();
    try {
      await connectDb();
      await refreshCustomGames();
      next();
    } catch (err) {
      console.error('MongoDB connection failed:', err);
      res.status(503).json({
        message: 'Baza nije dostupna',
        reason: err.code === 'NO_MONGO_URI'
          ? 'MONGO_URI is not set'
          : (err.name || 'Mongo connection failed'),
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    app.use(morgan('dev'));
  }
  app.use(cookieParser());

  // Vercel functions reject request bodies above ~4.5 MB, so stay below that.
  app.use('/api', express.json({ limit: '4mb' }));
  app.use('/api', rejectOperatorInjection);
  app.use('/api', session({
    secret: getRequiredSecret('SESSION_SECRET', 'dev_session_secret'),
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 24 * 60 * 60 * 1000,
    },
  }));
  app.use('/api', passport.initialize());
  app.use('/api', passport.session());

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, mongoUri: hasMongoUri() });
  });

  app.get('/api/cron/expired-matches', async (req, res) => {
    const secret = process.env.CRON_SECRET;
    const hasSecret = secret && req.headers.authorization === `Bearer ${secret}`;
    const allowDev = !secret && process.env.NODE_ENV !== 'production';
    // x-vercel-cron is a plain header anyone can send, so only the secret counts.
    // Vercel adds `Authorization: Bearer $CRON_SECRET` to cron calls when the env var is set.
    if (!hasSecret && !allowDev) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    try {
      const result = await processExpiredMatches(io);
      res.json({ ok: true, ...result });
    } catch (err) {
      console.error('Cron expired-matches failed:', err);
      res.status(500).json({ message: 'Cron failed' });
    }
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/fields', fieldRoutes);
  app.use('/api/matches', matchRoutesFactory(io));
  app.use('/api/courts', courtRoutes);
  app.use('/api/players', playerRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/games', gamesRoutes);

  app.use('/api', (err, req, res, next) => {
    if (err && err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ message: 'Slika je prevelika. Maksimalna veličina je 4MB.' });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ message: 'Zahtev je prevelik.' });
    }
    if (err && /Samo slike/.test(err.message || '')) {
      return res.status(400).json({ message: err.message });
    }
    console.error('API error:', err);
    return res.status(err?.status || 500).json({ message: 'Greška na serveru' });
  });

  return app;
}

function createApp(io) {
  return attachApi(express(), io);
}

module.exports = {
  attachApi,
  createApp,
  createNoopIo,
};
