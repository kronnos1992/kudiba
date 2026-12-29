import uuid
from datetime import datetime, timezone
from typing import List, Optional

from sqlalchemy import delete, desc, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.domain.ports import IWebsiteContentRepository, IWebsiteLeadRepository
from src.infrastructure.persistence.models import WebsiteContentModel, WebsiteLeadModel


def _serialize_lead(row: WebsiteLeadModel) -> dict:
    return {
        "id": str(row.id),
        "kind": row.kind,
        "name": row.name,
        "company": row.company,
        "nif": row.nif,
        "phone": row.phone,
        "email": row.email,
        "province": row.province,
        "interest": row.interest,
        "status": row.status,
        "notes": row.notes,
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }


class SqlAlchemyWebsiteContentRepository(IWebsiteContentRepository):
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]):
        self._session_factory = session_factory

    async def get_content(self, slug: str = "default") -> Optional[dict]:
        async with self._session_factory() as session:
            row = await session.get(WebsiteContentModel, slug)
            if row is None:
                return None
            return {
                "slug": row.slug,
                "content": row.content or {},
                "updated_by": row.updated_by,
                "updated_at": row.updated_at.isoformat() if row.updated_at else None,
            }

    async def save_content(
        self, content: dict, updated_by: Optional[str] = None, slug: str = "default"
    ) -> dict:
        now = datetime.now(timezone.utc)
        async with self._session_factory() as session:
            row = await session.get(WebsiteContentModel, slug)
            if row is None:
                row = WebsiteContentModel(
                    slug=slug,
                    content=content,
                    updated_by=updated_by,
                    updated_at=now,
                )
                session.add(row)
            else:
                row.content = content
                row.updated_by = updated_by
                row.updated_at = now
            await session.commit()
            await session.refresh(row)
            return {
                "slug": row.slug,
                "content": row.content or {},
                "updated_by": row.updated_by,
                "updated_at": row.updated_at.isoformat() if row.updated_at else None,
            }

    async def delete_content(self, slug: str = "default") -> None:
        async with self._session_factory() as session:
            await session.execute(
                delete(WebsiteContentModel).where(WebsiteContentModel.slug == slug)
            )
            await session.commit()


class SqlAlchemyWebsiteLeadRepository(IWebsiteLeadRepository):
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]):
        self._session_factory = session_factory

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
        now = datetime.now(timezone.utc)
        row = WebsiteLeadModel(
            id=uuid.uuid4(),
            kind=kind,
            name=name,
            company=company,
            nif=nif,
            phone=phone,
            email=email,
            province=province,
            interest=interest,
            status="NEW",
            created_at=now,
            updated_at=now,
        )
        async with self._session_factory() as session:
            session.add(row)
            await session.commit()
            await session.refresh(row)
            return _serialize_lead(row)

    async def list_leads(
        self,
        *,
        kind: Optional[str] = None,
        status: Optional[str] = None,
        limit: int = 100,
        offset: int = 0,
    ) -> List[dict]:
        stmt = select(WebsiteLeadModel).order_by(desc(WebsiteLeadModel.created_at))
        if kind:
            stmt = stmt.where(WebsiteLeadModel.kind == kind.upper())
        if status:
            stmt = stmt.where(WebsiteLeadModel.status == status.upper())
        stmt = stmt.limit(min(max(limit, 1), 500)).offset(max(offset, 0))
        async with self._session_factory() as session:
            result = await session.execute(stmt)
            return [_serialize_lead(row) for row in result.scalars().all()]

    async def update_lead(
        self,
        lead_id: uuid.UUID,
        *,
        status: Optional[str] = None,
        notes: Optional[str] = None,
    ) -> Optional[dict]:
        async with self._session_factory() as session:
            row = await session.get(WebsiteLeadModel, lead_id)
            if row is None:
                return None
            if status is not None:
                row.status = status.upper()
            if notes is not None:
                row.notes = notes
            row.updated_at = datetime.now(timezone.utc)
            await session.commit()
            await session.refresh(row)
            return _serialize_lead(row)

    async def delete_lead(self, lead_id: uuid.UUID) -> bool:
        async with self._session_factory() as session:
            row = await session.get(WebsiteLeadModel, lead_id)
            if row is None:
                return False
            await session.delete(row)
            await session.commit()
            return True
