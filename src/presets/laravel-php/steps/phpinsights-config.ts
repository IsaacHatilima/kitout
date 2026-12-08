import { defineStep } from '../../../types.js';

const CONFIG = 'config/insights.php';

const PHPSTAN = 'phpstan.neon';

// Starter-kit code that misses the 100 baseline. Each fix is applied only while the kit's text is unchanged.
const BASE_CONTROLLER = 'app/Http/Controllers/Controller.php';
const SECURITY_CONTROLLER = 'app/Http/Controllers/Settings/SecurityController.php';

/**
 * The kit builds the passkeys list inside a ternary, where Insights' two chaining checks
 * want different indentation, so no indentation passes. Building it before $props, in an
 * if, puts the chain on its own statement where Pint and both checks agree.
 * The query stays in the controller.
 */
const KIT_PASSKEYS = `        $props = [
            'canManageTwoFactor' => Features::canManageTwoFactorAuthentication(),
            'canManagePasskeys' => Features::canManagePasskeys(),
            'passkeys' => Features::canManagePasskeys()
                ? $request->user()
                    ->passkeys()
                    ->select(['id', 'name', 'credential', 'created_at', 'last_used_at'])
                    ->latest()
                    ->get()
                    ->map(fn ($passkey) => [
                        'id' => $passkey->id,
                        'name' => $passkey->name,
                        'authenticator' => $passkey->authenticator,
                        'created_at_diff' => $passkey->created_at->diffForHumans(),
                        'last_used_at_diff' => $passkey->last_used_at?->diffForHumans(),
                    ])
                    ->values()
                    ->all()
                : [],
`;

const NEW_PASSKEYS = `        $passkeys = [];

        if (Features::canManagePasskeys()) {
            $passkeys = $request->user()
                ->passkeys()
                ->select(['id', 'name', 'credential', 'created_at', 'last_used_at'])
                ->latest()
                ->get()
                ->map(fn ($passkey) => [
                    'id' => $passkey->id,
                    'name' => $passkey->name,
                    'authenticator' => $passkey->authenticator,
                    'created_at_diff' => $passkey->created_at->diffForHumans(),
                    'last_used_at_diff' => $passkey->last_used_at?->diffForHumans(),
                ])
                ->values()
                ->all();
        }

        $props = [
            'canManageTwoFactor' => Features::canManageTwoFactorAuthentication(),
            'canManagePasskeys' => Features::canManagePasskeys(),
            'passkeys' => $passkeys,
`;

const KIT_EMPTY_CONTROLLER = 'abstract class Controller\n{\n    //\n}';
// PHP_CodeSniffer sniffs load through PHPCS's own autoloader, not Composer's, so PHPStan
// can't find the ones config/insights.php names (the kit's phpstan.neon analyses config/).
const PHPCS_AUTOLOAD = 'vendor/squizlabs/php_codesniffer/autoload.php';

/**
 * Publishes config/insights.php, then replaces it with the project baseline
 * (stubs/laravel-php/phpinsights-config/config/insights.php, which requires 100 in every
 * category). Lets PHPStan load the PHP_CodeSniffer classes the config refers to, and fixes
 * the starter-kit code that misses the baseline (an empty `//` in Controller, the passkeys
 * chain in SecurityController). The Pint rules Insights needs come from the pint-config step.
 */
export default defineStep({
  id: 'phpinsights-config',
  title: 'Configuring phpinsights',

  skip: async (ctx) => {
    const configDone = ctx.exists(CONFIG) && (await ctx.read(CONFIG)) === (await ctx.readStub('phpinsights-config', CONFIG));
    const phpstanDone = !ctx.exists(PHPSTAN) || (await ctx.fileContains(PHPSTAN, PHPCS_AUTOLOAD));
    const kitDone =
      !(await ctx.fileContains(BASE_CONTROLLER, KIT_EMPTY_CONTROLLER)) &&
      !(await ctx.fileContains(SECURITY_CONTROLLER, KIT_PASSKEYS));
    return configDone && phpstanDone && kitDone && 'already done';
  },

  run: async (ctx) => {
    if (!ctx.dryRun && !(await ctx.hasComposerPackage('nunomaduro/phpinsights'))) {
      throw new Error('nunomaduro/phpinsights is not installed; run the phpinsights step first.');
    }
    if (!ctx.exists(CONFIG)) {
      await ctx.artisan(
        'vendor:publish',
        '--provider=NunoMaduro\\PhpInsights\\Application\\Adapters\\Laravel\\InsightsServiceProvider',
      );
    }
    await ctx.copyStubs('phpinsights-config');
    if (ctx.exists(BASE_CONTROLLER)) {
      await ctx.replaceInFile(BASE_CONTROLLER, KIT_EMPTY_CONTROLLER, 'abstract class Controller\n{\n}', { optional: true });
    }
    if (ctx.exists(SECURITY_CONTROLLER)) {
      await ctx.replaceInFile(SECURITY_CONTROLLER, KIT_PASSKEYS, NEW_PASSKEYS, { optional: true });
    }

    if (ctx.exists(PHPSTAN) && !(await ctx.fileContains(PHPSTAN, PHPCS_AUTOLOAD))) {
      if (await ctx.fileContains(PHPSTAN, /^    bootstrapFiles:\n/m)) {
        await ctx.replaceInFile(PHPSTAN, /^    bootstrapFiles:\n/m, `    bootstrapFiles:\n        - ${PHPCS_AUTOLOAD}\n`);
      } else {
        await ctx.replaceInFile(PHPSTAN, /^parameters:\n/m, `parameters:\n    bootstrapFiles:\n        - ${PHPCS_AUTOLOAD}\n\n`);
      }
    }
  },
});
