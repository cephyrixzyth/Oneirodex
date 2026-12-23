"""Role helpers for Oneirodex RBAC v1.

Roles (ordered by privilege):
  admin > librarian > user > child

Legacy installs only had admin/user; librarian and child are additive.
"""

from __future__ import annotations

from oneirodex.utils.role_catalog import (
    ROLE_RANK,
    VALID_ROLES,
    can_request_games,
    is_librarian,
    normalize_role,
    role_at_least,
)


def is_admin(user) -> bool:
    return bool(
        getattr(user, 'is_authenticated', False)
        and normalize_role(user.role) == 'admin'
    )


__all__ = [
    'ROLE_RANK',
    'VALID_ROLES',
    'can_request_games',
    'is_admin',
    'is_librarian',
    'normalize_role',
    'role_at_least',
]
