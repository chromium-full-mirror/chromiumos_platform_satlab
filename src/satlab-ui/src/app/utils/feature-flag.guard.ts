import {inject} from '@angular/core';
import {CanMatchFn} from '@angular/router';
import {FeatureFlagKey} from '../../environments/feature-flags';
import {FeatureFlagsService} from '../services/feature-flags.service';

/**
 * Functional route guard that only matches a route when `flag` is enabled.
 */
export function featureFlagGuard(flag: FeatureFlagKey): CanMatchFn {
  return () => inject(FeatureFlagsService).isEnabled(flag);
}
