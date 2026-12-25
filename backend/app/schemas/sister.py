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
    sales_items_count: int = 0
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
    groups: List[SisterGroupInfo] = Field(default_factory=list)


class SyncStockResponse(BaseModel):
    shared_count: int
    sales_count: int = 0
    updated_at: str
    message: str


class SisterStockMemberEntry(BaseModel):
    pharmacy_id: str
    pharmacy_name: str
    stock: float
    monthly_avg_sales: Optional[float] = None
    daily_monthly_avg: Optional[float] = None
    annual_monthly_avg: Optional[float] = None
    annual_total_sold: Optional[float] = None
    annual_months_count: Optional[int] = None
    days_of_cover: Optional[float] = None
    sales_source: str = "none"
    updated_at: str = ""
    is_self: bool = False


class SisterStockGroupItem(BaseModel):
    barcode: str
    product_name: str
    total_stock: float
    group_monthly_sales: Optional[float] = None
    group_days_of_cover: Optional[float] = None
    positive_member_count: int
    members: List[SisterStockMemberEntry] = Field(default_factory=list)


class SisterStockSearchResponse(BaseModel):
    in_group: bool
    group_id: Optional[str] = None
    items: List[SisterStockGroupItem] = Field(default_factory=list)
    total_unique_products: int = 0
    total_group_units: float = 0.0
    total_group_monthly_sales: float = 0.0


class MatchItemInput(BaseModel):
    barcode: str = "-"
    product_name: str = ""


class MatchSisterStockRequest(BaseModel):
    items: List[MatchItemInput] = Field(default_factory=list)
    include_self: bool = False


class SiblingMatchEntry(BaseModel):
    pharmacy_id: str
    pharmacy_name: str
    stock: float
    monthly_avg_sales: Optional[float] = None
    updated_at: str


class MatchSisterStockResponse(BaseModel):
    in_group: bool
    matches: Dict[str, List[SiblingMatchEntry]] = Field(default_factory=dict)


class ExportSisterStockRequest(BaseModel):
    items: List[SisterStockGroupItem] = Field(default_factory=list)


class JointOrderMemberInput(BaseModel):
    pharmacy_name: str
    stock: float = 0.0
    monthly_avg_sales: Optional[float] = None
    need: int = 0
    mf_share: int = 0
    is_self: bool = False


class JointOrderExportItem(BaseModel):
    barcode: str = "-"
    product_name: str
    total_stock: float = 0.0
    group_monthly_sales: Optional[float] = None
    total_need: int = 0
    mf_rule: Optional[str] = None
    total_mf: int = 0
    members: List[JointOrderMemberInput] = Field(default_factory=list)


class ExportJointOrderRequest(BaseModel):
    target_days: int = Field(default=30, ge=1, le=365)
    items: List[JointOrderExportItem] = Field(default_factory=list)
