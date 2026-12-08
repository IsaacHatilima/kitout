import { defineStep } from '../../../types.js';

const CONTROLLER = 'app/Http/Controllers/Settings/ProfileController.php';
const REQUEST = 'app/Http/Requests/Settings/ProfileUpdateRequest.php';
const REPOSITORY = 'app/Repositories/Users/UserRepository.php';

/** The starter kit's update(): fill + isDirty('email') + save in the controller. */
const KIT_UPDATE = `    public function update(ProfileUpdateRequest $request): RedirectResponse
    {
        $request->user()->fill($request->validated());

        if ($request->user()->isDirty('email')) {
            $request->user()->email_verified_at = null;
        }

        $request->user()->save();
`;

const NEW_UPDATE = `    public function update(
        ProfileUpdateRequest $request,
        #[CurrentUser]
        User $user,
        UpdateUserAction $updateUser,
    ): RedirectResponse {
        $updateUser->handle($user, UpdateUserData::fromProfileRequest($request));
`;

/**
 * Profile settings go through the same layers as registration:
 *
 *   ProfileUpdateRequest (validates; the kit's prepareForValidation() lowercasing is removed)
 *     → UpdateUserData::fromProfileRequest (trims, title-cases name, lowercases email)
 *     → UpdateUserAction (lowercased-email uniqueness, resets verification on a new email)
 *     → UserRepository::update → UpdateUser (writes only the fields the form sent)
 *
 * Needs the fortify-actions step (NormalizesInput, UserRepository, UserEmailTaken).
 */
export default defineStep({
  id: 'profile-settings',
  title: 'Updating profile settings',

  skip: async (ctx) => {
    if (!ctx.exists(CONTROLLER)) return `no ${CONTROLLER}`;
    return (await ctx.fileContains(CONTROLLER, 'UpdateUserData::fromProfileRequest')) && 'already done';
  },

  run: async (ctx) => {
    if (!ctx.exists(REPOSITORY) && !ctx.dryRun) {
      throw new Error(`${REPOSITORY} is missing; run the fortify-actions step first.`);
    }
    if (!(await ctx.fileContains(CONTROLLER, KIT_UPDATE))) {
      throw new Error(`${CONTROLLER}: update() is not the starter kit's version, so it was left alone.`);
    }

    // UserRepository gains update(); replace it only while it is still the fortify-actions version.
    const repositoryIsOurs =
      !ctx.exists(REPOSITORY) || (await ctx.read(REPOSITORY)) === (await ctx.readStub('fortify-actions', REPOSITORY));
    await ctx.copyStubsSafely('profile-settings', { replace: [REQUEST, ...(repositoryIsOurs ? [REPOSITORY] : [])] });

    await ctx.addPhpImports(CONTROLLER, [
      'App\\Actions\\Users\\UpdateUserAction',
      'App\\Data\\Users\\UpdateUserData',
      'App\\Models\\User',
      'Illuminate\\Container\\Attributes\\CurrentUser',
    ]);
    await ctx.replaceInFile(CONTROLLER, KIT_UPDATE, NEW_UPDATE);
  },
});
