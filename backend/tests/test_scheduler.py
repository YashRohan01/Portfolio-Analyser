import threading

from app.core.scheduler import Scheduler


def test_runs_at_once_and_keeps_going_after_a_failure():
    calls, done = [], threading.Event()

    def job():
        calls.append(1)
        if len(calls) == 1:
            raise RuntimeError("first run fails")
        done.set()

    scheduler = Scheduler(job, every_seconds=0.01)
    scheduler.start()
    assert done.wait(5)
    scheduler.stop()
