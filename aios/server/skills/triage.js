import { createHash } from 'node:crypto';
import { db } from '../db.js';

// Deterministic rules run BEFORE any model sees an email. Most mail never
// needs a model at all, which is where the real token saving comes from.
const RULES = [
  { cat: 'spam',       urgency: 0, re: /\b(viagra|crypto giveaway|you have won|lottery|wire transfer urgently|bitcoin doubl)/i },
  { cat: 'phishing',   urgency: 3, re: /\b(verify your (account|password)|suspended account|click here to (confirm|restore)|unusual sign-?in)\b/i },
  { cat: 'newsletter', urgency: 0, re: /\b(unsubscribe|newsletter|weekly digest|view in browser)\b/i },
  { cat: 'promotion',  urgency: 0, re: /\b(\d{1,2}% off|sale ends|limited offer|discount code|black friday)\b/i },
  { cat: 'university', urgency: 2, re: /\b(assignment|lecture|exam|midterm|final|course|blackboard|registrar|جامعة|محاضرة|اختبار|واجب)\b/i },
  { cat: 'finance',    urgency: 2, re: /\b(invoice|receipt|payment|statement|subscription renew|فاتورة|دفعة)\b/i },
  { cat: 'meeting',    urgency: 2, re: /\b(meeting|invitation|calendar invite|reschedul|اجتماع|موعد)\b/i },
  { cat: 'business',   urgency: 2, re: /\b(proposal|contract|client|quote|purchase order|عقد|عرض سعر|عميل)\b/i },
];
const URGENT = /\b(urgent|asap|today|deadline|by (tomorrow|tonight)|final notice|عاجل|اليوم|الموعد النهائي)\b/i;
const QUESTION = /\?|\b(could you|can you|please (send|confirm|review)|awaiting your|هل|يرجى)\b/i;
const DEADLINE = /\b(\d{4}-\d{2}-\d{2})\b|\b(\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)\b/i;

/** Classify one message with rules only. Returns the fields, never writes. */
export function classify(mail) {
  const text = `${mail.subject} ${mail.body}`;
  let cat = 'other', urgency = 1;
  for (const r of RULES) if (r.re.test(text)) { cat = r.cat; urgency = r.urgency; break; }
  if (URGENT.test(text) && cat !== 'spam' && cat !== 'newsletter' && cat !== 'promotion') urgency = Math.min(3, urgency + 1);
  const needs_reply = cat !== 'spam' && cat !== 'newsletter' && cat !== 'promotion' && QUESTION.test(text) ? 1 : 0;
  const m = DEADLINE.exec(text);
  return {
    category: cat,
    urgency,
    needs_reply,
    deadline: m ? m[0] : null,
    // high-confidence spam only; phishing is flagged for review, never moved
    action: cat === 'spam' ? 'propose_move_to_spam' : cat === 'phishing' ? 'flag_for_review' : 'keep',
  };
}

const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);

/**
 * Incremental triage: only messages whose content hash changed are touched,
 * so nothing is re-summarised and nothing is re-classified for free.
 */
export function triageInbox() {
  const rows = db.prepare('SELECT * FROM inbox ORDER BY received_at DESC LIMIT 500').all();
  const upd = db.prepare(`UPDATE inbox SET category=?, urgency=?, needs_reply=?, deadline=?,
    summary=?, summary_hash=? WHERE id=?`);
  let changed = 0, skipped = 0;
  const proposals = [];
  for (const mail of rows) {
    const h = hash(mail.subject + '\u0000' + mail.body);
    if (mail.summary_hash === h) { skipped += 1; continue; }
    const c = classify(mail);
    const firstLine = mail.body.split('\n').map((s) => s.trim()).find(Boolean) || '';
    upd.run(c.category, c.urgency, c.needs_reply, c.deadline, firstLine.slice(0, 180), h, mail.id);
    changed += 1;
    if (c.action !== 'keep') proposals.push({ id: mail.id, from: mail.sender, subject: mail.subject, action: c.action });
  }
  const counts = db.prepare('SELECT category, COUNT(*) n FROM inbox GROUP BY category').all();
  const urgent = db.prepare(
    'SELECT id, sender, subject, deadline FROM inbox WHERE urgency >= 3 ORDER BY received_at DESC LIMIT 10'
  ).all();
  const awaiting = db.prepare(
    'SELECT id, sender, subject FROM inbox WHERE needs_reply = 1 ORDER BY received_at DESC LIMIT 10'
  ).all();
  return { processed: changed, unchanged_skipped: skipped, counts, urgent, awaiting_reply: awaiting, proposals, tokens_used: 0 };
}
