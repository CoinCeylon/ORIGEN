---
paths:
  - "services/ai/**"
---
# AI service rules (M3)
- Python 3.11, FastAPI, pydantic v2, scikit-learn. Managed with uv.
- The AI flags with human-readable reasons; it never decides validity.
- Fixed random seeds; generator scripts committed. Never receive keys, names or phone numbers.
