function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function containsExplicitMention(
  text: string | undefined,
  nickName: string,
): boolean {
  if (!text || !nickName) {
    return false;
  }

  const normalized = nickName.trim();
  if (!normalized) {
    return false;
  }

  const pattern = new RegExp(`(^|[^\\w])@${escapeRegExp(normalized)}(?![\\w])`, "i");
  return pattern.test(text);
}
