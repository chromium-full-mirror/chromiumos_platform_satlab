/**
 * Build-time feature flag keys for Satlab UI.
 */
export type FeatureFlagKey = 'dashboard';

/**
 * Strongly-typed map of all build-time feature flags.
 */
export type FeatureFlags = Readonly<Record<FeatureFlagKey, boolean>>;

/**
 * Environment configuration shared by development and production builds.
 */
export interface Environment {
  readonly production: boolean;
  readonly defaultApiPort: string;
  readonly defaultHostName: string;
  readonly disableConfigGuard: boolean;
  readonly disableHealthCheckGuard: boolean;
  readonly features: FeatureFlags;
}
