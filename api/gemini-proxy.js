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

// Env var takes priority; fallback ensures AI works without explicit Vercel config
const OMNIKEY_KEY      = process.env.OMNIKEY_API_KEY || 'omnikey-g-b38cd58ca65232bcbb5fe25d91b8d3c2c23ce30796b92906';
const OMNIKEY_ENDPOINT = 'https://omnikey-ai-unified-key-manager.onrender.com/v1beta/models/auto:generateContent';
const ALLOWED_ORIGIN   = 'https://remainder-buddy.vercel.app';


module.exports = async function handler(req, res) {
  // ── CORS ──────────────────────────────────────────────────────────────────
  res.setHeader('Access-Control-Allow-Origin',  ALLOWED_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST')   return res.status(405).json({ error: 'Method not allowed' });

  if (!OMNIKEY_KEY) return res.status(500).json({ error: 'AI service not configured' });

  const { title, courseName, description, dueDate, materials } = req.body || {};
  if (!title) return res.status(400).json({ error: 'title is required' });

  // ── Build due-date string ─────────────────────────────────────────────────
  let dueStr = 'soon';
  if (dueDate) {
    try {
      dueStr = new Date(dueDate).toLocaleDateString('en-IN', {
        day: 'numeric', month: 'short', year: 'numeric',
      });
    } catch { /* ignore */ }
  }

  // ── Build context block ───────────────────────────────────────────────────
  const descBlock = description?.trim()
    ? `Description:\n${description.slice(0, 800)}`
    : 'Description: (not provided — infer from title and course)';

  const materialsBlock = (materials && materials.length > 0)
    ? `\nAttached Materials / Links:\n${materials.slice(0, 5).map(m => `- ${m}`).join('\n')}`
    : '';

  // ── Prompt ───────────────────────────────────────────────────────────────
  const prompt = `You are an expert academic assistant helping Indian engineering students at BMU (BML Munjal University).

Assignment: "${title}"
Course: ${courseName || 'Engineering'}
Deadline: ${dueStr}
${descBlock}${materialsBlock}

Analyze this assignment carefully and respond with a JSON object (NOT an array) with exactly these 3 keys:

1. "summary": 1-2 sentence plain English summary of WHAT is being asked. Be specific to this assignment — no vague filler.
2. "solutionBrief": 2-3 sentence approach the student should take. Mention specific concepts, techniques, or tools relevant to this assignment.
3. "steps": Array of 4-6 actionable steps to complete the assignment. Each step: {"emoji": "1 emoji", "text": "step ≤ 15 words"}.

Rules:
- Be SPECIFIC to this exact assignment — no generic "plan your work" advice.
- Use correct engineering/CS/science terminology relevant to the course.
- Steps must be in order of execution.
- Respond ONLY with valid JSON. No markdown, no code fences, no explanation.

Example format:
{"summary":"Build a binary search tree from scratch and implement insert, delete and search operations in C++.","solutionBrief":"Start by designing the BST Node struct, then implement recursive insert and search methods. For delete, handle all 3 cases: leaf, one child, two children.","steps":[{"emoji":"📐","text":"Draw BST structure and define Node class with left/right pointers"},{"emoji":"⌨️","text":"Implement recursive insert() with BST ordering property"},{"emoji":"🔍","text":"Write search() returning node pointer or null"},{"emoji":"🗑️","text":"Handle all 3 delete cases: leaf, 1-child, 2-children"},{"emoji":"🧪","text":"Test with edge cases: empty tree, duplicate keys"},{"emoji":"📝","text":"Write brief report explaining time complexity O(log n)"}]}`;

  // ── Call OmniKey (Gemini-compatible) ────────────────────────────────────
  const apiUrl = `${OMNIKEY_ENDPOINT}?key=${OMNIKEY_KEY}`;

  try {
    const gemRes = await fetch(apiUrl, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        systemInstruction: {
          parts: [{ text: 'You are an expert academic assistant for Indian engineering students. Always respond with valid JSON only. Never use markdown fences.' }],
        },
        generationConfig: {
          temperature:     0.6,
          maxOutputTokens: 900,
          topP:            0.9,
        },
      }),
    });

    if (!gemRes.ok) {
      const errText = await gemRes.text();
      console.error('[GEMINI-PROXY] Gemini API error:', gemRes.status, errText);
      return res.status(502).json({ error: 'Gemini API error', steps: _fallbackSteps(title) });
    }

    const data    = await gemRes.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';

    // Try to parse as full object first, fallback to just array
    const objMatch = rawText.match(/\{[\s\S]*\}/);
    if (objMatch) {
      try {
        const parsed = JSON.parse(objMatch[0]);
        if (parsed.steps && Array.isArray(parsed.steps)) {
          const clean = parsed.steps.slice(0, 6).map(s => ({
            emoji: String(s.emoji || '📌').slice(0, 4),
            text:  String(s.text  || '').slice(0, 150),
            done:  false,
          }));
          return res.status(200).json({
            summary:       String(parsed.summary       || '').slice(0, 300),
            solutionBrief: String(parsed.solutionBrief || '').slice(0, 400),
            steps:         clean,
          });
        }
      } catch { /* fall through */ }
    }

    // Fallback: old array format
    const arrMatch = rawText.match(/\[[\s\S]*\]/);
    if (arrMatch) {
      try {
        const steps = JSON.parse(arrMatch[0]);
        if (Array.isArray(steps) && steps.length > 0) {
          return res.status(200).json({
            steps: steps.slice(0, 6).map(s => ({
              emoji: String(s.emoji || '📌').slice(0, 4),
              text:  String(s.text  || '').slice(0, 150),
              done:  false,
            })),
          });
        }
      } catch { /* fall through */ }
    }

    console.warn('[GEMINI-PROXY] Could not extract JSON from response:', rawText);
    return res.status(200).json({ steps: _fallbackSteps(title) });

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
