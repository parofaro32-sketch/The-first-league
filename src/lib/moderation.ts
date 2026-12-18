/**
 * Basic username moderation.
 * Blocks explicit, hateful, racist, and abusive names/slurs.
 * This is intentionally conservative: better to block an abusive name than allow it.
 */

const BLOCKED_TERMS = [
  // Racial / ethnic slurs (n-word handled separately below)
  "nigger",
  "nigga",
  "nigg",
  "niga",
  "coon",
  "kike",
  "chink",
  "spic",
  "wetback",
  "beaner",
  "gook",
  "paki",
  "raghead",
  "towelhead",
  "sandnigger",
  "zipperhead",
  // Hate / extremist
  "nazi",
  "hitler",
  "kkk",
  "whitepower",
  "heilhitler",
  "aryan",
  // Homophobic / transphobic slurs
  "faggot",
  "fagot",
  "dyke",
  "tranny",
  // Ableist / abusive
  "retard",
  "retarded",
  // Sexual / explicit
  "fuck",
  "fucker",
  "fucking",
  "motherfucker",
  "shit",
  "bullshit",
  "bitch",
  "asshole",
  "dick",
  "dickhead",
  "cock",
  "cocksucker",
  "pussy",
  "cunt",
  "whore",
  "slut",
  "porn",
  "porno",
  "penis",
  "vagina",
  "boob",
  "rape",
  "rapist",
  "molest",
  "pedophile",
  "pedo",
  "jizz",
  "blowjob",
  "handjob",
  "dildo",
  // General abusive
  "bastard",
  "wanker",
  "twat",
  "prick",
  "bollocks",
];

const LEET_MAP: Record<string, string> = {
  "0": "o",
  "1": "i",
  "2": "a",
  "3": "e",
  "4": "a",
  "5": "s",
  "6": "g",
  "7": "t",
  "8": "b",
  "9": "g",
  "@": "a",
  "$": "s",
  "!": "i",
  "+": "t",
};

function normalize(input: string): string {
  const lower = input.toLowerCase().trim();
  let out = "";
  for (const ch of lower) {
    out += LEET_MAP[ch] ?? ch;
  }
  // Keep only letters and numbers for matching.
  out = out.replace(/[^a-z0-9]/g, "");
  return out;
}

function collapseRepeats(input: string): string {
  // Collapse 3+ repeated chars to 2 (helps catch "niiigggger" etc.)
  return input.replace(/(.)\1{2,}/g, "$1$1");
}

// Short tokens that are too likely to cause false positives when used as substrings.
const SEGMENT_ONLY = new Set([
  "fag",
  "cum",
  "tit",
  "anal",
  "kkk",
  "niga",
  "nigg",
  "coon",
  "spic",
  "dyke",
  "pedo",
]);

function hasSegment(rawLower: string, term: string): boolean {
  // Split on non-alphanum boundaries.
  const parts = rawLower.split(/[^a-z0-9]+/).filter(Boolean);
  const normalizedTerm = normalize(term);
  return parts.some((p) => {
    const np = collapseRepeats(normalize(p));
    return np === normalizedTerm;
  });
}

function containsNWord(raw: string, normalized: string, collapsed: string): boolean {
  // Exact or segment "nig"
  if (normalized === "nig" || collapsed === "nig") return true;

  // "nig" as a separated segment in raw (e.g. big_nig_energy, nig-123, the-nig)
  if (/(^|[^a-z0-9])n[i1!l]+g([^a-z0-9]|$)/i.test(raw)) return true;

  // Common n-word forms (nigg/nigga/nigger/niggas/niggers/nigz etc.)
  if (/n+[i1!l|]+g{2,}[ae3rsz]*/i.test(raw)) return true;
  if (/n+[i1!l|]+g+[ae34@]+[sz]*/i.test(raw)) return true;
  if (/n+[i1!l|]+g+e+r+[sz]*/i.test(raw)) return true;
  if (/n+[i1!l|]+g+[a4@]+r+/i.test(raw)) return true;

  // Also catch leetspeak compacted versions
  if (/n[i1!l]g{2,}/i.test(normalized)) return true;
  if (/n[i1!l]g[ae34]+/i.test(normalized)) return true;
  if (/n[i1!l]ger/i.test(normalized)) return true;

  return false;
}

export function getUsernameModerationError(username: string): string | null {
  const raw = username.toLowerCase().trim();
  const normalized = normalize(raw);
  const collapsed = collapseRepeats(normalized);

  if (!normalized) return null;

  // Hard block n-word variants.
  if (containsNWord(raw, normalized, collapsed)) {
    return "This username is not allowed. Please choose a different name.";
  }

  for (const term of BLOCKED_TERMS) {
    const t = normalize(term);
    if (!t) continue;

    if (SEGMENT_ONLY.has(t)) {
      // Match only when the name is exactly the term, starts/ends with it, or contains as a segment.
      // Avoid blocking "night/knight/benign" style false positives.
      if (collapsed === t || normalized === t) {
        return "This username is not allowed. Please choose a different name.";
      }
      if (hasSegment(raw, term)) {
        return "This username is not allowed. Please choose a different name.";
      }
      // Starts/ends with the slur token (e.g. "fagboy", "boob69") - block for clear cases.
      if (t.length >= 3 && (collapsed.startsWith(t) || collapsed.endsWith(t))) {
        // But avoid false positives where the token is benignly embedded (e.g. "analysis" contains "anal" at start)
        // "anal" is in segment-only; "analysis" starts with "anal" - that would false positive.
        // So only block startsWith/endsWith for very explicit tokens.
        const explicitStartsEnds = new Set(["fag", "pedo", "cum", "kkk", "niga", "nigg", "coon", "spic"]);
        if (explicitStartsEnds.has(t)) {
          return "This username is not allowed. Please choose a different name.";
        }
      }
      continue;
    }

    if (collapsed.includes(t) || normalized.includes(t)) {
      return "This username is not allowed. Please choose a different name.";
    }
  }

  return null;
}
