import os
import base64
import gzip
import json
import requests
from pathlib import Path
from datetime import datetime, timedelta
from dotenv import load_dotenv

ENV_PATH = Path(__file__).parent / '.env'
TOKEN_VALID_SECONDS = 60
HEADERS = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}
PROXIES = {"http": None, "https": None}

_cached_token = None
_token_expire = None


def _get_config():
    load_dotenv(ENV_PATH, override=False)
    base_url = os.environ.get('BASE_URL', '').rstrip('/')
    user_key = os.environ.get('CXDA_USER_KEY', '')
    return base_url, user_key


def _fetch_new_token(base_url, user_key):
    global _cached_token, _token_expire
    resp = requests.get(
        f"{base_url}/webservice/foreign_getAuthtoken.htm",
        params={"userKey": user_key},
        headers=HEADERS, proxies=PROXIES, timeout=15
    )
    result = json.loads(resp.text).get("result")
    if result:
        _cached_token = result
        _token_expire = datetime.now() + timedelta(seconds=TOKEN_VALID_SECONDS)
    return result


def _get_token(base_url, user_key):
    global _cached_token, _token_expire
    if _cached_token and _token_expire and datetime.now() < _token_expire:
        return _cached_token
    return _fetch_new_token(base_url, user_key)


def is_api_available():
    _, user_key = _get_config()
    return bool(user_key)


def query(api_id, **params):
    base_url, user_key = _get_config()
    if not base_url or not user_key:
        return None

    token = _get_token(base_url, user_key)
    if not token:
        raise Exception("获取 authToken 失败")

    request_params = {"authtoken": token}
    request_params.update(params)

    resp = requests.get(
        f"{base_url}/webservice/cxdata/{api_id}.htm",
        params=request_params,
        headers=HEADERS, proxies=PROXIES, timeout=60
    )

    data = json.loads(
        gzip.decompress(base64.b64decode(resp.text.strip())).decode('utf-8')
    )
    return data
