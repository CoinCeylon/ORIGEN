"""HTTP API. Python uses snake_case inside; the wire format is camelCase for the TS backend."""

from pathlib import Path
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from cop_ai import SERVICE_NAME, __version__
from cop_ai.capacity import MAX_RATIO, MIN_RATIO, UnknownDistrictError, check_capacity
from cop_ai.config import rulebook_dir
from cop_ai.rulebook import Rulebook, load_rulebooks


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

    return app
