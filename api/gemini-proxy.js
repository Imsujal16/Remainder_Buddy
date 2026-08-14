/**
 * api/gemini-proxy.js — Vercel Serverless Function
 *
 * Proxies requests to Gemini 2.0 Flash via OmniKey unified endpoint.
 *
 * POST /api/gemini-proxy
 * Body: { title, courseName, description, dueDate }
 * Returns: { steps: [{emoji, text}] }
 */

'use strict';

const OMNIKEY_KEY      = 'omnikey-g-b38cd58ca65232bcbb5fe25d91b8d3c2c23ce30796b92906';
const OMNIKEY_ENDPOINT = 'https://omnikey-ai-unified-key-manager.onrender.com/v1beta/models/auto:generateContent';
const ALLOWED_ORIGIN   = 'https://remainder-buddy.vercel.app';

module.exports = async function handler(req, res) {
  // ── CORS ──────────────────────────────────────────────────────────────────
  res.setHeader('Access-Control-Allow-Origin',  ALLOWED_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST')   return res.status(405).json({ error: 'Method not allowed' });


  const { title, courseName, description, dueDate } = req.body || {};
  if (!title) return res.status(400).json({ error: 'title is required', steps: [] });

  // ── Build due-date string ─────────────────────────────────────────────────
  let dueStr = 'soon';
  if (dueDate) {
    try {
      dueStr = new Date(dueDate).toLocaleDateString('en-IN', {
        day: 'numeric', month: 'short', year: 'numeric',
      });
    } catch { /* ignore */ }
  }

  // ── Prompt ───────────────────────────────────────────────────────────────
  const prompt = `You are a smart academic assistant for Indian engineering college students at BMU (BML Munjal University).

Assignment: "${title}"
Course: ${courseName || 'Unknown Course'}
Description: ${description ? description.slice(0, 400) : 'No description provided.'}
Deadline: ${dueStr}

Create 4-6 specific, actionable steps a student should follow to complete this assignment on time.
Each step must be concrete and relevant to THIS specific assignment — not generic advice.
Steps should be in the order a student should tackle them.

Respond ONLY with a valid JSON array. No explanation, no markdown, no code fences.
Each item must have: "emoji" (1 relevant emoji) and "text" (the step, ≤ 12 words).

Example:
[{"emoji":"📖","text":"Read Chapter 4 on linked lists"},{"emoji":"✏️","text":"Sketch the algorithm with pen and paper"}]`;

  // ── Call OmniKey (Gemini-compatible) ────────────────────────────────────
  const apiUrl = `${OMNIKEY_ENDPOINT}?key=${OMNIKEY_KEY}`;

  try {
    const gemRes = await fetch(apiUrl, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        systemInstruction: {
          parts: [{ text: 'You are a smart academic task assistant for Indian engineering students. Always respond with valid JSON only.' }],
        },
        generationConfig: {
          temperature:     0.65,
          maxOutputTokens: 512,
          topP:            0.9,
        },
      }),
    });

    if (!gemRes.ok) {
      const errText = await gemRes.text();
      console.error('[GEMINI-PROXY] Gemini API error:', gemRes.status, errText);
      return res.status(502).json({ error: 'Gemini API error', steps: _fallbackSteps(title) });
    }

    const data = await gemRes.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';

    // Parse JSON — strip any accidental markdown fences
    const jsonMatch = rawText.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      console.warn('[GEMINI-PROXY] Could not extract JSON from response:', rawText);
      return res.status(200).json({ steps: _fallbackSteps(title) });
    }

    const steps = JSON.parse(jsonMatch[0]);
    if (!Array.isArray(steps) || steps.length === 0) {
      return res.status(200).json({ steps: _fallbackSteps(title) });
    }

    // Sanitize each step
    const clean = steps.slice(0, 6).map(s => ({
      emoji: String(s.emoji || '📌').slice(0, 4),
      text:  String(s.text  || '').slice(0, 120),
      done:  false,
    }));

    return res.status(200).json({ steps: clean });

  } catch (err) {
    console.error('[GEMINI-PROXY] Fetch error:', err);
    return res.status(500).json({ error: err.message, steps: _fallbackSteps(title) });
  }
};

/** Generic fallback if Gemini fails — still useful to the student */
function _fallbackSteps(title) {
  return [
    { emoji: '📖', text: `Read the assignment brief for "${title}"`, done: false },
    { emoji: '🗓️', text: 'Break it into daily sub-tasks', done: false },
    { emoji: '✏️', text: 'Draft your solution or outline', done: false },
    { emoji: '💻', text: 'Implement or write the main content', done: false },
    { emoji: '🔍', text: 'Review and proofread your work', done: false },
    { emoji: '📤', text: 'Submit on Google Classroom before deadline', done: false },
  ];
}
