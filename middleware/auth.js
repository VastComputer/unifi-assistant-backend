const jwt = require('jsonwebtoken');
const { pool } = require('../db');

const PLANS = {
  free:  { dailyLimit: 20,       label: 'Free' },
  pro:   { dailyLimit: Infinity,  label: 'Pro' },
  msp:   { dailyLimit: Infinity,  label: 'MSP' },
};

async function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const payload = jwt.verify(header.slice(7), process.env.JWT_SECRET);
    req.userId = payload.userId;
    req.userEmail = payload.email;
    req.userPlan = payload.plan || 'free';
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

async function checkLimit(req, res, next) {
  const plan = PLANS[req.userPlan] || PLANS.free;
  if (plan.dailyLimit === Infinity) return next();

  await pool.query(
    `INSERT INTO usage_log (user_id, date, question_count)
     VALUES ($1, CURRENT_DATE, 0)
     ON CONFLICT (user_id, date) DO NOTHING`,
    [req.userId]
  );

  const { rows } = await pool.query(
    `SELECT question_count FROM usage_log WHERE user_id = $1 AND date = CURRENT_DATE`,
    [req.userId]
  );

  const count = rows[0]?.question_count ?? 0;
  if (count >= plan.dailyLimit) {
    return res.status(429).json({
      error: `Daily limit reached (${plan.dailyLimit} questions/day on ${plan.label} plan). Upgrade to Pro for unlimited.`
    });
  }

  next();
}

async function incrementUsage(userId) {
  await pool.query(
    `INSERT INTO usage_log (user_id, date, question_count)
     VALUES ($1, CURRENT_DATE, 1)
     ON CONFLICT (user_id, date) DO UPDATE SET question_count = usage_log.question_count + 1`,
    [userId]
  );
}

module.exports = { requireAuth, checkLimit, incrementUsage };
