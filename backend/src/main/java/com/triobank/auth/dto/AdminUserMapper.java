package com.triobank.auth.dto;

import com.triobank.auth.User;

public final class AdminUserMapper {

    private AdminUserMapper() {
    }

    public static AdminUserDto toDto(User user) {
        return new AdminUserDto(user.getId(), user.getEmail(), user.getRole(), user.getStatus(),
                user.getStatusReason(), user.getFailedLoginAttempts(), user.getLockedUntil(),
                user.getLastLoginAt(), user.getCreatedAt());
    }

}
