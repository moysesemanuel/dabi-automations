import { normalizeKeyword } from "@dabi/contracts";

export function isDemoRequest(text: string) {
  return /^(?:quero\s+)?barba197[!.\s]*$/.test(normalizeKeyword(text));
}
