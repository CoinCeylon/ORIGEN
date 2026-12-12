"""HTTP API. Python uses snake_case inside; the wire format is camelCase for the TS backend."""

from datetime import date
from pathlib import Path
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from cop_ai import SERVICE_NAME, __version__
from cop_ai.capacity import MAX_RATIO, MIN_RATIO, UnknownDistrictError, check_capacity
from cop_ai.config import rulebook_dir
from cop_ai.rulebook import Rulebook, load_rulebooks
from cop_ai.score import PriorDeliveryInput, score_delivery


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class HealthResponse(CamelModel):
    status: Literal["ok"] = "ok"


class RulebookInfo(CamelModel):
    id: str
    product: str
    version: int


class CapacityThresholds(CamelModel):
    min_ratio: float
    max_ratio: float


class ModelInfoResponse(CamelModel):
    service: str
    version: str
    rulebooks: list[RulebookInfo]
    capacity_thresholds: CapacityThresholds
    # No model is trained yet; IsolationForest comes in a later PR.
    anomaly_model: None = None


class CheckCapacityRequest(CamelModel):
    # extra="forbid": the service must never receive names, phones, keys or other extra fields.
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")

    product: Annotated[str, Field(min_length=1)]
    district_id: int
    land_size_acres: Annotated[float, Field(gt=0, allow_inf_nan=False)]
    claimed_capacity_kg: Annotated[float, Field(ge=0, allow_inf_nan=False)]


class CheckCapacityResponse(CamelModel):
    ok: bool
    expected_range_kg: tuple[float, float]
    expected_kg: float
    ratio: float
    reasons: list[str]


class PriorDeliveryItem(CamelModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")

    delivery_kg: Annotated[float, Field(gt=0, allow_inf_nan=False)]
    date: date


class ScoreDeliveryRequest(CamelModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")

    producer_code: Annotated[str, Field(min_length=1)]
    district_id: int = Field(ge=0, le=31)
    capacity_kg: Annotated[float, Field(gt=0, allow_inf_nan=False)]
    delivery_kg: Annotated[float, Field(gt=0, allow_inf_nan=False)]
    date: date
    collector_id: Annotated[str, Field(min_length=1)]
    prior_deliveries: list[PriorDeliveryItem]


class AiFlagResponse(CamelModel):
    type: str
    reason: str


class ScoreDeliveryResponse(CamelModel):
    score: float
    flags: list[AiFlagResponse]


def create_app(rulebook_folder: Path | None = None) -> FastAPI:
    """Build the app. The rulebooks are loaded once, at startup."""
    rulebooks: dict[str, Rulebook] = load_rulebooks(rulebook_folder or rulebook_dir())

    app = FastAPI(title="Ceylon Origin Proof AI", version=__version__)

    @app.get("/health", response_model=HealthResponse, response_model_by_alias=True)
    def health() -> HealthResponse:
        return HealthResponse()

    @app.get("/model-info", response_model=ModelInfoResponse, response_model_by_alias=True)
    def model_info() -> ModelInfoResponse:
        return ModelInfoResponse(
            service=SERVICE_NAME,
            version=__version__,
            rulebooks=[
                RulebookInfo(id=b.id, product=b.product, version=b.version)
                for b in sorted(rulebooks.values(), key=lambda b: b.product)
            ],
            capacity_thresholds=CapacityThresholds(
                min_ratio=float(MIN_RATIO), max_ratio=float(MAX_RATIO)
            ),
        )

    @app.post("/check-capacity", response_model=CheckCapacityResponse, response_model_by_alias=True)
    def check_capacity_route(req: CheckCapacityRequest) -> CheckCapacityResponse:
        book = rulebooks.get(req.product)
        if book is None:
            valid = ", ".join(sorted(rulebooks))
            raise HTTPException(
                status_code=422, detail=f"Unknown product '{req.product}' (valid: {valid})."
            )
        try:
            result = check_capacity(
                book, req.district_id, req.land_size_acres, req.claimed_capacity_kg
            )
        except UnknownDistrictError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        return CheckCapacityResponse(
            ok=result.ok,
            expected_range_kg=result.expected_range_kg,
            expected_kg=result.expected_kg,
            ratio=result.ratio,
            reasons=result.reasons,
        )

    @app.post("/score-delivery", response_model=ScoreDeliveryResponse, response_model_by_alias=True)
    def score_delivery_route(req: ScoreDeliveryRequest) -> ScoreDeliveryResponse:
        book = rulebooks.get("cinnamon")
        if book is None:
            raise HTTPException(status_code=500, detail="Default rulebook 'cinnamon' not loaded.")
        try:
            result = score_delivery(
                book,
                district_id=req.district_id,
                capacity_kg=req.capacity_kg,
                delivery_kg=req.delivery_kg,
                delivery_date=req.date,
                prior_deliveries=[
                    PriorDeliveryInput(delivery_kg=p.delivery_kg, date=p.date)
                    for p in req.prior_deliveries
                ],
            )
        except UnknownDistrictError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        return ScoreDeliveryResponse(
            score=result.score,
            flags=[AiFlagResponse(type=f.type, reason=f.reason) for f in result.flags],
        )

    return app
