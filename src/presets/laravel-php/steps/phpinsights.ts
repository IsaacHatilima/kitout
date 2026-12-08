import { defineStep } from '../../../types.js';

const PLUGIN = 'dealerdirect/phpcodesniffer-composer-installer';

/**
 * PHP Insights, as a dev dependency. It pulls in a Composer plugin, which
 * `composer require --no-interaction` refuses unless allow-plugins lists it.
 */
export default defineStep({
  id: 'phpinsights',
  title: 'Installing phpinsights',

  skip: async (ctx) => (await ctx.hasComposerPackage('nunomaduro/phpinsights')) && 'already installed',

  run: async (ctx) => {
    const composer = await ctx.composerJson();
    if (composer.config?.['allow-plugins'] !== true && composer.config?.['allow-plugins']?.[PLUGIN] === undefined) {
      await ctx.run('composer', ['config', '--no-interaction', `allow-plugins.${PLUGIN}`, 'true']);
    }
    await ctx.composerRequire('nunomaduro/phpinsights', { dev: true });
  },
});
