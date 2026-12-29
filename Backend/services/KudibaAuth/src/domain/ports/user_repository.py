import uuid
from abc import ABC, abstractmethod
from typing import List, Optional
from datetime import datetime
from src.domain.entities.user import User


class IUserRepository(ABC):
    @abstractmethod
    async def find_by_id(self, user_id: uuid.UUID) -> Optional[User]:
        pass

    @abstractmethod
    async def find_by_email(self, email: str) -> Optional[User]:
        pass

    @abstractmethod
    async def save(self, user: User) -> None:
        pass

    @abstractmethod
    async def update_login_state(self, user: User) -> None:
        pass

    @abstractmethod
    async def update_password_hash(self, user_id: uuid.UUID, password_hash: str) -> bool:
        pass

    @abstractmethod
    async def update_mfa_state(
        self,
        user_id: uuid.UUID,
        mfa_enabled: bool,
        mfa_secret_encrypted: Optional[str],
        mfa_recovery_codes_hash: List[str],
        mfa_verified_at: Optional[datetime],
    ) -> bool:
        pass

    @abstractmethod
    async def anonymize_user(
        self,
        user_id: uuid.UUID,
        anonymized_email: str,
        anonymized_name: str,
        actor_user_id: uuid.UUID,
        anonymized_at: datetime,
    ) -> bool:
        pass
