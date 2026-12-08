<?php

declare(strict_types=1);

namespace App\Repositories\Users;

use App\Data\Users\UpdateUserData;
use App\Models\User;
use Spatie\LaravelData\Optional;

final readonly class UpdateUser
{
    public function handle(User $user, UpdateUserData $data, bool $resetEmailVerification = false): User
    {
        if (! $data->name instanceof Optional) {
            $user->name = $data->name;
        }

        if (! $data->email instanceof Optional) {
            $user->email = $data->email;
        }

        if ($resetEmailVerification) {
            $user->email_verified_at = null;
        }

        if ($user->isDirty()) {
            $user->save();
        }

        return $user;
    }
}
