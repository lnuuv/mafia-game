/**
 * Which narrator recordings exist, derived from the `narrator` messages.
 *
 * Shared by the app (src/lib/narration-plan.ts) and by
 * scripts/generate-narration.mjs, which records them, so both always agree on
 * clip ids and texts. Plain JavaScript so Node can run the script directly.
 *
 * A line without a placeholder is one clip, named after its message key
 * (`night_start`, `step_wake.mafia`). A line with a player name is split around
 * the name (`deaths#pre` = "Last night we lost", `vote_eliminated#post` =
 * "is eliminated."); the name itself is recorded separately for each player.
 */

/**
 * Flattens nested messages into `[key, text]` pairs (`step_wake.mafia`).
 * @param {Record<string, unknown>} tree
 * @param {string} [prefix]
 * @returns {[string, string][]}
 */
export function flattenMessages(tree, prefix = '') {
  /** @type {[string, string][]} */
  const out = [];
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.push([key, v]);
    else if (v && typeof v === 'object') out.push(...flattenMessages(/** @type {Record<string, unknown>} */ (v), key));
  }
  return out;
}

/**
 * Trims a fragment next to the name and drops punctuation that only belongs
 * beside it ("، قدّم دفاعك." → "قدّم دفاعك."). Returns '' when nothing speakable is left.
 * @param {string} s
 */
function cleanPart(s) {
  const t = s.trim().replace(/^[\s,،.:;!?؛؟]+/u, '').trim();
  return /[\p{L}\p{N}]/u.test(t) ? t : '';
}

/**
 * Splits a line with exactly one placeholder into the speakable parts before
 * and after it. Returns null for lines without a placeholder.
 * @param {string} text
 * @returns {{ pre: string, post: string } | null}
 */
export function splitNameLine(text) {
  const matches = [...text.matchAll(/\{\s*\w+\s*\}/g)];
  if (matches.length === 0) return null;
  if (matches.length > 1) throw new Error(`narrator line has more than one placeholder: ${text}`);
  const m = matches[0];
  const at = m.index ?? 0;
  return { pre: cleanPart(text.slice(0, at)), post: cleanPart(text.slice(at + m[0].length)) };
}

/**
 * Every recording the narrator needs for one language: clip id → text.
 * @param {Record<string, unknown>} narratorMessages the `narrator` object of messages/<lang>.json
 * @returns {Record<string, string>}
 */
export function narrationClipTexts(narratorMessages) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const [key, text] of flattenMessages(narratorMessages)) {
    const parts = splitNameLine(text);
    if (!parts) {
      out[key] = text;
      continue;
    }
    if (parts.pre) out[`${key}#pre`] = parts.pre;
    if (parts.post) out[`${key}#post`] = parts.post;
  }
  return out;
}
