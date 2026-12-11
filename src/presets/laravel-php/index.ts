import { definePreset } from '../../types.js';
import appServiceProvider from './steps/app-service-provider.js';
import factorySetup from './steps/factory-setup.js';
import fortifyActions from './steps/fortify-actions.js';
import husky from './steps/husky.js';
import phpinsights from './steps/phpinsights.js';
import phpinsightsConfig from './steps/phpinsights-config.js';
import pintConfig from './steps/pint-config.js';
import profileSettings from './steps/profile-settings.js';
import skills from './steps/skills.js';
import spatiePackages from './steps/spatie-packages.js';

export default definePreset({
  name: 'laravel-php',
  description: 'Backend setup for a new Laravel app',

  check: (ctx) =>
    ctx.exists('artisan') && ctx.exists('composer.json')
      ? true
      : 'no artisan / composer.json found — run this from the root of a Laravel project',

  // Steps run top to bottom. Add new ones here as they are written.
  steps: [
    spatiePackages,
    fortifyActions,
    profileSettings,
    appServiceProvider,
    pintConfig,
    phpinsights,
    phpinsightsConfig,
    skills,
    factorySetup,
    husky,
  ],
});
