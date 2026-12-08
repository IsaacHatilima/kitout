<?php

declare(strict_types=1);

namespace App\Repositories\Users;

use App\Models\User;

final readonly class UserEmailTaken
{
    public function handle(string $email, ?int $userId = null): bool
    {
        $query = User::query()->where('email', $email);

        if ($userId !== null) {
            $query->whereKeyNot($userId);
        }

        return $query->exists();
    }
}
