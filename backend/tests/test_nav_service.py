from datetime import date

import pytest
import requests

from app.core.errors import InvalidRequest, SourceUnavailable
from app.services import nav_service
from tests.helpers import D, write_navs

URL = "https://api.mfapi.in/mf/100"
AMFI = "https://www.amfiindia.com/api/nav-history"
MFAPI = {"data": [{"date": "08-01-2024", "nav": "11.5"}, {"date": "05-01-2024", "nav": "11.0"}]}


def test_reads_the_csv_without_asking_mfapi(network):
    write_navs(100, {"2024-01-05": "10.1234"})
    assert nav_service.nav_for_purchase(100, date(2024, 1, 5)) == (date(2024, 1, 5), D("10.1234"))
    assert len(network.calls) == 0


def test_weekend_uses_the_next_working_day():
    write_navs(100, {"2024-01-05": "10", "2024-01-08": "11"})
    assert nav_service.nav_for_purchase(100, date(2024, 1, 6)) == (date(2024, 1, 8), D(11))


def test_missing_file_is_downloaded_and_saved_in_the_scripts_format(network, nav_folder, set_today):
    set_today(date(2024, 1, 8))
    network.get(URL, json=MFAPI)
    assert nav_service.nav_for_purchase(100, date(2024, 1, 5))[1] == 11
    assert (nav_folder / "100.csv").read_text() == "scheme_code,date,nav\n100,2024-01-05,11.0\n100,2024-01-08,11.5\n"
    nav_service.nav_for_purchase(100, date(2024, 1, 5))
    assert len(network.calls) == 1


def test_old_file_is_topped_up_without_changing_saved_navs(network):
    write_navs(100, {"2024-01-04": "9", "2024-01-05": "10"})
    network.get(URL, json=MFAPI)
    assert nav_service.nav_for_purchase(100, date(2024, 1, 8)) == (date(2024, 1, 8), D("11.5"))
    assert nav_service.history(100).prices == [9, 10, D("11.5")]


def test_unpublished_nav_is_explained_and_amfi_is_asked_only_once(network):
    write_navs(100, {"2024-01-05": "10"})
    network.get(URL, json={"data": []})
    network.get(AMFI, json={"message": "No records to display"})
    for _ in range(2):
        with pytest.raises(nav_service.NavNotPublished, match="isn't published yet.*05 Jan 2024"):
            nav_service.nav_for_purchase(100, date(2024, 1, 9))
    assert (asked(network, URL), asked(network, AMFI)) == (0, 1)


def test_date_before_the_fund_started_is_refused():
    write_navs(100, {"2024-01-05": "10"})
    with pytest.raises(InvalidRequest, match="first NAV is from 05 Jan 2024"):
        nav_service.nav_for_purchase(100, date(2024, 1, 4))


def test_unknown_fund(network):
    network.get(URL, status=404)
    with pytest.raises(InvalidRequest, match="No NAV history"):
        nav_service.nav_for_purchase(100, date(2024, 1, 4))


def amfi_has(network, navs: str) -> None:
    """`navs` is JSON as AMFI writes it, to see that no digit is lost."""
    network.get(AMFI, body=f'{{"data": {{"nav_groups": [{{"historical_records": [{navs}]}}]}}}}')


def asked(network, url: str) -> int:
    return sum(call.request.url.startswith(url) for call in network.calls)


def test_a_new_fund_gets_its_history_from_mfapi_and_the_newest_days_from_amfi(network, set_today, nav_folder):
    set_today(date(2024, 1, 10))
    network.get(URL, json=MFAPI)
    amfi_has(network, '{"date": "2024-01-09", "nav": 26.7225}, {"date": "2024-01-10", "nav": 27}')
    assert nav_service.nav_for_purchase(100, date(2024, 1, 9)) == (date(2024, 1, 9), D("26.7225"))
    assert network.calls[-1].request.params == {
        "query_type": "historical_period", "from_date": "2024-01-09", "to_date": "2024-01-10", "sd_id": "100",
    }  # fmt: skip
    saved = (nav_folder / "100.csv").read_text().splitlines()
    assert saved[-3:] == ["100,2024-01-08,11.5", "100,2024-01-09,26.7225", "100,2024-01-10,27"]


