import sys
import os
import io
os.environ['PYTHONIOENCODING'] = 'utf-8'
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
else:
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

import time
from flask import Flask, jsonify, request, render_template
import cxda_client
import mock_data
import query_logger

app = Flask(__name__)
app.json.ensure_ascii = False

query_logger.init_db()

ROUTE_SKILL_MAP = {
    "/api/fund/search":        "getDFundBasicInfoByCond-G",
    "/api/fund/nav":           "getDFundNetValByCond-G",
    "/api/fund/performance":   "getFundNvPerf*ByCond-G",
    "/api/fund/kline":         "getFundDayQuoByCond-G",
    "/api/fund/asset-alloc":   "getDFundPfAssetAlloc1ByCond-G",
    "/api/fund/stock-holding": "getDFundPfStkAlloc1ByCond-G",
    "/api/index/search":       "getIndCodeInfo3ByCond-G",
    "/api/index/trend":        "getFundIndexMar*ByCond-G",
    "/api/fund/market-perf":   "getDFundMarFerfByCond-G",
}


@app.before_request
def _start_timer():
    request._log_start = time.time()


@app.after_request
def _log_api(response):
    path = request.path
    if not path.startswith("/api/") or path == "/api/log/action":
        return response
    duration_ms = (time.time() - getattr(request, "_log_start", time.time())) * 1000
    args = dict(request.args)
    fund_code = args.get("fundCode", args.get("keyword", ""))
    error = None
    if response.status_code >= 400:
        try:
            error = response.get_json().get("error", "")
        except Exception:
            error = str(response.status_code)
    query_logger.log_api_call(
        method=request.method,
        path=path,
        query_args=args,
        api_skill=ROUTE_SKILL_MAP.get(path),
        fund_code=fund_code,
        status_code=response.status_code,
        duration_ms=duration_ms,
        error=error,
    )
    return response

USE_MOCK = not cxda_client.is_api_available()
if USE_MOCK:
    print("[INFO] CXDA_USER_KEY 未配置，启用模拟数据模式")
else:
    print("[INFO] 已检测到 CXDA_USER_KEY，使用真实 API 数据")

DEFAULT_PAGE_SIZE = 2000


def api_ok(data, total=None):
    result = {"code": 0, "data": data}
    if total is not None:
        result["total"] = total
    return jsonify(result)


def api_err(msg, code=500):
    return jsonify({"code": code, "error": msg}), code


def extract_rows(raw):
    """从财新 API 原始返回中提取行数据"""
    if not raw:
        return []
    if isinstance(raw, list):
        return raw
    if isinstance(raw, dict):
        for key in ("records", "data", "result", "rows"):
            if key in raw and isinstance(raw[key], list):
                return raw[key]
        if "RECORDS" in raw and isinstance(raw["RECORDS"], list):
            return raw["RECORDS"]
    return [raw] if raw else []


# --------------- 页面 ---------------

@app.route("/")
def index():
    return render_template("index.html", use_mock=USE_MOCK)


# --------------- 基金搜索 ---------------

@app.route("/api/fund/search")
def fund_search():
    keyword = request.args.get("keyword", "").strip()
    if not keyword:
        return api_ok([])
    try:
        if USE_MOCK:
            data = mock_data.search_fund(keyword)
        else:
            is_code = keyword.isdigit()
            if is_code:
                raw = cxda_client.query(
                    "getDFundBasicInfoByCond-G",
                    fundCode=keyword,
                    pageNum="1", pageSize="20"
                )
            else:
                raw = cxda_client.query(
                    "getDFundBasicInfoByCond-G",
                    fundShortName=keyword,
                    pageNum="1", pageSize="20"
                )
            data = extract_rows(raw)
        return api_ok(data)
    except Exception as e:
        return api_err(str(e))


# --------------- 基金净值走势 ---------------

@app.route("/api/fund/nav")
def fund_nav():
    fund_code = request.args.get("fundCode", "").strip()
    start_date = request.args.get("startDate", "")
    end_date = request.args.get("endDate", "")
    if not fund_code:
        return api_err("fundCode 必填", 400)
    try:
        if USE_MOCK:
            data = mock_data.get_fund_nav(fund_code, start_date or None, end_date or None)
        else:
            params = dict(fundCode=fund_code, pageNum="1", pageSize=str(DEFAULT_PAGE_SIZE))
            if end_date:
                params["endDate"] = end_date
            raw = cxda_client.query("getDFundNetValByCond-G", **params)
            data = extract_rows(raw)
            if start_date:
                data = [r for r in data if r.get("END_DATE", "") >= start_date]
        return api_ok(data)
    except Exception as e:
        return api_err(str(e))


# --------------- 基金收益表现 ---------------

@app.route("/api/fund/performance")
def fund_performance():
    fund_code = request.args.get("fundCode", "").strip()
    if not fund_code:
        return api_err("fundCode 必填", 400)
    try:
        if USE_MOCK:
            result = {}
            for p in ["week", "month", "qtr", "year"]:
                result[p] = mock_data.get_fund_performance(fund_code, p)
        else:
            api_map = {
                "week": "getFundNvPerfWeekByCond-G",
                "month": "getFundNvPerfMonthByCond-G",
                "qtr": "getFundNvPerfQtrByCond-G",
                "year": "getFundNvPerfYearByCond-G",
            }
            result = {}
            for period, api_id in api_map.items():
                raw = cxda_client.query(api_id, fundCode=fund_code, pageNum="1", pageSize="50")
                result[period] = extract_rows(raw)
        return api_ok(result)
    except Exception as e:
        return api_err(str(e))


