"""
模拟数据生成器 -- 当 CXDA_USER_KEY 未配置时自动启用。
生成带趋势的仿真基金数据，确保前端图表可正常渲染。
"""
import random
import math
from datetime import datetime, timedelta

random.seed(42)

MOCK_FUNDS = [
    {"FUND_CODE": "000001", "FUND_SHORT_NAME": "华夏成长混合", "FUND_TYPE_PAR": "混合型", "FUND_NAME": "华夏成长证券投资基金"},
    {"FUND_CODE": "110011", "FUND_SHORT_NAME": "易方达中小盘混合", "FUND_TYPE_PAR": "混合型", "FUND_NAME": "易方达中小盘混合型证券投资基金"},
    {"FUND_CODE": "519069", "FUND_SHORT_NAME": "汇添富价值精选", "FUND_TYPE_PAR": "混合型", "FUND_NAME": "汇添富价值精选混合型证券投资基金"},
    {"FUND_CODE": "000961", "FUND_SHORT_NAME": "天弘沪深300ETF联接A", "FUND_TYPE_PAR": "指数型", "FUND_NAME": "天弘沪深300ETF联接A"},
    {"FUND_CODE": "510300", "FUND_SHORT_NAME": "华泰柏瑞沪深300ETF", "FUND_TYPE_PAR": "ETF", "FUND_NAME": "华泰柏瑞沪深300交易型开放式指数证券投资基金"},
    {"FUND_CODE": "161725", "FUND_SHORT_NAME": "招商中证白酒指数", "FUND_TYPE_PAR": "指数型", "FUND_NAME": "招商中证白酒指数分级证券投资基金"},
    {"FUND_CODE": "003834", "FUND_SHORT_NAME": "华夏能源革新股票", "FUND_TYPE_PAR": "股票型", "FUND_NAME": "华夏能源革新股票型证券投资基金"},
    {"FUND_CODE": "005827", "FUND_SHORT_NAME": "易方达蓝筹精选混合", "FUND_TYPE_PAR": "混合型", "FUND_NAME": "易方达蓝筹精选混合型证券投资基金"},
]

MOCK_INDICES = [
    {"IND_CODE": "000011", "IND_SHORT_NAME": "基金指数", "IND_FULL_NAME": "上证基金指数", "BASE_DATE": "2000-06-09", "BASE_POINT": "1000"},
    {"IND_CODE": "000012", "IND_SHORT_NAME": "国债指数", "IND_FULL_NAME": "上证国债指数", "BASE_DATE": "2003-01-02", "BASE_POINT": "100"},
    {"IND_CODE": "H11021", "IND_SHORT_NAME": "债券基金指数", "IND_FULL_NAME": "中证债券基金指数", "BASE_DATE": "2003-12-31", "BASE_POINT": "1000"},
    {"IND_CODE": "H11022", "IND_SHORT_NAME": "股票基金指数", "IND_FULL_NAME": "中证股票基金指数", "BASE_DATE": "2003-12-31", "BASE_POINT": "1000"},
]


def _gen_dates(n=365):
    end = datetime.now()
    dates = []
    d = end - timedelta(days=n)
    while d <= end:
        if d.weekday() < 5:
            dates.append(d.strftime("%Y-%m-%d"))
        d += timedelta(days=1)
    return dates


def _gen_nav_series(dates, start_nav=1.0, volatility=0.015, drift=0.0003):
    nav = start_nav
    series = []
    for i, dt in enumerate(dates):
        trend = drift + 0.0001 * math.sin(i / 60)
        change = random.gauss(trend, volatility)
        nav *= (1 + change)
        nav = max(nav, 0.3)
        accum = nav + random.uniform(0.1, 0.5)
        series.append({
            "FUND_SHORT_NAME": "",
            "END_DATE": dt,
            "UNIT_NET_VAL": f"{nav:.4f}",
            "ACCUM_NET_VAL": f"{accum:.4f}",
            "ADJU_UNIT_NET_VAL": f"{nav:.4f}",
            "UNIT_NV_GR": f"{change * 100:.4f}",
            "ASSET_NET_VAL": f"{nav * random.uniform(1e8, 5e9):.2f}",
        })
    return series


