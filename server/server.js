const express = require('express');
const cors = require('cors');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config();

const { initDB, getPool, getStatus } = require('./db/pool');
const { router: settingsRouter } = require('./routes/settingsRoutes');
const contactRouter = require('./routes/contactRoutes');
const templateRouter = require('./routes/templateRoutes');
const campaignRouter = require('./routes/campaignRoutes');
const trackRouter = require('./routes/trackRoutes');
const automationRouter = require('./routes/automationRoutes');
const { startAutomationScheduler } = require('./services/automationService');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Static frontend & uploads
app.use(express.static(path.join(__dirname, '../public')));
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// Database-backed Secure Authentication
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  const pool = getPool();
  if (!pool) {
    return res.status(503).json({ error: 'Database not connected' });
  }

  try {
    const crypto = require('crypto');
    const [users] = await pool.query('SELECT * FROM users WHERE email = ?', [email.trim().toLowerCase()]);
    
    if (!users.length) {
      return res.status(401).json({ error: 'Invalid email or password. Please try again.' });
    }

    const user = users[0];
    const computedHash = crypto.pbkdf2Sync(password, user.salt, 10000, 64, 'sha512').toString('hex');

    if (computedHash !== user.password_hash) {
      return res.status(401).json({ error: 'Invalid email or password. Please try again.' });
    }

    const token = 'alpever_auth_' + crypto.randomBytes(32).toString('hex');

    res.json({
      success: true,
      user: { id: user.id, email: user.email, name: user.name },
      token
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Global API status / stats endpoint
app.get('/api/stats', async (req, res) => {
  const pool = getPool();
  const dbStatus = getStatus();

  if (!pool || !dbStatus.connected) {
    return res.json({
      dbConnected: false,
      dbError: dbStatus.error,
      totalContacts: 0,
      totalLists: 0,
      totalTemplates: 0,
      totalCampaigns: 0,
      totalSent: 0,
      totalFailed: 0,
      totalOpened: 0,
      successRate: 100
    });
  }

  try {
    const interval = (req.query.interval || '7d').toLowerCase();
    const { startDate, endDate } = req.query;
    let logDateCondition = '';
    let campDateCondition = '';
    const campParams = [];
    const logParams = [];

    if (interval === 'today') {
      logDateCondition = 'AND sent_at >= CURDATE()';
      campDateCondition = 'WHERE created_at >= CURDATE()';
    } else if (interval === '7d') {
      logDateCondition = 'AND sent_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)';
      campDateCondition = 'WHERE created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)';
    } else if (interval === '30d') {
      logDateCondition = 'AND sent_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)';
      campDateCondition = 'WHERE created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)';
    } else if (interval === 'this_month') {
      logDateCondition = 'AND sent_at >= DATE_FORMAT(NOW(), "%Y-%m-01")';
      campDateCondition = 'WHERE created_at >= DATE_FORMAT(NOW(), "%Y-%m-01")';
    } else if (interval === 'custom') {
      if (startDate) {
        logDateCondition += ' AND sent_at >= ?';
        campDateCondition += (campDateCondition ? ' AND' : 'WHERE') + ' created_at >= ?';
        logParams.push(`${startDate} 00:00:00`);
        campParams.push(`${startDate} 00:00:00`);
      }
      if (endDate) {
        logDateCondition += ' AND sent_at <= ?';
        campDateCondition += (campDateCondition ? ' AND' : 'WHERE') + ' created_at <= ?';
        logParams.push(`${endDate} 23:59:59`);
        campParams.push(`${endDate} 23:59:59`);
      }
    }

    const [cStats] = await pool.query('SELECT COUNT(*) as count FROM contacts');
    const [lStats] = await pool.query('SELECT COUNT(*) as count FROM contact_lists');
    const [tStats] = await pool.query('SELECT COUNT(*) as count FROM templates');

    // Interval-filtered campaign aggregate metrics
    const [campStats] = await pool.query(`
      SELECT 
        COUNT(*) as total_campaigns,
        COALESCE(SUM(sent_count), 0) as total_sent,
        COALESCE(SUM(failed_count), 0) as total_failed,
        COALESCE(SUM(opened_count), 0) as total_opened
      FROM campaigns
      ${campDateCondition}
    `, campParams);

    // Accurate logs-level interval metrics using indexed sent_at & opened_at
    const [logStats] = await pool.query(`
      SELECT 
        COUNT(CASE WHEN status = 'sent' THEN 1 END) as interval_sent,
        COUNT(CASE WHEN status = 'failed' THEN 1 END) as interval_failed,
        COUNT(CASE WHEN opened_at IS NOT NULL THEN 1 END) as interval_opened
      FROM campaign_logs
      WHERE 1=1 ${logDateCondition}
    `, logParams);

    const hasDateFilter = Boolean(logDateCondition);
    const sent = hasDateFilter ? (Number(logStats[0]?.interval_sent) || 0) : (Number(campStats[0]?.total_sent) || 0);
    const failed = hasDateFilter ? (Number(logStats[0]?.interval_failed) || 0) : (Number(campStats[0]?.total_failed) || 0);
    const totalOpened = hasDateFilter ? (Number(logStats[0]?.interval_opened) || 0) : (Number(campStats[0]?.total_opened) || 0);
    const totalProcessed = sent + failed;
    const successRate = totalProcessed > 0 ? Math.round((sent / totalProcessed) * 100) : 100;
    const openRate = sent > 0 ? Math.round((totalOpened / sent) * 100) : 0;

    res.json({
      dbConnected: true,
      interval,
      totalContacts: cStats[0].count,
      totalLists: lStats[0].count,
      totalTemplates: tStats[0].count,
      totalCampaigns: campStats[0].total_campaigns,
      totalSent: sent,
      totalFailed: failed,
      totalOpened,
      openRate,
      successRate
    });
  } catch (err) {
    res.status(500).json({ error: err.message, dbConnected: true });
  }
});

// Mount Routes
app.use('/api/settings', settingsRouter);
app.use('/api/contacts', contactRouter);
app.use('/api/templates', templateRouter);
app.use('/api/campaigns', campaignRouter);
app.use('/api/track', trackRouter);
app.use('/api/automations', automationRouter);

// Fallback to index.html for SPA client-side routes
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Ensure MySQL Server is active
async function ensureMySqlServer() {
  const net = require('net');
  const port = parseInt(process.env.DB_PORT || '3306', 10);

  const isPortOpen = () => new Promise(resolve => {
    const socket = new net.Socket();
    socket.setTimeout(800);
    socket.on('connect', () => { socket.destroy(); resolve(true); });
    socket.on('timeout', () => { socket.destroy(); resolve(false); });
    socket.on('error', () => { socket.destroy(); resolve(false); });
    socket.connect(port, '127.0.0.1');
  });

  const open = await isPortOpen();
  if (!open && port === 3307) {
    const { spawn } = require('child_process');
    const dataDir = path.join(__dirname, '../mysql_data');
    const mysqldBin = 'C:\\Program Files\\MySQL\\MySQL Server 8.0\\bin\\mysqld.exe';
    const fs = require('fs');

    if (fs.existsSync(mysqldBin) && fs.existsSync(dataDir)) {
      console.log('🔄 Spawning dedicated MySQL 8.0 daemon on port 3307...');
      const logPath = path.join(dataDir, 'mysql_3307.log');
      const logFd = fs.openSync(logPath, 'a');
      const proc = spawn(mysqldBin, [
        '--datadir=' + dataDir,
        '--port=3307',
        '--mysqlx=0',
        '--log-error=' + logPath
      ], {
        detached: true,
        stdio: ['ignore', logFd, logFd],
        windowsHide: true
      });
      proc.unref();

      // Poll until port is open (up to 6 seconds)
      for (let i = 0; i < 15; i++) {
        await new Promise(r => setTimeout(r, 400));
        if (await isPortOpen()) {
          break;
        }
      }
    }
  }
}

// Start Server
app.listen(PORT, async () => {
  console.log(`\n🚀 ===============================================`);
  console.log(`🚀 Mass Personalized Mailer Server is running!`);
  console.log(`🚀 Open browser at: http://localhost:3000`);
  console.log(`🚀 ===============================================\n`);

  await ensureMySqlServer();

  // Attempt initial DB connection
  console.log('🔄 Connecting to MySQL database...');
  const res = await initDB();
  if (res.success) {
    console.log('✅ MySQL Database is connected and ready to use!');
    startAutomationScheduler();
  } else {
    console.warn('⚠️  MySQL is not connected yet:', res.error);
    console.log('👉 You can configure MySQL credentials anytime from the web app Settings page.');
  }
});