# --------------- 上市基金 K 线 ---------------

@app.route("/api/fund/kline")
def fund_kline():
    fund_code = request.args.get("fundCode", "").strip()
    start_date = request.args.get("startDate", "")
    end_date = request.args.get("endDate", "")
    if not fund_code:
        return api_err("fundCode 必填", 400)
    try:
        if USE_MOCK:
            data = mock_data.get_fund_kline(fund_code, start_date or None, end_date or None)
        else:
            params = dict(fundCode=fund_code, pageNum="1", pageSize=str(DEFAULT_PAGE_SIZE))
            if end_date:
                params["tradeDate"] = end_date
            raw = cxda_client.query("getFundDayQuoByCond-G", **params)
            data = extract_rows(raw)
            if start_date:
                data = [r for r in data if r.get("TRADE_DATE", "") >= start_date]
        return api_ok(data)
    except Exception as e:
        return api_err(str(e))


# --------------- 资产配置 ---------------

@app.route("/api/fund/asset-alloc")
def fund_asset_alloc():
    fund_code = request.args.get("fundCode", "").strip()
    if not fund_code:
        return api_err("fundCode 必填", 400)
    try:
        if USE_MOCK:
            data = mock_data.get_fund_asset_alloc(fund_code)
        else:
            raw = cxda_client.query(
                "getDFundPfAssetAlloc1ByCond-G",
                fundCode=fund_code, pageNum="1", pageSize="50"
            )
            data = extract_rows(raw)
        return api_ok(data)
    except Exception as e:
        return api_err(str(e))


# --------------- 重仓股票 ---------------

@app.route("/api/fund/stock-holding")
def fund_stock_holding():
    fund_code = request.args.get("fundCode", "").strip()
    if not fund_code:
        return api_err("fundCode 必填", 400)
    try:
        if USE_MOCK:
            data = mock_data.get_fund_stock_holding(fund_code)
        else:
            raw = cxda_client.query(
                "getDFundPfStkAlloc1ByCond-G",
                fundCode=fund_code, pageNum="1", pageSize="20"
            )
            data = extract_rows(raw)
        return api_ok(data)
    except Exception as e:
        return api_err(str(e))


# --------------- 基金指数搜索 ---------------

@app.route("/api/index/search")
def index_search():
    keyword = request.args.get("keyword", "").strip()
    if not keyword:
        return api_ok([])
    try:
        if USE_MOCK:
            data = mock_data.search_index(keyword)
        else:
            raw = cxda_client.query(
                "getIndCodeInfo3ByCond-G",
                indShortName=keyword, pageNum="1", pageSize="20"
            )
            data = extract_rows(raw)
        return api_ok(data)
    except Exception as e:
        return api_err(str(e))


# --------------- 基金指数走势 ---------------

@app.route("/api/index/trend")
def index_trend():
    ind_code = request.args.get("indCode", "").strip()
    period = request.args.get("period", "week")
    if not ind_code:
        return api_err("indCode 必填", 400)
    try:
        if USE_MOCK:
            data = mock_data.get_index_trend(ind_code, period)
        else:
            api_map = {
                "week": "getFundIndexMarWeekByCond-G",
                "month": "getFundIndexMarMonthByCond-G",
                "qtr": "getFundIndexMarQtrByCond-G",
                "year": "getFundIndexMarYearByCond-G",
            }
            api_id = api_map.get(period, "getFundIndexMarWeekByCond-G")
            raw = cxda_client.query(
                api_id, indCode=ind_code,
                pageNum="1", pageSize=str(DEFAULT_PAGE_SIZE)
            )
            data = extract_rows(raw)
        return api_ok(data)
    except Exception as e:
        return api_err(str(e))


# --------------- 上市基金多周期行情 ---------------

@app.route("/api/fund/market-perf")
def fund_market_perf():
    fund_code = request.args.get("fundCode", "").strip()
    if not fund_code:
        return api_err("fundCode 必填", 400)
    try:
        if USE_MOCK:
            data = mock_data.get_fund_market_perf(fund_code)
        else:
            raw = cxda_client.query(
                "getDFundMarFerfByCond-G",
                fundCode=fund_code, pageNum="1", pageSize="50"
            )
            data = extract_rows(raw)
        return api_ok(data)
    except Exception as e:
        return api_err(str(e))


# --------------- 前端行为上报 ---------------

@app.route("/api/log/action", methods=["POST"])
def log_action():
    body = request.get_json(silent=True) or {}
    action = body.get("action", "")
    detail = body.get("detail")
    if not action:
        return api_err("action 必填", 400)
    query_logger.log_user_action(action, detail)
    return api_ok("ok")


if __name__ == "__main__":
    print("=" * 50)
    print("  公募基金可视化平台")
    print(f"  数据模式: {'模拟数据' if USE_MOCK else '财新真实数据'}")
    print("  访问地址: http://127.0.0.1:5000")
    print("=" * 50)
    app.run(debug=True, host="0.0.0.0", port=5000)
