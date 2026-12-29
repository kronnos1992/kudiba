import uuid
from types import SimpleNamespace

import pytest
from httpx import ASGITransport, AsyncClient

from src.domain.website_defaults import DEFAULT_WEBSITE_CONTENT, merge_website_content
from src.main import app


class _FakeWebsiteContentRepo:
    def __init__(self):
        self.stored = None

    async def get_content(self, slug: str = "default"):
        return self.stored

    async def save_content(self, content: dict, updated_by=None, slug: str = "default"):
        self.stored = {
            "slug": slug,
            "content": content,
            "updated_by": updated_by,
            "updated_at": "2026-12-03T14:00:00+00:00",
        }
        return self.stored

    async def delete_content(self, slug: str = "default"):
        self.stored = None


class _FakeWebsiteLeadRepo:
    def __init__(self):
        self.items = []

    async def create_lead(self, **kwargs):
        item = {
            "id": str(uuid.uuid4()),
            "status": "NEW",
            "notes": None,
            "created_at": "2026-12-03T14:00:00+00:00",
            "updated_at": "2026-12-03T14:00:00+00:00",
            **kwargs,
        }
        self.items.append(item)
        return item

    async def list_leads(self, *, kind=None, status=None, limit=100, offset=0):
        res = list(self.items)
        if kind:
            res = [i for i in res if i["kind"] == kind.upper()]
        if status:
            res = [i for i in res if i["status"] == status.upper()]
        return res[offset : offset + limit]

    async def update_lead(self, lead_id, *, status=None, notes=None):
        for item in self.items:
            if item["id"] == str(lead_id):
                if status is not None:
                    item["status"] = status.upper()
                if notes is not None:
                    item["notes"] = notes
                return item
        return None

    async def delete_lead(self, lead_id):
        before = len(self.items)
        self.items = [i for i in self.items if i["id"] != str(lead_id)]
        return len(self.items) < before


def test_merge_website_content_preserves_defaults():
    merged = merge_website_content({"brand": {"phone": "+244 999 000 000"}})
    assert merged["brand"]["phone"] == "+244 999 000 000"
    assert merged["brand"]["email"] == DEFAULT_WEBSITE_CONTENT["brand"]["email"]
    assert len(merged["clientsSection"]["items"]) == 15


@pytest.mark.asyncio
async def test_public_website_content_returns_defaults():
    original_state = app.state.app_state
    fake_repo = _FakeWebsiteContentRepo()
    app.state.app_state = SimpleNamespace(
        website_content_repo=fake_repo,
        website_lead_repo=_FakeWebsiteLeadRepo(),
    )
    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            response = await ac.get("/api/v1/public/website/content")
            assert response.status_code == 200
            data = response.json()
            assert data["content"]["brand"]["name"] == "Kudiba"
            assert len(data["content"]["clientsSection"]["items"]) == 15
    finally:
        app.state.app_state = original_state


@pytest.mark.asyncio
async def test_public_website_leads_accepts_demo_and_newsletter():
    original_state = app.state.app_state
    lead_repo = _FakeWebsiteLeadRepo()
    app.state.app_state = SimpleNamespace(
        website_content_repo=_FakeWebsiteContentRepo(),
        website_lead_repo=lead_repo,
    )
    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            res_demo = await ac.post(
                "/api/v1/public/website/leads",
                json={
                    "kind": "DEMO",
                    "name": "Maria Silva",
                    "company": "Farmácia Central",
                    "phone": "+244 923 111 222",
                    "province": "Luanda",
                    "interest": "Kudiba PME Integrado",
                },
            )
            assert res_demo.status_code == 201
            assert res_demo.json()["status"] == "NEW"

            res_news = await ac.post(
                "/api/v1/public/website/leads",
                json={"kind": "NEWSLETTER", "email": "gestao@empresa.ao"},
            )
            assert res_news.status_code == 201

            res_invalid = await ac.post(
                "/api/v1/public/website/leads",
                json={"kind": "NEWSLETTER"},
            )
            assert res_invalid.status_code == 422
            assert len(lead_repo.items) == 2
    finally:
        app.state.app_state = original_state


@pytest.mark.asyncio
async def test_admin_website_endpoints_require_auth():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        res_get = await ac.get("/api/v1/backoffice/website/content")
        assert res_get.status_code == 401
        res_put = await ac.put("/api/v1/backoffice/website/content", json={"content": {}})
        assert res_put.status_code == 401
        res_leads = await ac.get("/api/v1/backoffice/website/leads")
        assert res_leads.status_code == 401
