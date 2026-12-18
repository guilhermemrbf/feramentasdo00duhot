export function gmrRuleIds() {
  const ids = [process.env.GMR_MUSE_RULE_ID, ...(process.env.GMR_RULE_IDS ?? "").split(",")];
  return [
    ...new Set(
      ids
        .map((id) => id?.trim().toLowerCase() ?? "")
        .filter((id) => /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)),
    ),
  ];
}
