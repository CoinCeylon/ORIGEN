"""Loads product rulebooks from packages/shared/src/rulebooks.

Only the fields the AI service needs are modelled; other rulebook fields are ignored.
Field names match packages/shared/src/rulebook.ts.
"""

from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, PositiveFloat


class District(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: int = Field(ge=0, le=31)
    name: str


class YieldRef(BaseModel):
    """Expected dried yield, kg per acre per year, for one district."""

    model_config = ConfigDict(frozen=True)

    district: int
    low: PositiveFloat
    high: PositiveFloat


class Rulebook(BaseModel):
    model_config = ConfigDict(frozen=True, populate_by_name=True)

    product: str
    version: int = Field(gt=0)
    loss_allowance_bp: int = Field(alias="lossAllowanceBp", ge=0)
    districts: list[District] = Field(min_length=1)
    ai_yield_ref_kg_per_acre: list[YieldRef] = Field(alias="aiYieldRefKgPerAcre")
    harvest_months: tuple[int, ...] | None = Field(alias="harvestMonths", default=None)

    @property
    def id(self) -> str:
        return f"{self.product}_rulebook.v{self.version}"

    def district(self, district_id: int) -> District | None:
        return next((d for d in self.districts if d.id == district_id), None)

    def yield_ref(self, district_id: int) -> YieldRef | None:
        return next((y for y in self.ai_yield_ref_kg_per_acre if y.district == district_id), None)


class RulebookError(Exception):
    """Raised when the rulebook folder is missing or a rulebook file is invalid."""


def load_rulebooks(directory: Path) -> dict[str, Rulebook]:
    """Load every *.json rulebook in the folder, keyed by product.

    If a product has several versions, the highest version wins.
    """
    if not directory.is_dir():
        raise RulebookError(f"Rulebook folder not found: {directory}")
    books: dict[str, Rulebook] = {}
    for path in sorted(directory.glob("*.json")):
        try:
            book = Rulebook.model_validate_json(path.read_text(encoding="utf-8"))
        except ValueError as exc:
            raise RulebookError(f"Invalid rulebook {path.name}: {exc}") from exc
        current = books.get(book.product)
        if current is None or book.version > current.version:
            books[book.product] = book
    if not books:
        raise RulebookError(f"No rulebook files in {directory}")
    return books
