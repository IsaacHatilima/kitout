import { defineStep } from '../../../types.js';

const FILE = 'pint.json';

/**
 * Replaces the kit's pint.json ({"preset": "laravel"}) with the project's Pint config
 * (stubs/laravel-php/pint-config/pint.json). Among other rules it keeps `new User()` and
 * puts empty bodies on their own lines, which PHP Insights requires.
 */
export default defineStep({
  id: 'pint-config',
  title: 'Configuring Pint',

  skip: async (ctx) =>
    ctx.exists(FILE) && (await ctx.read(FILE)) === (await ctx.readStub('pint-config', FILE)) && 'already done',

  run: async (ctx) => {
    await ctx.copyStubsSafely('pint-config', { replace: [FILE] });
  },
});