def _gen_kline_series(dates, start_price=3.5):
    price = start_price
    series = []
    for dt in dates:
        change = random.gauss(0.0002, 0.02)
        o = price
        c = price * (1 + change)
        h = max(o, c) * (1 + abs(random.gauss(0, 0.008)))
        l = min(o, c) * (1 - abs(random.gauss(0, 0.008)))
        vol = random.randint(50000, 5000000)
        amt = vol * (o + c) / 2
        series.append({
            "TRADE_DATE": dt,
            "OPEN_PRICE": f"{o:.4f}",
            "HIGH_PRICE": f"{h:.4f}",
            "LOW_PRICE": f"{l:.4f}",
            "CLOSE_PRICE": f"{c:.4f}",
            "TRADE_VOL": str(vol),
            "TRADE_AMUT": f"{amt:.2f}",
            "PRE_CLOSE_PRICE": f"{price:.4f}",
        })
        price = c
    return series


def _gen_perf(fund_name, period_tag):
    return [{
        "FUND_SHORT_NAME": fund_name,
        f"NV_GR_{period_tag}": f"{random.uniform(-8, 12):.4f}",
        f"YIELD_RATIO_{period_tag}": f"{random.uniform(-10, 15):.4f}",
        f"ADJU_NV_GR_{period_tag}": f"{random.uniform(-8, 12):.4f}",
        "END_DATE": datetime.now().strftime("%Y-%m-%d"),
    }]


def _gen_index_series(dates, base=1000):
    val = base
    series = []
    for dt in dates:
        change_pct = random.gauss(0.0001, 0.012)
        o = val
        c = val * (1 + change_pct)
        h = max(o, c) * (1 + abs(random.gauss(0, 0.005)))
        l = min(o, c) * (1 - abs(random.gauss(0, 0.005)))
        vol = random.randint(1000000, 50000000)
        amt = vol * (o + c) / 2
        series.append({
            "END_DATE": dt,
            "CLOSE_PRICE": f"{c:.4f}",
            "OPEN_PRICE": f"{o:.4f}",
            "HIGH_PRICE": f"{h:.4f}",
            "LOW_PRICE": f"{l:.4f}",
            "TRADE_VOL": str(vol),
            "TRADE_AMUT": f"{amt:.2f}",
            "CHANGE_PCT": f"{change_pct * 100:.4f}",
        })
        val = c
    return series


def search_fund(keyword):
    keyword = keyword.lower()
    return [f for f in MOCK_FUNDS
            if keyword in f["FUND_CODE"].lower() or keyword in f["FUND_SHORT_NAME"].lower()]


def search_index(keyword):
    keyword = keyword.lower()
    return [idx for idx in MOCK_INDICES
            if keyword in idx["IND_CODE"].lower() or keyword in idx["IND_SHORT_NAME"].lower()]


def get_fund_nav(fund_code, start_date=None, end_date=None):
    dates = _gen_dates(365)
    if start_date:
        dates = [d for d in dates if d >= start_date]
    if end_date:
        dates = [d for d in dates if d <= end_date]
    fund = next((f for f in MOCK_FUNDS if f["FUND_CODE"] == fund_code), MOCK_FUNDS[0])
    series = _gen_nav_series(dates, start_nav=random.uniform(0.8, 3.0))
    for item in series:
        item["FUND_SHORT_NAME"] = fund["FUND_SHORT_NAME"]
        item["FUND_CODE"] = fund_code
    return series


def get_fund_performance(fund_code, period):
    fund = next((f for f in MOCK_FUNDS if f["FUND_CODE"] == fund_code), MOCK_FUNDS[0])
    tag_map = {"week": "1W", "month": "1M", "qtr": "1Q", "year": "1Y"}
    tag = tag_map.get(period, "1M")
    result = _gen_perf(fund["FUND_SHORT_NAME"], tag)
    for item in result:
        item["FUND_CODE"] = fund_code
    return result


