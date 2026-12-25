const socialProviderAvailability = {
  tiktok: false,
  youtube: false,
} as const;

type SocialProvider = keyof typeof socialProviderAvailability;

export const SOCIAL_PROVIDER_COMING_SOON = "Esta rede estará disponível em breve.";

export function isSocialProviderAvailable(provider: SocialProvider): boolean {
  return Boolean(socialProviderAvailability[provider]);
}

export function hasAvailableSocialProviders(): boolean {
  return Object.values(socialProviderAvailability).some(Boolean);
}
