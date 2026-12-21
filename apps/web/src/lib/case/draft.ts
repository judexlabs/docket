export const MAX_DRAFT_BODY_TEXT_CHARS = 8_000;

export function createDraftExhibitIdGenerator(initial = 0) {
  let seq = initial;

  return () => {
    seq += 1;

    return `draft_${seq}`;
  };
}

export function normalizeDraftBodyText(bodyText: string) {
  const trimmed = bodyText.trim();

  if (trimmed.length === 0) {
    return undefined;
  }

  return trimmed.slice(0, MAX_DRAFT_BODY_TEXT_CHARS);
}