def test_a_saved_fund_gets_new_navs_from_amfi_alone(network, set_today):
    set_today(date(2024, 1, 9))
    write_navs(100, {"2024-01-05": "10"})
    amfi_has(network, '{"date": "2024-01-08", "nav": 11.25}')
    assert nav_service.nav_for_purchase(100, date(2024, 1, 6)) == (date(2024, 1, 8), D("11.25"))
    assert (asked(network, URL), asked(network, AMFI)) == (0, 1)


def test_amfi_is_not_asked_when_mfapi_is_up_to_date(network, set_today):
    set_today(date(2024, 1, 8))
    network.get(URL, json=MFAPI)
    assert nav_service.history(100).last_date == date(2024, 1, 8)
    assert asked(network, AMFI) == 0


def test_only_mfapi_is_asked_when_the_file_ends_before_amfis_five_years(network):
    write_navs(100, {"2015-01-05": "10"})
    network.get(URL, json={"data": []})
    assert nav_service.history(100, until=date(2024, 1, 8)).prices == [10]
    assert asked(network, AMFI) == 0


@pytest.mark.parametrize("reply", [{"body": requests.ConnectTimeout()}, {"status": 500}, {"json": []}])
def test_mfapi_fills_in_while_amfi_is_down(network, set_today, reply):
    set_today(date(2024, 1, 8))
    write_navs(100, {"2024-01-05": "10"})
    network.get(AMFI, **reply)
    network.get(URL, json=MFAPI)
    assert nav_service.nav_for_purchase(100, date(2024, 1, 8)) == (date(2024, 1, 8), D("11.5"))


@pytest.mark.parametrize("reply", [{"status": 500}, {"body": "<html>"}, {"json": {"data": []}}, {"json": []}])
def test_mfapis_navs_are_kept_when_amfi_has_none(network, set_today, reply):
    set_today(date(2024, 1, 10))
    network.get(URL, json=MFAPI)
    network.get(AMFI, **reply)
    for _ in range(2):
        with pytest.raises(nav_service.NavNotPublished, match="08 Jan 2024"):
            nav_service.nav_for_purchase(100, date(2024, 1, 9))
    assert (asked(network, URL), asked(network, AMFI)) == (1, 1)


def test_bad_rows_from_amfi_are_skipped(network, set_today):
    set_today(date(2024, 1, 10))
    write_navs(100, {"2024-01-05": "10"})
    network.get(URL, json={"data": []})
    amfi_has(network, '{"date": "2024-01-08", "nav": null}, {"date": "2024-01-09", "nav": 0}, {"date": "x", "nav": 1}')
    assert nav_service.history(100, until=date(2024, 1, 9)).prices == [10]


@pytest.mark.parametrize("reply", [{"body": requests.ConnectTimeout()}, {"status": 500}, {"body": "<html>"}])
def test_mfapi_being_down(network, reply):
    network.get(URL, **reply)
    with pytest.raises(SourceUnavailable):
        nav_service.nav_for_purchase(100, date(2024, 1, 4))
    with pytest.raises(SourceUnavailable):
        nav_service.nav_for_purchase(100, date(2024, 1, 4))
    assert len(network.calls) == 1  # the second lookup doesn't wait for another timeout
    assert not nav_service.history_or_empty(100)


def test_both_sources_being_down_still_allows_saved_navs(network):
    write_navs(100, {"2024-01-05": "10"})
    network.get(AMFI, status=500)
    network.get(URL, status=500)
    assert nav_service.history(100, until=date(2024, 1, 9)).last_date == date(2024, 1, 5)


def test_bad_rows_are_skipped(network, nav_folder):
    network.get(URL, json={"data": [{"date": "05-01-2024", "nav": "0"}, {"date": "x", "nav": "1"}, *MFAPI["data"]]})
    assert nav_service.history(100).prices == [D("11.0"), D("11.5")]
    (nav_folder / "200.csv").write_text("scheme_code,date,nav\n200,2024-01-05,10\n200,2024-01-0")
    assert nav_service.history(200).prices == [10]
