import type { Context } from '../../../context.js';
import { defineStep } from '../../../types.js';

const FILE = 'app/Providers/AppServiceProvider.php';

/** Each piece is one method, called from boot(). Missing pieces are added; present ones are left alone. */
interface Piece {
  method: string;
  imports: string[];
  body: string;
}

const PIECES: Piece[] = [
  {
    method: 'configureModels',
    imports: ['Illuminate\\Database\\Eloquent\\Model'],
    body: `
    /**
     * Outside production, lazy loading, reading an unselected attribute and
     * filling a non-fillable attribute all throw, so they get fixed at the source.
     */
    protected function configureModels(): void
    {
        if (! app()->isProduction()) {
            Model::shouldBeStrict();
        }
    }
`,
  },
  {
    method: 'configureQueryBudget',
    imports: [
      'Illuminate\\Database\\Connection',
      'Illuminate\\Database\\Events\\QueryExecuted',
      'Illuminate\\Support\\Facades\\DB',
      'Illuminate\\Support\\Facades\\Log',
    ],
    body: `
    /**
     * Log a warning once a request's (or queued job's) total SQL time passes 300 ms.
     */
    protected function configureQueryBudget(): void
    {
        DB::whenQueryingForLongerThan(
            300,
            static function (Connection $db, QueryExecuted $query): void {
                Log::warning('SQL time exceeded the request budget', [
                    'route' => request()->route()?->getName(),
                    'total_ms' => round($db->totalQueryDuration(), 1),
                    'last_query_ms' => $query->time,
                ]);
            },
        );
    }
`,
  },
  {
    method: 'configureUrls',
    imports: ['Illuminate\\Support\\Facades\\URL'],
    body: `
    /**
     * Generated URLs (emails, redirects, signed links) use https in production,
     * even behind a proxy that talks plain http to the app.
     */
    protected function configureUrls(): void
    {
        URL::forceHttps(app()->isProduction());
    }
`,
  },
  {
    method: 'configureHttp',
    imports: ['Illuminate\\Support\\Facades\\Http'],
    body: `
    /**
     * In tests, an HTTP call without a matching Http::fake() fails instead of going out.
     */
    protected function configureHttp(): void
    {
        Http::preventStrayRequests(app()->runningUnitTests());
    }
`,
  },
  {
    method: 'configureVite',
    imports: ['Illuminate\\Support\\Facades\\Vite'],
    body: `
    /**
     * After the first page loads, the browser prefetches the other pages' assets.
     */
    protected function configureVite(): void
    {
        Vite::useAggressivePrefetching();
    }
`,
  },
];

const missingPieces = async (ctx: Context) => {
  const missing: Piece[] = [];
  for (const piece of PIECES) {
    if (!(await ctx.fileContains(FILE, `function ${piece.method}()`))) missing.push(piece);
  }
  return missing;
};

/**
 * Editors type $this->app as the Application contract, which has no isProduction(), and
 * flag it as an unknown method. app() is typed as the concrete class (the kit uses it too).
 */
const CONTRACT_CALLS = /\$this->app->(isProduction|runningUnitTests)\(\)/g;

/**
 * Edits the existing provider in place, so the starter kit's own setup
 * (configureDefaults: CarbonImmutable, prohibitDestructiveCommands, Password::defaults) stays.
 */
export default defineStep({
  id: 'app-service-provider',
  title: 'Configuring AppServiceProvider',

  skip: async (ctx) => {
    if (!ctx.exists(FILE)) return `no ${FILE}`;
    const outdated = await ctx.fileContains(FILE, new RegExp(CONTRACT_CALLS.source));
    return (await missingPieces(ctx)).length === 0 && !outdated && 'already done';
  },

  run: async (ctx) => {
    // Projects that got an earlier version of this step used $this->app->…; switch them to app().
    await ctx.replaceInFile(FILE, CONTRACT_CALLS, 'app()->$1()', { optional: true });

    const missing = await missingPieces(ctx);
    if (missing.length === 0) return;

    await ctx.addPhpImports(FILE, missing.flatMap((piece) => piece.imports));

    // Call the new methods at the end of boot(), replacing a bare `//` placeholder if that is all it has.
    const contents = await ctx.read(FILE);
    const boot = contents.match(/(public function boot\(\): void\s*\{\n)([\s\S]*?)(\n    \})/);
    if (!boot) throw new Error(`Could not find boot(): void in ${FILE}`);
    const body = boot[2].trim() === '//' ? '' : boot[2] + '\n';
    const calls = missing.map((piece) => `        $this->${piece.method}();`).join('\n');
    await ctx.write(FILE, contents.replace(boot[0], () => `${boot[1]}${body}${calls}${boot[3]}`));

    // Add the methods just before the class's closing brace.
    const methods = missing.map((piece) => piece.body).join('');
    await ctx.replaceInFile(FILE, /\n}\s*$/, `\n${methods}}\n`);
  },
});