def get_fund_kline(fund_code, start_date=None, end_date=None):
    dates = _gen_dates(365)
    if start_date:
        dates = [d for d in dates if d >= start_date]
    if end_date:
        dates = [d for d in dates if d <= end_date]
    fund = next((f for f in MOCK_FUNDS if f["FUND_CODE"] == fund_code), MOCK_FUNDS[0])
    series = _gen_kline_series(dates)
    for item in series:
        item["FUND_SHORT_NAME"] = fund["FUND_SHORT_NAME"]
        item["FUND_CODE"] = fund_code
    return series


def get_fund_asset_alloc(fund_code):
    alloc_types = ["股票", "债券", "银行存款", "其他"]
    weights = [random.uniform(20, 60), random.uniform(10, 40), random.uniform(5, 20), random.uniform(1, 10)]
    total = sum(weights)
    result = []
    for t, w in zip(alloc_types, weights):
        ratio = w / total * 100
        result.append({
            "FUND_CODE": fund_code,
            "ASSET_TYPE_PAR": t,
            "ASSET_MARKET_VALUE": f"{w * 1e8:.2f}",
            "RATIO_IN_NV": f"{ratio:.2f}",
            "END_DATE": datetime.now().strftime("%Y-%m-%d"),
        })
    return result


def get_fund_stock_holding(fund_code):
    stocks = [
        ("600519", "贵州茅台"), ("000858", "五粮液"), ("601318", "中国平安"),
        ("000333", "美的集团"), ("600036", "招商银行"), ("601012", "隆基绿能"),
        ("300750", "宁德时代"), ("002714", "牧原股份"), ("600276", "恒瑞医药"),
        ("000651", "格力电器"),
    ]
    result = []
    remaining = 100.0
    for i, (code, name) in enumerate(stocks):
        ratio = random.uniform(2, min(12, remaining))
        remaining -= ratio
        if remaining < 0:
            ratio += remaining
            remaining = 0
        result.append({
            "FUND_CODE": fund_code,
            "STK_CODE": code,
            "STK_SHORT_NAME": name,
            "HOLD_RANK": str(i + 1),
            "RATIO_IN_NV": f"{ratio:.2f}",
            "FAIR_VALUE": f"{ratio * random.uniform(1e7, 5e7):.2f}",
            "SHR_HOLDING": str(random.randint(100000, 10000000)),
            "END_DATE": datetime.now().strftime("%Y-%m-%d"),
        })
    return result


def get_index_trend(ind_code, period="week"):
    dates = _gen_dates(365)
    if period == "month":
        dates = dates[::20]
    elif period == "qtr":
        dates = dates[::60]
    elif period == "year":
        dates = dates[::250]
    else:
        dates = dates[::5]
    idx = next((i for i in MOCK_INDICES if i["IND_CODE"] == ind_code), MOCK_INDICES[0])
    series = _gen_index_series(dates, base=float(idx.get("BASE_POINT", "1000")))
    for item in series:
        item["IND_CODE"] = ind_code
        item["IND_SHORT_NAME"] = idx["IND_SHORT_NAME"]
    return series


def get_fund_market_perf(fund_code):
    fund = next((f for f in MOCK_FUNDS if f["FUND_CODE"] == fund_code), MOCK_FUNDS[0])
    return [{
        "FUND_CODE": fund_code,
        "FUND_SHORT_NAME": fund["FUND_SHORT_NAME"],
        "TRADE_DATE": datetime.now().strftime("%Y-%m-%d"),
        "CHANGE_PCT_1W": f"{random.uniform(-5, 5):.4f}",
        "CHANGE_PCT_1M": f"{random.uniform(-10, 10):.4f}",
        "CHANGE_PCT_1Q": f"{random.uniform(-15, 15):.4f}",
        "CHANGE_PCT_1Y": f"{random.uniform(-25, 30):.4f}",
    }]
