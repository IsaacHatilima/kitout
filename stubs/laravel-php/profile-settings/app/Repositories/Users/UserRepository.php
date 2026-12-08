<?php

declare(strict_types=1);

namespace App\Repositories\Users;

use App\Data\Users\CreateUserData;
use App\Data\Users\UpdateUserData;
use App\Models\User;

final readonly class UserRepository
{
    public function __construct(
        private CreateUser $createUser,
        private UpdateUser $updateUser,
        private UserEmailTaken $userEmailTaken,
    ) {
    }

    public function create(CreateUserData $data): User
    {
        return $this->createUser->handle($data);
    }

    public function update(User $user, UpdateUserData $data, bool $resetEmailVerification = false): User
    {
        return $this->updateUser->handle($user, $data, $resetEmailVerification);
    }

    public function emailTaken(string $email, ?int $userId = null): bool
    {
        return $this->userEmailTaken->handle($email, $userId);
    }
}
