/** Profile fields that count toward Profile_Completion (FR-1.6). */
export const PROFILE_FIELDS = ["display_name", "headline", "location", "desired_position"] as const;
export const PROFILE_FIELD_COUNT = PROFILE_FIELDS.length;

export type ProfileRow = Partial<Record<(typeof PROFILE_FIELDS)[number], string | null>>;

export function filledProfileFields(profile: ProfileRow | null): number {
  if (!profile) return 0;
  return PROFILE_FIELDS.filter((field) => (profile[field] ?? "").trim().length > 0).length;
}
