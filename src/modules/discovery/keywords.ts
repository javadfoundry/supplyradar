// Rule-based Persian keyword expansion (DISCOVERY-ENGINE §3.1). Pure; a person approves the result.
import { normalizeName } from "@/platform/text";

const TEMPLATES: Record<string, string[]> = {
  wholesaler: ["{p} عمده", "عمده فروشی {p}", "فروش عمده {p}", "پخش {p}"],
  manufacturer: ["تولیدی {p}", "کارخانه {p}", "تولید کننده {p}"],
  distributor: ["پخش {p}", "نمایندگی {p}"],
  importer: ["واردکننده {p}", "واردات {p}"],
  retailer_wholesale: ["فروشگاه {p} عمده"],
};

export interface Term {
  term: string;
  termNorm: string;
  weight: number;
}

export function expandKeywords(input: {
  products: { name: string; synonyms: string[] }[];
  supplierTypes: string[];
  cities: string[];
}): Term[] {
  const terms = new Map<string, Term>();
  const add = (term: string, weight: number) => {
    const termNorm = normalizeName(term);
    if (termNorm && !terms.has(termNorm)) terms.set(termNorm, { term, termNorm, weight });
  };
  for (const product of input.products) {
    const names = [product.name, ...product.synonyms].map((n) => n.trim()).filter(Boolean);
    for (const [variant, name] of names.entries()) {
      for (const type of input.supplierTypes) {
        for (const [rank, template] of (TEMPLATES[type] ?? []).entries()) {
          const phrase = template.replace("{p}", name);
          const weight = 100 - rank * 5 - (variant ? 10 : 0);
          add(phrase, weight - 1);
          // With a city the query is narrower, so it ranks first.
          for (const city of input.cities) add(`${phrase} ${city}`, weight);
        }
      }
    }
  }
  return [...terms.values()].sort((a, b) => b.weight - a.weight);
}
