import uuid
from abc import ABC, abstractmethod
from datetime import date, datetime
from typing import Dict, List, Optional, Sequence

from src.domain.entities import BridgeRelease, Client, License, TenantRecord


class IClientRepository(ABC):
    @abstractmethod
    async def find_by_id(self, client_id: uuid.UUID) -> Optional[Client]:
        pass

    @abstractmethod
    async def find_by_nif(self, nif: str) -> Optional[Client]:
        pass

    @abstractmethod
    async def list_all(self, search: Optional[str] = None) -> List[Client]:
        pass

    @abstractmethod
    async def save(self, client: Client) -> None:
        pass

    @abstractmethod
    async def update(self, client: Client) -> None:
        pass


class ILicenseRepository(ABC):
    @abstractmethod
    async def find_by_id(self, license_id: uuid.UUID) -> Optional[License]:
        pass

    @abstractmethod
    async def find_current_for_client(self, client_id: uuid.UUID) -> Optional[License]:
        pass

    @abstractmethod
    async def find_current_map(self, client_ids: Sequence[uuid.UUID]) -> Dict[uuid.UUID, License]:
        pass

    @abstractmethod
    async def list_for_client(self, client_id: uuid.UUID) -> List[License]:
        pass

    @abstractmethod
    async def save(self, license: License) -> None:
        pass

    @abstractmethod
    async def update(self, license: License) -> None:
        pass


class ITenantProvisioner(ABC):
    @abstractmethod
    async def slug_exists(self, slug: str) -> bool:
        pass

    @abstractmethod
    async def nif_exists(self, nif: str) -> bool:
        pass

    @abstractmethod
    async def email_exists(self, email: str) -> bool:
        pass

    @abstractmethod
    async def cleanup_orphan_by_nif(self, nif: str) -> None:
        pass

    @abstractmethod
    async def cleanup_orphan_user(self, email: str) -> None:
        pass

    @abstractmethod
    async def provision_client_tenant(
        self,
        *,
        tenant_id: uuid.UUID,
        slug: str,
        company_name: str,
        nif: str,
        alvara_number: Optional[str] = None,
        alvara_issue_date: Optional[date] = None,
        alvara_expiry_date: Optional[date] = None,
        sector_code: str = "GERAL",
        accounting_template_code: str = "PGC_GENERIC",
        license_valid_until: datetime,
        modules: List[str],
        admin_email: Optional[str] = None,
        admin_full_name: Optional[str] = None,
        admin_password_hash: Optional[str] = None,
    ) -> uuid.UUID:
        pass

    @abstractmethod
    async def update_license_mirror(
        self,
        tenant_id: uuid.UUID,
        *,
        license_valid_until: Optional[datetime] = None,
        modules: Optional[List[str]] = None,
        status: Optional[str] = None,
    ) -> None:
        pass

    @abstractmethod
    async def delete_tenant(self, tenant_id: uuid.UUID) -> None:
        pass

    @abstractmethod
    async def is_platform_admin(self, user_id: uuid.UUID) -> bool:
        pass


class ITenantReader(ABC):
    @abstractmethod
    async def list_tenants(self) -> List[TenantRecord]:
        pass


class IBridgeReleaseRepository(ABC):
    @abstractmethod
    async def list_releases(self) -> List[BridgeRelease]:
        pass

    @abstractmethod
    async def get_release(self, platform: str) -> Optional[BridgeRelease]:
        pass

    @abstractmethod
    async def read_release(self, platform: str) -> Optional[bytes]:
        pass


class IChartProvisioner(ABC):
    @abstractmethod
    async def list_templates(self) -> List[dict]:
        pass

    @abstractmethod
    async def provision_chart(
        self,
        tenant_id: uuid.UUID,
        template_code: str,
        *,
        mode: str = "SEED",
        applied_by: Optional[str] = None,
    ) -> int:
        pass

    @abstractmethod
    async def delete_chart(self, tenant_id: uuid.UUID) -> None:
        pass


class IWebsiteContentRepository(ABC):
    @abstractmethod
    async def get_content(self, slug: str = "default") -> Optional[dict]:
        pass

    @abstractmethod
    async def save_content(
        self, content: dict, updated_by: Optional[str] = None, slug: str = "default"
    ) -> dict:
        pass

    @abstractmethod
    async def delete_content(self, slug: str = "default") -> None:
        pass


class IWebsiteLeadRepository(ABC):
    @abstractmethod
    async def create_lead(
        self,
        *,
        kind: str,
        name: Optional[str] = None,
        company: Optional[str] = None,
        nif: Optional[str] = None,
        phone: Optional[str] = None,
        email: Optional[str] = None,
        province: Optional[str] = None,
        interest: Optional[str] = None,
    ) -> dict:
        pass

    @abstractmethod
    async def list_leads(
        self,
        *,
        kind: Optional[str] = None,
        status: Optional[str] = None,
        limit: int = 100,
        offset: int = 0,
    ) -> List[dict]:
        pass

    @abstractmethod
    async def update_lead(
        self,
        lead_id: uuid.UUID,
        *,
        status: Optional[str] = None,
        notes: Optional[str] = None,
    ) -> Optional[dict]:
        pass

    @abstractmethod
    async def delete_lead(self, lead_id: uuid.UUID) -> bool:
        pass

