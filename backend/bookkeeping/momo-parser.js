/**
 * Arcange AI Assistant — MoMo SMS Parser
 *
 * Parses MTN Rwanda M-Money SMS notifications (English, Kinyarwanda, French),
 * including forwarded batches of several messages pasted at once.
 *
 * Adapted from Baza AI (https://github.com/nshh123/Baza-AI) — MIT License with
 * attribution requirement, Copyright (c) 2026 Sam Musoni (nshh123).
 * See NOTICE.md. Logic ported to CommonJS and extended for the desktop ledger.
 */

function parseRwfNumber(raw) {
  if (!raw) return 0;
  const cleaned = String(raw).replace(/[,\s]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

/**
 * True when a text block looks like a genuine MTN MoMo SMS rather than ordinary
 * chat that happens to mention MoMo.
 */
function looksLikeMoMoSmsBlock(block) {
  const hasSmsStructure =
    /\b(?:TxId|Financial Transaction Id|Transaction Id|Nimero y'igikorwa)\s*[:#]?\s*\d+/i.test(block) ||
    /\*(?:162|165)\*/.test(block) ||
    /\b(?:new balance|asigaye|nuevo solde|nouveau solde)\s*[:is]*\s*[\d,]+\s*RWF/i.test(block) ||
    /\b(?:You have received|Your payment of|transferred to|Wakiriye|Wishyuye|Wohereje)\s+[\d,]+\s*RWF/i.test(block);
  return hasSmsStructure && /\bRWF\b/i.test(block);
}

/** Parse one MoMo SMS block. Returns null when the block is not a MoMo SMS. */
function parseSingleMoMoBlock(rawBlock) {
  const text = String(rawBlock || '').trim();
  if (!text || !looksLikeMoMoSmsBlock(text)) return null;

  const txIdMatch =
    text.match(/(?:Financial Transaction Id|Transaction Id|TxId|Nimero y'igikorwa)\s*[:#]?\s*(\d{5,20})/i) ||
    text.match(/\*162\*TxId[:\s]*(\d{5,20})/i);
  const txId = txIdMatch ? txIdMatch[1] : undefined;

  const feeMatch = text.match(/(?:Fee was|Fee|Ikiguzi|Frais)\s*[:is]*\s*([\d,]+(?:\.\d+)?)\s*RWF/i);
  const feeRwf = parseRwfNumber(feeMatch && feeMatch[1]);

  const balanceMatch = text.match(/(?:Your new balance|New balance|Asigaye|Nouveau solde)\s*[:is]*\s*([\d,]+(?:\.\d+)?)\s*RWF/i);
  const balanceAfterRwf = balanceMatch ? parseRwfNumber(balanceMatch[1]) : undefined;

  // Incoming: EN / RW / FR
  const incomingMatch =
    text.match(/(?:You have received|received)\s+([\d,]+(?:\.\d+)?)\s*RWF\s+from\s+([^\n.(]+?)(?:\s*\(([^)]+)\))?(?:\s+on\b|\.|,|$)/i) ||
    text.match(/Wakiriye\s+([\d,]+(?:\.\d+)?)\s*RWF\s+(?:avuye kuri|kuri)\s+([^\n.(]+?)(?:\s*\(([^)]+)\))?(?:\.|,|\s+ku\b|$)/i) ||
    text.match(/Vous avez re[cç]u\s+([\d,]+(?:\.\d+)?)\s*RWF\s+de\s+([^\n.(]+?)(?:\s*\(([^)]+)\))?(?:\.|,|$)/i);

  if (incomingMatch) {
    const amountRwf = parseRwfNumber(incomingMatch[1]);
    if (amountRwf <= 0) return null;
    return {
      rawText: text,
      txId,
      direction: 'in',
      amountRwf,
      feeRwf,
      counterpartyName: incomingMatch[2] ? incomingMatch[2].trim() : undefined,
      counterpartyPhone: incomingMatch[3] ? incomingMatch[3].trim() : undefined,
      balanceAfterRwf,
      suggestedType: 'sale',
    };
  }

  // Outgoing: payment, transfer, withdrawal — EN / RW / FR
  const outgoingMatch =
    text.match(/Your payment of\s+([\d,]+(?:\.\d+)?)\s*RWF\s+to\s+([^\n.]+?)\s+(?:has been completed|was completed|at\b)/i) ||
    text.match(/([\d,]+(?:\.\d+)?)\s*RWF\s+transferred to\s+([^\n.(]+?)(?:\s*\(([^)]+)\))?(?:\s+from\b|\s+at\b|\.)/i) ||
    text.match(/You have withdrawn\s+([\d,]+(?:\.\d+)?)\s*RWF(?:\s+from\s+([^\n.]+?))?(?:\s+at\b|\.)/i) ||
    text.match(/(?:Wishyuye|Wohereje)\s+([\d,]+(?:\.\d+)?)\s*RWF\s+kuri\s+([^\n.(]+?)(?:\s*\(([^)]+)\))?(?:\.|,|\s+ku\b|$)/i) ||
    text.match(/(?:Paiement de|Vous avez envoy[eé])\s+([\d,]+(?:\.\d+)?)\s*RWF\s+[aà]\s+([^\n.(]+?)(?:\s*\(([^)]+)\))?(?:\.|,|$)/i);

  if (outgoingMatch) {
    const amountRwf = parseRwfNumber(outgoingMatch[1]);
    if (amountRwf <= 0) return null;
    return {
      rawText: text,
      txId,
      direction: 'out',
      amountRwf,
      feeRwf,
      counterpartyName: outgoingMatch[2] ? outgoingMatch[2].trim() : undefined,
      counterpartyPhone: outgoingMatch[3] ? outgoingMatch[3].trim() : undefined,
      balanceAfterRwf,
      suggestedType: 'expense',
    };
  }

  return null;
}

/**
 * Extract one or more forwarded MoMo SMS notifications from a message.
 * Returns [] when the text is ordinary chat rather than raw SMSes.
 */
function parseMoMoSmsMessages(messageText) {
  if (!messageText || String(messageText).trim().length < 20) return [];

  const normalized = String(messageText)
    .replace(/\r\n/g, '\n')
    .replace(/(?=\*(?:162|165)\*)/g, '\n\n')
    .replace(/(?<=\s)(?=\bYou have received\s+[\d,]+\s*RWF)/gi, '\n\n')
    .replace(/(?<=\s)(?=\bTxId\s*:\s*\d+\s*\.\s*Your payment)/gi, '\n\n')
    .replace(/(?<=\s)(?=\bWakiriye\s+[\d,]+\s*RWF)/gi, '\n\n')
    .replace(/(?<=\s)(?=\bWishyuye\s+[\d,]+\s*RWF)/gi, '\n\n');

  const blocks = normalized.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);

  const parsed = [];
  for (const block of blocks) {
    const item = parseSingleMoMoBlock(block);
    if (item) parsed.push(item);
  }

  if (parsed.length === 0) {
    const single = parseSingleMoMoBlock(messageText);
    if (single) parsed.push(single);
  }

  return parsed;
}

module.exports = { parseMoMoSmsMessages, parseSingleMoMoBlock, looksLikeMoMoSmsBlock, parseRwfNumber };
