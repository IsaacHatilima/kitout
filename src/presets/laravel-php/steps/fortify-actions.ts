import { defineStep } from '../../../types.js';

/**
 * Registration goes through the project's layers instead of Validator::make + User::create:
 *
 *   Fortify → CreateNewUser (adapter) → RegisterUserRequest (validates)
 *           → CreateUserData::fromRequest (trims, title-cases name, lowercases email)
 *           → CreateUserAction → UserRepository → CreateUser (property assignment, save)
 *
 * Files: stubs/laravel-php/fortify-actions/ (copied at the same paths, overwriting
 * CreateNewUser.php; everything else is new), plus tests.
 */
export default defineStep({
  id: 'fortify-actions',
  title: 'Updating Fortify actions',

  skip: async (ctx) => {
    if (!ctx.exists('app/Actions/Fortify/CreateNewUser.php')) {
      return 'no app/Actions/Fortify/CreateNewUser.php (Fortify registration not in this project)';
    }
    if (await ctx.fileContains('app/Actions/Fortify/CreateNewUser.php', 'CreateUserData::fromRequest')) {
      return 'already done';
    }
    return false;
  },

  run: async (ctx) => {
    // RegisterUserRequest reuses the starter kit's rule traits.
    for (const trait of ['app/Concerns/ProfileValidationRules.php', 'app/Concerns/PasswordValidationRules.php']) {
      if (!ctx.exists(trait)) throw new Error(`${trait} is missing; RegisterUserRequest uses it.`);
    }
    if (!ctx.dryRun && !(await ctx.hasComposerPackage('spatie/laravel-data'))) {
      throw new Error('spatie/laravel-data is not installed; run the spatie-packages step first.');
    }

    // The kit's CreateNewUser is replaced; any other existing file with different contents stops the step.
    await ctx.copyStubsSafely('fortify-actions', { replace: ['app/Actions/Fortify/CreateNewUser.php'] });
  },
});
