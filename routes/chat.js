const express = require('express');
const Anthropic = require('@anthropic-ai/sdk');
const { requireAuth, checkLimit, incrementUsage } = require('../middleware/auth');

const router = express.Router();
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const PLAN_MODELS = {
  free:  'claude-haiku-4-5-20251001',
  pro:   'claude-sonnet-4-6',
  msp:   'claude-sonnet-4-6',
};

// POST /chat  — streams Claude response back as SSE
router.post('/', requireAuth, checkLimit, async (req, res) => {
  const { messages, systemPrompt } = req.body;

  if (!messages?.length) return res.status(400).json({ error: 'messages required' });

  const model = PLAN_MODELS[req.userPlan] || PLAN_MODELS.free;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  try {
    const stream = anthropic.messages.stream({
      model,
      max_tokens: 1024,
      system: systemPrompt || 'You are a UniFi network expert assistant.',
      messages: messages.slice(-12).map(m => ({ role: m.role, content: m.content })),
    });

    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
        res.write(`data: ${JSON.stringify({ content: event.delta.text })}\n\n`);
      }
    }

    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();

    await incrementUsage(req.userId);
  } catch (e) {
    console.error('Claude error:', e.message);
    res.write(`data: ${JSON.stringify({ error: e.message })}\n\n`);
    res.end();
  }
});

module.exports = router;
