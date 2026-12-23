// Entity resolution scoring (DISCOVERY-ENGINE §6.3). Pure and transparent: every point has a reason.

/** Contact kinds that identify a business. */
const PHONE = ["mobile", "phone", "whatsapp"];
const HANDLE = ["instagram", "telegram", "bale", "eitaa", "rubika"];

export interface Identity {
  nameMatch: string;
  cityCode: string | null;
  contacts: { kind: string; norm: string }[];
}

export const ATTACH = 85;
export const REVIEW = 55;

const trigrams = (value: string) => {
  const grams = new Set<string>();
  for (const word of value.split(" ").filter(Boolean)) {
    const padded = `  ${word} `;
    for (let i = 0; i + 3 <= padded.length; i++) grams.add(padded.slice(i, i + 3));
  }
  return grams;
};

/** 0..1, like pg_trgm's similarity(). */
export function similarity(a: string, b: string): number {
  const [x, y] = [trigrams(a), trigrams(b)];
  if (x.size === 0 || y.size === 0) return 0;
  let shared = 0;
  for (const g of x) if (y.has(g)) shared++;
  return shared / (x.size + y.size - shared);
}

export function scoreMatch(a: Identity, b: Identity): { score: number; reasons: string[] } {
  const shared = (kinds: string[]) => {
    const other = new Set(b.contacts.filter((c) => kinds.includes(c.kind)).map((c) => c.norm));
    return new Set(
      a.contacts.filter((c) => kinds.includes(c.kind) && other.has(c.norm)).map((c) => c.norm),
    ).size;
  };
  const reasons: string[] = [];
  let score = 0;
  const phones = shared(PHONE);
  if (phones) {
    score += Math.min(80, phones * 55);
    reasons.push("phone");
  }
  for (const [kinds, points, reason] of [
    [["website"], 60, "domain"],
    [HANDLE, 50, "handle"],
    [["email"], 50, "email"],
  ] as const) {
    if (shared([...kinds])) {
      score += points;
      reasons.push(reason);
    }
  }
  const name = similarity(a.nameMatch, b.nameMatch);
  if (name >= 0.3) {
    score += Math.round(name * 35);
    reasons.push("name");
  }
  if (a.cityCode && b.cityCode) {
    if (a.cityCode === b.cityCode) {
      score += 10;
      reasons.push("city");
    } else {
      score -= 15;
      reasons.push("other_city");
    }
  }
  // The same number under very different names may be a market's shared switchboard.
  if (phones && name < 0.2) {
    score = Math.min(score, ATTACH - 1);
    reasons.push("shared_phone_different_name");
  }
  // A near-identical name in the same city is worth a person's look even without a shared contact.
  if (name >= 0.9 && a.cityCode === b.cityCode) score = Math.max(score, REVIEW);
  return { score: Math.max(0, Math.min(100, score)), reasons };
}
