<?php

declare(strict_types=1);

namespace App\Actions\Users;

use App\Data\Users\UpdateUserData;
use App\Models\User;
use App\Repositories\Users\UserRepository;
use Illuminate\Validation\ValidationException;

final readonly class UpdateUserAction
{
    public function __construct(
        private UserRepository $users,
    ) {
    }

    public function handle(User $user, UpdateUserData $data): User
    {
        $emailChanged = is_string($data->email) && $data->email !== $user->email;

        // The request's unique rule saw the email as typed; this checks the lowercased one.
        if ($emailChanged && $this->users->emailTaken($data->email, $user->id)) {
            throw ValidationException::withMessages([
                'email' => __('The email has already been taken.'),
            ]);
        }

        // A new email address has to be verified again.
        return $this->users->update($user, $data, resetEmailVerification: $emailChanged);
    }
}
