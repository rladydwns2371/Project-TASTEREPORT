def clip(text: str, limit: int) -> str:
    """Shorten to `limit` characters and mark the cut, so length rules never reject a value."""
    collapsed = " ".join(text.split())
    if len(collapsed) <= limit:
        return collapsed
    return collapsed[: limit - 1].rstrip() + "…"
