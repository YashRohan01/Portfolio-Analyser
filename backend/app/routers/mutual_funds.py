import requests
import pandas as pd
from fastapi import APIRouter

router = APIRouter(prefix='/mf', tags=['Mutual Funds'])

BASE_MF_API_URL = "https://api.mfapi.in/mf"


@router.get("/all_funds")
async def get_all_mutual_funds():
    response = requests.get(BASE_MF_API_URL, timeout=15)
    response.raise_for_status()

    return response.json()

@router.get("/search_funds/{mf_name}")
async def search_mf_by_name(mf_name: str):
    mf_name = mf_name.lower()
    response = requests.get(BASE_MF_API_URL+f"/search", params={'q': mf_name}, timeout=30)
    response.raise_for_status()
    data = response.json()

    return data

