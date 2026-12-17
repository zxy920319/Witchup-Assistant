"""Run manually with the same explicit grants as the two observer commands."""
import sys
from unittest.mock import Mock
from observer import vault_session, report
from observer_guard import Subscription
import home_observer as home
from home_config import cpu_flag


def verify(session, render):
    subscription = Subscription(session)
    first = subscription.poll()
    print(render(first))
    # Simulate transport loss, then replay the previous sample with a new capture time.
    session.collect = Mock(side_effect=[ConnectionError(), dict(first, captured=first["captured"]+1)])
    try:
        subscription.poll()
    except ConnectionError:
        pass
    else:
        raise RuntimeError("offline")
    assert subscription.poll() is None
    subscription.cancel()
    try:
        subscription.poll()
    except PermissionError:
        pass
    else:
        raise RuntimeError("cancel")
    assert session.collect.call_count == 2
    return first


if __name__ == "__main__":
    if not __debug__ or len(sys.argv) != 5 or not cpu_flag(sys.argv[1]):
        sys.exit("verify_observer.py --allow-home-cpu DEVICE PROJECT CHECKOUT")
    device, project, checkout = sys.argv[2:]
    vault = verify(vault_session(device, project, checkout), report)
    sensor = verify(home.session(device), home.report)
    assert set(sensor) & set(vault) == {"source", "project", "captured"}
    assert sensor["project"] != vault["project"]
    print("Both live sources verified. Simulated replay suppressed. Cancellation verified.")
