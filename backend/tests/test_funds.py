from decimal import Decimal


def names(response):
    assert response.status_code == 200
    return [fund["scheme_name"] for fund in response.json()]


def test_search_matches_words_in_any_order_and_case(api, make_fund):
    make_fund(1, "Alpha Small Cap Fund - Growth")
    make_fund(2, "Beta Small Cap Fund - Growth")
    assert names(api.get("/mf/search", params={"q": "small ALPHA"})) == ["Alpha Small Cap Fund - Growth"]


def test_search_leaves_out_closed_funds_unless_asked(api, make_fund):
    make_fund(1, "Alpha Closed Fund", nav=None, on=None)
    assert names(api.get("/mf/search", params={"q": "alpha"})) == []
    assert names(api.get("/mf/search", params={"q": "alpha", "include_inactive": True})) == ["Alpha Closed Fund"]


def test_search_treats_wildcards_as_plain_text(api, make_fund):
    make_fund(1, "Alpha Fund")
    make_fund(2, "Gold 100% Fund")
    assert names(api.get("/mf/search", params={"q": "%%"})) == []
    assert names(api.get("/mf/search", params={"q": "100%"})) == ["Gold 100% Fund"]
    assert names(api.get("/mf/search", params={"q": "__"})) == []


def test_search_limit_and_blank_queries(api, make_fund):
    for code in range(1, 6):
        make_fund(code, f"Alpha {code}")
    assert len(names(api.get("/mf/search", params={"q": "alpha", "limit": 3}))) == 3
    assert names(api.get("/mf/search", params={"q": "   "})) == []
    assert api.get("/mf/search", params={"q": "a"}).status_code == 422


def test_fund_details_keep_the_exact_nav(api, make_fund):
    make_fund(7, nav="10.067300")
    assert Decimal(api.get("/mf/7").json()["latest_nav"]) == Decimal("10.0673")
    assert api.get("/mf/8").status_code == 404
