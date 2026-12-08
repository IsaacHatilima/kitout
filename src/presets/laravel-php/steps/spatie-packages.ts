import { defineStep } from '../../../types.js';

/**
 * The Spatie packages the laravel-php skills build on:
 *  - spatie/laravel-data: input Data classes and output Resources (skill: data)
 *  - spatie/laravel-query-builder: list search, filters and sorts (skill: repositories)
 * Configs are not published: the defaults are used unless a project needs custom settings.
 */
const PACKAGES = ['spatie/laravel-data', 'spatie/laravel-query-builder'];

export default defineStep({
  id: 'spatie-packages',
  title: 'Installing Spatie packages',

  skip: async (ctx) => {
    for (const name of PACKAGES) if (!(await ctx.hasComposerPackage(name))) return false;
    return 'already installed';
  },

  run: async (ctx) => {
    const missing = [];
    for (const name of PACKAGES) if (!(await ctx.hasComposerPackage(name))) missing.push(name);
    // One composer require for all of them: a single dependency resolution.
    await ctx.composerRequire(missing);
  },
});
