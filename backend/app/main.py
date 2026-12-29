"""FastAPI entrypoint for the Hue City Market Research & WebGIS System."""

from contextlib import asynccontextmanager
import time

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from app.config import settings
from app.routers import analysis, layers, search, statistics, tourism
from app.schemas import HealthResponse
from app.services.spatial_store import store


@asynccontextmanager
async def lifespan(app: FastAPI):
    t0 = time.perf_counter()
    store.load()
    elapsed = (time.perf_counter() - t0) * 1000
    print(
        f"[Hue Market Research GIS] Spatial store loaded in {elapsed:.0f} ms "
        f"({store.storage_engine}) — {len(store.wards_gdf)} wards, "
        f"{len(store.roads_gdf):,} roads, {len(store.pois_gdf):,} POIs, {len(store.companies_gdf):,} companies."
    )
    yield


app = FastAPI(
    title="Hue City Market Research & GIS API",
    description=(
        "REST API phục vụ hệ thống Market Research & WebGIS Thành phố Huế (địa giới hành chính 2025 — "
        "40 xã/phường theo Nghị quyết 1675/NQ-UBTVQH15), tích hợp WeMap SDK."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=5)


@app.middleware("http")
async def add_response_timing_header(request: Request, call_next):
    t0 = time.perf_counter()
    response = await call_next(request)
    ms = (time.perf_counter() - t0) * 1000
    response.headers["X-Process-Time-Ms"] = f"{ms:.2f}"
    return response


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    return JSONResponse(
        status_code=500,
        content={"error": "Internal Server Error", "detail": str(exc)},
    )


@app.get("/api/health", response_model=HealthResponse, tags=["Health"])
def health():
    return HealthResponse(
        status="ok",
        storage_engine=store.storage_engine,
        province=str(store.province_gdf["name"].iloc[0]) if not store.province_gdf.empty else "Thành phố Huế",
        ward_count=len(store.wards_gdf),
        poi_count=len(store.pois_gdf),
        company_count=len(store.companies_gdf),
        road_count=len(store.roads_gdf),
    )


app.include_router(layers.router)
app.include_router(statistics.router)
app.include_router(analysis.router)
app.include_router(tourism.router)
app.include_router(search.router)
