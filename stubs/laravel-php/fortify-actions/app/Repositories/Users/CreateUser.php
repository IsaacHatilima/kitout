<?php

declare(strict_types=1);

namespace App\Repositories\Users;

use App\Data\Users\CreateUserData;
use App\Models\User;

final readonly class CreateUser
{
    public function handle(CreateUserData $data): User
    {
        $user = new User();
        $user->name = $data->name;
        $user->email = $data->email;
        $user->password = $data->password; // hashed by the model's `hashed` cast
        $user->save();

        return $user;
    }
}
