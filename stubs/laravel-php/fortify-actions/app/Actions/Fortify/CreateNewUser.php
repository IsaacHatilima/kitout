<?php

declare(strict_types=1);

namespace App\Actions\Fortify;

use App\Actions\Users\CreateUserAction;
use App\Data\Users\CreateUserData;
use App\Http\Requests\Auth\RegisterUserRequest;
use App\Models\User;
use Laravel\Fortify\Contracts\CreatesNewUsers;

/**
 * Fortify adapter: Fortify's own controller handles login, the Registered event
 * and the response; this turns its call into request → Data → action.
 */
final readonly class CreateNewUser implements CreatesNewUsers
{
    public function __construct(
        private CreateUserAction $createUser,
    ) {
    }

    /**
     * Fortify passes the registration request's input as `$input`. The same request is
     * resolved here as RegisterUserRequest, which authorizes and validates it, so the
     * array itself is not read. Seeders and tests call CreateUserAction directly.
     *
     * @param  array<string, string>  $input
     *
     * @phpcsSuppress SlevomatCodingStandard.Functions.UnusedParameter
     */
    public function create(array $input): User
    {
        $request = app(RegisterUserRequest::class);

        return $this->createUser->handle(CreateUserData::fromRequest($request));
    }
}
