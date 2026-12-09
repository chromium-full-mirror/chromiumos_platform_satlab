import {Environment} from './feature-flags';

export const environment: Environment = {
  production: true,
  defaultApiPort: '',
  defaultHostName: '',
  disableConfigGuard: false,
  disableHealthCheckGuard: false,
  features: {
    dashboard: false,
  },
};
