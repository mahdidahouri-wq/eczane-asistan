from typing import Dict, List, Optional
from pydantic import BaseModel, Field


class CreateSisterGroupRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)


class JoinSisterGroupRequest(BaseModel):
    invite_code: str = Field(..., min_length=4, max_length=20)


class SisterGroupMember(BaseModel):
    pharmacy_id: str
    pharmacy_name: str
    joined_at: str
    shared_items_count: int = 0
    last_synced_at: Optional[str] = None


class SisterGroupInfo(BaseModel):
    group_id: str
    name: str
    invite_code: str
    created_at: str
    members: List[SisterGroupMember] = Field(default_factory=list)


class SisterGroupStatusResponse(BaseModel):
    in_group: bool
    group: Optional[SisterGroupInfo] = None


class SyncStockResponse(BaseModel):
    shared_count: int
    updated_at: str
    message: str


class SisterStockMemberEntry(BaseModel):
    pharmacy_id: str
    pharmacy_name: str
    stock: float
    updated_at: str
    is_self: bool = False


class SisterStockGroupItem(BaseModel):
    barcode: str
    product_name: str
    total_stock: float
    positive_member_count: int
    members: List[SisterStockMemberEntry] = Field(default_factory=list)


class SisterStockSearchResponse(BaseModel):
    in_group: bool
    items: List[SisterStockGroupItem] = Field(default_factory=list)
    total_unique_products: int = 0
    total_group_units: float = 0.0


class MatchItemInput(BaseModel):
    barcode: str = "-"
    product_name: str = ""


class MatchSisterStockRequest(BaseModel):
    items: List[MatchItemInput] = Field(default_factory=list)


class SiblingMatchEntry(BaseModel):
    pharmacy_id: str
    pharmacy_name: str
    stock: float
    updated_at: str


class MatchSisterStockResponse(BaseModel):
    in_group: bool
    matches: Dict[str, List[SiblingMatchEntry]] = Field(default_factory=dict)


class ExportSisterStockRequest(BaseModel):
    items: List[SisterStockGroupItem] = Field(default_factory=list)
