<?php

declare(strict_types=1);

namespace App\Repositories\Users;

use App\Data\Users\CreateUserData;
use App\Models\User;

final readonly class UserRepository
{
    public function __construct(
        private CreateUser $createUser,
        private UserEmailTaken $userEmailTaken,
    ) {
    }

    public function create(CreateUserData $data): User
    {
        return $this->createUser->handle($data);
    }

    public function emailTaken(string $email, ?int $userId = null): bool
    {
        return $this->userEmailTaken->handle($email, $userId);
    }
}
