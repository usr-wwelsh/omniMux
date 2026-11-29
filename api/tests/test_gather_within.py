import asyncio

from routers.discovery import _gather_within


async def _after(delay, value):
    await asyncio.sleep(delay)
    return value


async def test_returns_results_in_input_order():
    assert await _gather_within([_after(0.02, "a"), _after(0, "b")], timeout=1) == ["a", "b"]


async def test_slow_tasks_become_empty_instead_of_failing_the_batch():
    results = await _gather_within([_after(0, ["fast"]), _after(5, ["slow"])], timeout=0.1)

    assert results == [["fast"], []]


async def test_failed_tasks_become_empty():
    async def boom():
        raise RuntimeError("upstream down")

    assert await _gather_within([boom(), _after(0, ["ok"])], timeout=1) == [[], ["ok"]]


async def test_slow_tasks_are_cancelled():
    cancelled = asyncio.Event()

    async def hang():
        try:
            await asyncio.sleep(5)
        except asyncio.CancelledError:
            cancelled.set()
            raise

    await _gather_within([hang()], timeout=0.05)

    assert cancelled.is_set()
